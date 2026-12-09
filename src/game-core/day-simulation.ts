import {closeExpenses} from './regular-expenses'
import {stock,type GameState,type Location} from './game-state'
import {levelDescriptor,type GameConfig} from './game-config'
import {futureDay} from './delivery-date'
import {checkAutoOrder} from './auto-replenishment'
import {addDemand} from './demand'
import {sell,receiveDeliveries} from './trade-actions'

function selectedConfig(config:GameConfig,loc:Location):GameConfig {
 return {...config,purchasePrice:loc.purchasePrice??config.purchasePrice,salePrice:loc.salePrice??config.salePrice}
}
function select(state:GameState,loc:Location):void {state.location=loc;state.selectedLocationId=loc.id}

// One global timeline: finish today's events in all locations before any next-day event.
export function* advanceDaySteps(state:GameState,config:GameConfig,customers=0):Generator<void> {
 const tomorrow=futureDay(state.day,1)
 const locations=state.locations??(state.location?[state.location]:[])
 const selected=state.selectedLocationId,day=state.day,hour=state.hour
 const saleTime=Math.max(hour,config.tradeStart??10)
 const events:{hour:number;kind:'check'|'sales';loc:Location}[]=[]
 for(const loc of locations){
  const rule=loc.automation,marker=loc.lastManualSale
  const saleAlreadyStarted=marker?.day===day&&marker.hour===hour
  if(rule?.enabled&&(rule.hour>hour||(rule.hour===hour&&!saleAlreadyStarted))&&rule.lastCheckedDay!==day)events.push({hour:rule.hour,kind:'check',loc})
  if(customers>0&&saleTime<(config.tradeEnd??18))events.push({hour:saleTime,kind:'sales',loc})
 }
 events.sort((a,b)=>a.hour-b.hour||(a.kind===b.kind?0:a.kind==='check'?-1:1))
 for(const event of events){
  select(state,event.loc);state.hour=event.hour
  const localConfig=selectedConfig(config,event.loc)
  if(event.kind==='check')checkAutoOrder(state,localConfig)
  else {
   const count=Math.ceil(customers*levelDescriptor(config,event.loc.level??'kiosk').customerMultiplier)
   for(let i=0;i<count;i++){
    if(stock(state)>0)sell(state,1,localConfig);else addDemand(state,0,1)
    if((i+1)%100===0)yield
   }
  }
 }
 for(const loc of locations){select(state,loc);closeExpenses(state,selectedConfig(config,loc))}
 state.day=tomorrow
 const early=locations.filter(loc=>loc.automation?.enabled&&loc.automation.hour<config.arrivalHour)
 early.sort((a,b)=>a.automation!.hour-b.automation!.hour)
 for(const loc of early){select(state,loc);state.hour=loc.automation!.hour;checkAutoOrder(state,selectedConfig(config,loc))}
 state.hour=config.arrivalHour
 for(const loc of locations){select(state,loc);receiveDeliveries(state)}
 for(const loc of locations)if(loc.automation?.enabled&&loc.automation.hour===config.arrivalHour){select(state,loc);checkAutoOrder(state,selectedConfig(config,loc))}
 state.location=locations.find(loc=>loc.id===selected)??null;state.selectedLocationId=selected;state.day=tomorrow;state.hour=config.arrivalHour
 yield
}
export function advanceDay(state:GameState,config:GameConfig,customers=0):void {for(const _ of advanceDaySteps(state,config,customers)){/* exhaust same timeline */}}
export function startTradingDay(state:GameState,config:GameConfig):void {
 const target=config.tradeStart??10
 if(state.hour>=target)throw new Error('Торговый день уже начался')
 const selected=state.selectedLocationId,initialHour=state.hour
 const locations=state.locations??(state.location?[state.location]:[])
 const due=locations.filter(loc=>loc.automation?.enabled&&loc.automation.hour>=initialHour&&loc.automation.hour<=target&&loc.automation.lastCheckedDay!==state.day)
 due.sort((a,b)=>a.automation!.hour-b.automation!.hour)
 for(const loc of due){select(state,loc);state.hour=loc.automation!.hour;checkAutoOrder(state,selectedConfig(config,loc))}
 state.location=locations.find(loc=>loc.id===selected)??null;state.selectedLocationId=selected;state.hour=target
}
