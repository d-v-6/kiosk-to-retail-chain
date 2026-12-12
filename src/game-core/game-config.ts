import { scaleMoney } from './ledger'
import { defaultTimeScaleStepMinutes } from './time-scale-selection'
import type { ProductDefinition } from './game-state'
// Preliminary values for this stage; not approved game balance.
export interface ExpenseRule { name:string; description:string; periodDays:number; moneyStep?:number; amount?:number; min?:number; max?:number }
export type DayPhase = 'morning'|'day'|'evening'|'night'
export interface DayPhaseConfig { boundaries:Record<DayPhase,number> }
export const defaultDayPhase:DayPhaseConfig = { boundaries:{morning:360,day:600,evening:1080,night:1320} }
export interface RetailSimulationConfig { currency:string; minorUnitsPerKrd:number; products:ProductDefinition[]; markup:{min:number;max:number;initial:number}; time:{initialMinute:number;dayRealSecondsPerHour:number;nightRealSecondsPerHour:number;startMinute:number;endMinute:number}; customersPerDay:Record<LocationLevel,number>; visitorVariation?:number; maxUnitsPerProduct?:number; popularity:{initial:number;min:number;max:number;referenceMarkup:number;adjustmentRate:number;influence:number}; randomSeed:number }
export interface GameConfig { moneyVersion?:3; dayPhase?:DayPhaseConfig; timeScaleStepMinutes?:number; scenePresentation?:{customerStartIntervalMs?:number}; retail?:RetailSimulationConfig; levels?:Partial<Record<LocationLevel,Partial<LevelDescriptor>>>; transitions?:Partial<Record<LocationLevel,LevelTransition|null>>; ownerStart: number; openingCost: number; upgradeCost: number; purchasePrice: number; salePrice: number; cutoffHour: number; minimumDeliveryDays: number; arrivalHour: number; tradeStart?: number; tradeEnd?: number; startingDemand?: number; storeCustomerMultiplier?: number; expenses?: { kiosk: ExpenseRule[]; store: ExpenseRule[] }; random?: () => number }
export const preliminaryRetailConfig:RetailSimulationConfig = {
 currency:'KRD', minorUnitsPerKrd:1,
 products:[{id:'water',name:'Вода',description:'Питьевая вода',basePrice:5,demand:0.6,priceSensitivity:0.5},{id:'juice',name:'Сок',description:'Фруктовый сок',basePrice:8,demand:0.4,priceSensitivity:1}],
 markup:{min:0,max:200,initial:30}, time:{initialMinute:510,dayRealSecondsPerHour:900,nightRealSecondsPerHour:225,startMinute:540,endMinute:1080},
 customersPerDay:{kiosk:10,store:20}, visitorVariation:0.2, maxUnitsPerProduct:1, popularity:{initial:100,min:20,max:150,referenceMarkup:30,adjustmentRate:0.1,influence:1}, randomSeed:1,
}
export const preliminaryLevels = [{ name: 'Ларёк', regularExpenses: [] as never[] }]
export const demoConfig: GameConfig = { dayPhase:defaultDayPhase, timeScaleStepMinutes:defaultTimeScaleStepMinutes, scenePresentation:{customerStartIntervalMs:500}, retail:preliminaryRetailConfig, ownerStart: 1000, openingCost: 100, upgradeCost: 200, purchasePrice: 5, salePrice: 20, cutoffHour: 18, minimumDeliveryDays: 1, arrivalHour: 9, tradeStart: preliminaryRetailConfig.time.startMinute/60, tradeEnd: preliminaryRetailConfig.time.endMinute/60, startingDemand: 5, storeCustomerMultiplier: 2, expenses: { kiosk: [{ name: 'Содержание ларька', description: 'Ежедневные расходы точки', periodDays: 1, min: 2, max: 4 }], store: [{ name: 'Содержание магазина', description: 'Ежедневные расходы магазина', periodDays: 1, min: 4, max: 6 }] } }

/** Visual phases cover the whole day independently of trading hours. Boundaries are minutes. */
export function dayPhaseAt(config:GameConfig,hour:number):DayPhase {
 const {morning,day,evening,night}=config.dayPhase?.boundaries??defaultDayPhase.boundaries
 if(![morning,day,evening,night].every(value=>Number.isSafeInteger(value)&&value>=0&&value<1440)||!(morning<day&&day<evening&&evening<night))throw new Error('Некорректные границы фаз суток')
 if(!Number.isFinite(hour)||hour<0||hour>=24)throw new Error('Некорректное время суток')
 const minute=Math.round(hour*60)
 if(minute<morning||minute>=night)return 'night'
 if(minute<day)return 'morning'
 return minute<evening?'day':'evening'
}

/** New simulations use retail minute boundaries; legacy configurations use hour fields. */
export function tradingHours(config:GameConfig):{start:number;end:number} {
 return config.retail ? {start:config.retail.time.startMinute/60,end:config.retail.time.endMinute/60} : {start:config.tradeStart??10,end:config.tradeEnd??18}
}

export type LocationLevel='kiosk'|'store'
export interface LevelDescriptor {
  name:string
  description:string
  scene:'kiosk'|'store'
  customerMultiplier:number
  expenses:ExpenseRule[]
}
export interface LevelTransition { to:LocationLevel; cost:number; minimumCompletedDays?:number }
export function levelDescriptor(config:GameConfig,level:LocationLevel):LevelDescriptor {
  const defaults:LevelDescriptor=level==='store'
    ? {name:'Магазин',description:'Большая торговая точка',scene:'store',customerMultiplier:config.storeCustomerMultiplier??2,expenses:config.expenses?.store??[]}
    : {name:'Ларёк',description:'Небольшая торговая точка',scene:'kiosk',customerMultiplier:1,expenses:config.expenses?.kiosk??[]}
  return {...defaults,...config.levels?.[level]}
}
export function levelTransition(config:GameConfig,from:LocationLevel):LevelTransition|null {
  if(config.transitions&&Object.hasOwn(config.transitions,from))return config.transitions[from]??null
  return from==='kiosk'?{to:'store',cost:config.upgradeCost}:null
}

/** Adapt a legacy configuration once, keeping random functions and gameplay parameters. */
export function moneyConfig(config:GameConfig):GameConfig {
 if(config.moneyVersion===3)return config
 const scale=config.retail?.minorUnitsPerKrd??1
 const convert=(value:number)=>scaleMoney(value,scale)
 const expenses=(rules:ExpenseRule[])=>rules.map(rule=>({...rule,
  ...(rule.amount===undefined?{}:{amount:convert(rule.amount)}),
  ...(rule.min===undefined?{}:{min:convert(rule.min)}),
  ...(rule.max===undefined?{}:{max:convert(rule.max)}),
  ...(rule.amount===undefined?{moneyStep:convert(1)}:{}),
 }))
 const levels:GameConfig['levels']={}
 for(const level of ['kiosk','store'] as const){const descriptor=config.levels?.[level];if(descriptor)levels[level]={...descriptor,...(descriptor.expenses?{expenses:expenses(descriptor.expenses)}:{})}}
 const transitions:GameConfig['transitions']={}
 for(const level of ['kiosk','store'] as const){if(config.transitions&&Object.hasOwn(config.transitions,level)){const transition=config.transitions[level];transitions[level]=transition?{...transition,cost:convert(transition.cost)}:null}}
 return {...config,moneyVersion:3,ownerStart:convert(config.ownerStart),openingCost:convert(config.openingCost),upgradeCost:convert(config.upgradeCost),purchasePrice:convert(config.purchasePrice),salePrice:convert(config.salePrice),
  ...(config.retail?{retail:{...config.retail,minorUnitsPerKrd:1,products:config.retail.products.map(product=>({...product,basePrice:convert(product.basePrice)}))}}:{}),
  ...(config.expenses?{expenses:{kiosk:expenses(config.expenses.kiosk),store:expenses(config.expenses.store)}}:{}),
  ...(config.levels?{levels}:{}),...(config.transitions?{transitions}:{})}
}
