// Preliminary values for this stage; not approved game balance.
export interface ExpenseRule { name:string; description:string; periodDays:number; amount?:number; min?:number; max?:number }
export interface GameConfig { levels?:Partial<Record<LocationLevel,Partial<LevelDescriptor>>>; transitions?:Partial<Record<LocationLevel,LevelTransition|null>>; ownerStart: number; openingCost: number; upgradeCost: number; purchasePrice: number; salePrice: number; cutoffHour: number; minimumDeliveryDays: number; arrivalHour: number; tradeStart?: number; tradeEnd?: number; startingDemand?: number; storeCustomerMultiplier?: number; expenses?: { kiosk: ExpenseRule[]; store: ExpenseRule[] }; random?: () => number }
export const preliminaryLevels = [{ name: 'Ларёк', regularExpenses: [] as never[] }]
export const demoConfig: GameConfig = { ownerStart: 1000, openingCost: 100, upgradeCost: 200, purchasePrice: 5, salePrice: 20, cutoffHour: 18, minimumDeliveryDays: 1, arrivalHour: 9, tradeStart: 10, tradeEnd: 18, startingDemand: 5, storeCustomerMultiplier: 2, expenses: { kiosk: [{ name: 'Содержание ларька', description: 'Ежедневные расходы точки', periodDays: 1, min: 2, max: 4 }], store: [{ name: 'Содержание магазина', description: 'Ежедневные расходы магазина', periodDays: 1, min: 4, max: 6 }] } }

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
