import { scaleMoney } from './ledger'
import { defaultTimeScaleStepMinutes } from './time-scale-selection'
import type { Location, ProductDefinition } from './game-state'
// Preliminary values for this stage; not approved game balance.
export interface ExpenseRule { name:string; description:string; periodDays:number; moneyStep?:number; amount?:number; min?:number; max?:number }
export type DayPhase = 'morning'|'day'|'evening'|'night'
export interface DayPhaseConfig { boundaries:Record<DayPhase,number> }
export const defaultDayPhase:DayPhaseConfig = { boundaries:{morning:360,day:600,evening:1080,night:1320} }
export interface RetailSimulationConfig { currency:string; minorUnitsPerKrd:number; products:ProductDefinition[]; markup:{min:number;max:number;initial:number}; time:{initialMinute:number;dayRealSecondsPerHour:number;nightRealSecondsPerHour:number;startMinute:number;endMinute:number}; customersPerDay:Record<LocationLevel,number>; visitorVariation?:number; maxUnitsPerProduct?:number; popularity:{initial:number;min:number;max:number;referenceMarkup:number;adjustmentRate:number;influence:number}; randomSeed:number }
/** Durations are real milliseconds at the normal (900 real seconds/hour) or
 * slower configured clock. Faster clocks scale motion with game time. Speed is
 * dimensionless: 2 means twice as fast. Variation is sampled once per visit. */
interface CustomerMotionConfig {
 baseDurationMs?:number; waitingDurationMs?:number
 approachSpeed?:number; leaveSpeed?:number
 randomMultiplier?:{min:number;max:number}
}
export const defaultCustomerMotion = {baseDurationMs:1500,waitingDurationMs:1500,approachSpeed:1,leaveSpeed:1,randomMultiplier:{min:.9,max:1.1}} as const
export interface GameConfig { startingKiosk?:{customersPerDay:number;intentProbability:number;twoProductProbability:number;referenceMarkup:number;dailyExpense:number;stock:{productId:string;quantity:number}[]}; customerMotion?:CustomerMotionConfig; moneyVersion?:3; dayPhase?:DayPhaseConfig; timeScaleStepMinutes?:number; scenePresentation?:{customerStartIntervalMs?:number}; retail?:RetailSimulationConfig; levels?:Partial<Record<LocationLevel,Partial<LevelDescriptor>>>; transitions?:Partial<Record<LocationLevel,LevelTransition|null>>; ownerStart: number; openingCost: number; upgradeCost: number; purchasePrice: number; salePrice: number; cutoffHour: number; minimumDeliveryDays: number; arrivalHour: number; tradeStart?: number; tradeEnd?: number; startingDemand?: number; storeCustomerMultiplier?: number; expenses?: { kiosk: ExpenseRule[]; store: ExpenseRule[] }; random?: () => number }
export const preliminaryRetailConfig:RetailSimulationConfig = {
 currency:'KRD', minorUnitsPerKrd:1,
 products:[{id:'water',name:'Вода',description:'Питьевая вода',basePrice:5,demand:0.6,priceSensitivity:0.5},{id:'juice',name:'Сок',description:'Фруктовый сок',basePrice:8,demand:0.4,priceSensitivity:1}],
 markup:{min:0,max:200,initial:30}, time:{initialMinute:510,dayRealSecondsPerHour:900,nightRealSecondsPerHour:225,startMinute:540,endMinute:1080},
 customersPerDay:{kiosk:10,store:20}, visitorVariation:0.2, maxUnitsPerProduct:1, popularity:{initial:100,min:20,max:150,referenceMarkup:30,adjustmentRate:0.1,influence:1}, randomSeed:1,
}
// The demonstration shelf uses relative, fictional KRD prices and demand assumptions.
// Water and juice retain the original purchasing-price anchors. Demand is per visit;
// it is calibrated together with the visit rate rather than a standalone market estimate.
export const demoRetailConfig:RetailSimulationConfig = {
 ...preliminaryRetailConfig,
 products: [
  {
    "id": "water",
    "name": "Вода",
    "description": "Базовая повседневная покупка; покупатели легко сравнивают цену",
    "basePrice": 5,
    "demand": 0.0108,
    "priceSensitivity": 1.8
  },
  {
    "id": "juice",
    "name": "Сок",
    "description": "Необязательный напиток, замена воде; средняя чувствительность",
    "basePrice": 8,
    "demand": 0.0054,
    "priceSensitivity": 0.9
  },
  {
    "id": "bread",
    "name": "Хлеб",
    "description": "Частая покупка с хорошо знакомой ценой",
    "basePrice": 6,
    "demand": 0.009,
    "priceSensitivity": 2
  },
  {
    "id": "milk",
    "name": "Молоко",
    "description": "Частая покупка; высока чувствительность к цене",
    "basePrice": 9,
    "demand": 0.0078,
    "priceSensitivity": 1.6
  },
  {
    "id": "eggs",
    "name": "Яйца",
    "description": "Более дорогая упаковка базового продукта",
    "basePrice": 16,
    "demand": 0.00396,
    "priceSensitivity": 1.5
  },
  {
    "id": "rice",
    "name": "Рис",
    "description": "Запасаемый продукт, редкая покупка с сравнением цены",
    "basePrice": 12,
    "demand": 0.0024,
    "priceSensitivity": 1.7
  },
  {
    "id": "pasta",
    "name": "Макароны",
    "description": "Недорогой запасаемый продукт",
    "basePrice": 9,
    "demand": 0.00336,
    "priceSensitivity": 1.5
  },
  {
    "id": "tea",
    "name": "Чай",
    "description": "Упаковка на несколько дней; реже, дороже, умеренно эластично",
    "basePrice": 18,
    "demand": 0.00156,
    "priceSensitivity": 0.8
  },
  {
    "id": "coffee",
    "name": "Кофе",
    "description": "Дорогая редкая упаковка, предпочтения бренда снижают эластичность",
    "basePrice": 25,
    "demand": 0.00108,
    "priceSensitivity": 0.6
  },
  {
    "id": "sugar",
    "name": "Сахар",
    "description": "Ценовой ориентир среди базовых продуктов",
    "basePrice": 10,
    "demand": 0.0024,
    "priceSensitivity": 1.9
  },
  {
    "id": "salt",
    "name": "Соль",
    "description": "Дешёвая редкая покупка; малая абсолютная разница цены",
    "basePrice": 3,
    "demand": 0.00144,
    "priceSensitivity": 0.7
  },
  {
    "id": "cookies",
    "name": "Печенье",
    "description": "Небольшая необязательная покупка к чаю",
    "basePrice": 11,
    "demand": 0.0048,
    "priceSensitivity": 0.7
  },
  {
    "id": "chocolate",
    "name": "Шоколад",
    "description": "Импульсная покупка, широкий выбор замен",
    "basePrice": 12,
    "demand": 0.00336,
    "priceSensitivity": 0.8
  },
  {
    "id": "soap",
    "name": "Мыло",
    "description": "Редкая бытовая покупка, удобство важнее небольшой разницы цены",
    "basePrice": 14,
    "demand": 0.00204,
    "priceSensitivity": 0.6
  },
  {
    "id": "tissues",
    "name": "Салфетки",
    "description": "Небольшая бытовая покупка с умеренной чувствительностью",
    "basePrice": 7,
    "demand": 0.00384,
    "priceSensitivity": 0.5
  }
],
 customersPerDay:{kiosk:650,store:2000}, visitorVariation:0.12,
}
export const preliminaryLevels = [{ name: 'Ларёк', regularExpenses: [] as never[] }]
const demoStartingKiosk:NonNullable<GameConfig['startingKiosk']> = {customersPerDay:44,intentProbability:.54,twoProductProbability:.25,referenceMarkup:30,dailyExpense:50,stock:[
  {productId:'water',quantity:11},
  {productId:'juice',quantity:9},
  {productId:'bread',quantity:9},
  {productId:'milk',quantity:10},
  {productId:'eggs',quantity:6},
  {productId:'rice',quantity:4},
  {productId:'pasta',quantity:5},
  {productId:'coffee',quantity:3},
  {productId:'sugar',quantity:4},
  {productId:'salt',quantity:4},
  {productId:'cookies',quantity:9},
  {productId:'chocolate',quantity:7},
  {productId:'soap',quantity:5},
  {productId:'tissues',quantity:8},
  {productId:'tea',quantity:4}
 ]}
export const demoConfig: GameConfig = { customerMotion:defaultCustomerMotion, dayPhase:defaultDayPhase, timeScaleStepMinutes:defaultTimeScaleStepMinutes, scenePresentation:{customerStartIntervalMs:500}, retail:demoRetailConfig, startingKiosk:demoStartingKiosk, ownerStart: 1250, openingCost: 100, upgradeCost: 400, purchasePrice: 5, salePrice: 20, cutoffHour: 18, minimumDeliveryDays: 1, arrivalHour: 9, tradeStart: demoRetailConfig.time.startMinute/60, tradeEnd: demoRetailConfig.time.endMinute/60, startingDemand: 5, storeCustomerMultiplier: 2, expenses: { kiosk: [{ name: 'Содержание ларька', description: 'Аренда, электричество и ежедневное обслуживание', periodDays: 1, min: 33, max: 37 }], store: [{ name: 'Содержание магазина', description: 'Аренда большей площади, электричество и персонал', periodDays: 1, min: 105, max: 115 }] } }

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
export function levelDescriptor(config:GameConfig,level:LocationLevel,location?:Pick<Location,'startingKioskProfile'>|null):LevelDescriptor {
  const defaults:LevelDescriptor=level==='store'
    ? {name:'Магазин',description:'Большая торговая точка',scene:'store',customerMultiplier:config.storeCustomerMultiplier??2,expenses:config.expenses?.store??[]}
    : {name:'Ларёк',description:'Небольшая торговая точка',scene:'kiosk',customerMultiplier:1,expenses:config.expenses?.kiosk??[]}
  const descriptor={...defaults,...config.levels?.[level]}
  if(level==='kiosk'&&location?.startingKioskProfile&&config.startingKiosk)descriptor.expenses=[{name:'Содержание ларька',description:'Аренда, электричество и ежедневное обслуживание',periodDays:1,amount:config.startingKiosk.dailyExpense}]
  return descriptor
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
 return {...config,...(config.startingKiosk?{startingKiosk:{...config.startingKiosk,dailyExpense:convert(config.startingKiosk.dailyExpense)}}:{}),moneyVersion:3,ownerStart:convert(config.ownerStart),openingCost:convert(config.openingCost),upgradeCost:convert(config.upgradeCost),purchasePrice:convert(config.purchasePrice),salePrice:convert(config.salePrice),
  ...(config.retail?{retail:{...config.retail,minorUnitsPerKrd:1,products:config.retail.products.map(product=>({...product,basePrice:convert(product.basePrice)}))}}:{}),
  ...(config.expenses?{expenses:{kiosk:expenses(config.expenses.kiosk),store:expenses(config.expenses.store)}}:{}),
  ...(config.levels?{levels}:{}),...(config.transitions?{transitions}:{})}
}
