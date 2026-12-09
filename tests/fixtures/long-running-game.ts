import {applyAction} from '../../src/game-core/actions'
import {newGame,normalizeGame,type GameState} from '../../src/game-core/game-state'
import type {GameConfig} from '../../src/game-core/game-config'
export const loadConfig:GameConfig={ownerStart:1000000,openingCost:100,upgradeCost:200,purchasePrice:5,salePrice:20,cutoffHour:18,minimumDeliveryDays:1,arrivalHour:9,tradeStart:10,tradeEnd:18,startingDemand:5,storeCustomerMultiplier:2,expenses:{kiosk:[{name:'Ларёк',description:'Ежедневный расход',periodDays:1,amount:2}],store:[{name:'Магазин',description:'Ежедневный расход',periodDays:1,amount:3}]}}
export const loadAction={type:'simulate',days:120,customers:20} as const
// Prepared opening balances, followed by real game actions. No random samples or SLA.
export function longRunningBase():GameState {
 let state=newGame(loadConfig.ownerStart)
 for(let i=0;i<8;i++){
  state=applyAction(state,{type:'open'},loadConfig)
  const loc=state.location!
  loc.cash=100000
  loc.level=i%2?'store':'kiosk'
  loc.lots=Array.from({length:250},(_,j)=>({quantity:2,price:5+j%3}))
  loc.orders=Array.from({length:40},(_,j)=>({id:`historic-${j}`,quantity:2,amount:10,arrivalDay:0,status:j%2?'delivered' as const:'failed' as const,source:'auto' as const,...(j%2?{}:{reason:'Недостаточно средств'})}))
  loc.accruals=Array.from({length:100},(_,j)=>({id:`historic-debt-${j}`,day:0,name:'Историческая статья',amount:2,paid:true}))
  loc.accruals.push({id:'old-unpaid',day:0,name:'Старый долг',amount:500000,paid:false})
  loc.automation={enabled:true,hour:10,minimum:100,lastCheckedDay:null}
 }
 state=applyAction(state,{type:'select-location',id:'location-1'},loadConfig)
 return normalizeGame(state)
}
