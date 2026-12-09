import { closeExpenses } from './regular-expenses'
import { stock, type GameState } from './game-state'
import type { GameConfig } from './game-config'
import { checkAutoOrder } from './auto-replenishment'
import { addDemand } from './demand'
import { sell, nextDay } from './trade-actions'
// A single transition processes remaining events today and the next morning, for both paths.
function* advanceOne(state: GameState, config: GameConfig, customers = 0): Generator<void> {
 const rule=state.location?.automation
 const saleTime=Math.max(state.hour,config.tradeStart??10)
 const events: {hour:number; kind:'check'|'sales'}[]=[]
 const saleAlreadyStarted=state.location?.lastManualSale?.day===state.day && state.location.lastManualSale.hour===state.hour
 if(rule?.enabled && (rule.hour>state.hour || (rule.hour===state.hour && !saleAlreadyStarted)) && rule.lastCheckedDay!==state.day) events.push({hour:rule.hour,kind:'check'})
 if(customers>0 && saleTime<(config.tradeEnd??18)) events.push({hour:saleTime,kind:'sales'})
 events.sort((a,b)=>a.hour-b.hour||(a.kind==='check'?-1:1))
 for(const event of events){state.hour=event.hour;if(event.kind==='check')checkAutoOrder(state,config);else for(let i=0;i<customers;i++){if(stock(state)>0)sell(state,1,config);else addDemand(state,0,1);if((i+1)%100===0)yield}}
 closeExpenses(state,config)
 // Rules scheduled before arrival happen before it; at arrival the delivery happens first.
 const nextRule=state.location?.automation
 if(nextRule?.enabled && nextRule.hour<config.arrivalHour){state.day++;state.hour=nextRule.hour;checkAutoOrder(state,config);state.day--}
 nextDay(state,config)
 if(nextRule?.enabled && nextRule.hour===config.arrivalHour)checkAutoOrder(state,config)
}

export function* advanceDaySteps(state: GameState, config: GameConfig, customers = 0): Generator<void> {
 const locations=state.locations ?? (state.location ? [state.location] : []); const selected=state.selectedLocationId; const day=state.day, hour=state.hour
 for(const loc of locations){ state.location=loc; state.selectedLocationId=loc.id; state.day=day; state.hour=hour; yield* advanceOne(state,{...config,purchasePrice:loc.purchasePrice??config.purchasePrice,salePrice:loc.salePrice??config.salePrice},loc.level === 'store' ? Math.ceil(customers*(config.storeCustomerMultiplier??2)) : customers) }
 state.location=locations.find(x=>x.id===selected)??null; state.selectedLocationId=selected; state.day=day+1; state.hour=config.arrivalHour
 yield
}

// The synchronous core consumes exactly the same event sequence as the cooperative service.
export function advanceDay(state:GameState, config:GameConfig, customers=0):void { for(const _ of advanceDaySteps(state,config,customers)) { /* exhaust */ } }

// Move to opening without skipping scheduled checks in any location.
export function startTradingDay(state: GameState, config: GameConfig): void {
 const target=config.tradeStart??10
 if(state.hour>=target) throw new Error('Торговый день уже начался')
 const selected=state.selectedLocationId; const initialHour=state.hour
 for(const loc of state.locations??(state.location?[state.location]:[])) {
   state.location=loc;state.selectedLocationId=loc.id
   const rule=loc.automation
   if(rule?.enabled && rule.hour>=initialHour && rule.hour<=target && rule.lastCheckedDay!==state.day){state.hour=rule.hour;checkAutoOrder(state,{...config,purchasePrice:loc.purchasePrice??config.purchasePrice})}
 }
 state.location=state.locations?.find(loc=>loc.id===selected)??null;state.selectedLocationId=selected;state.hour=target
}
