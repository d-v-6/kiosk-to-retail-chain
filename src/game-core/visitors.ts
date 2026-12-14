import type { GameConfig } from './game-config'
import type { GameState, Visit, VisitResult, VisitResultItem } from './game-state'
import { sumMoney } from './ledger'
import {dailyVisitors} from './visit-demand'
import {visitMotion} from './visit-motion'

/** A serialisable generator keeps visits, purchases and expenses reproducible after reload. */
export function randomValue(state:GameState):number {
 state.randomState=(Math.imul(state.randomState??1,1664525)+1013904223)>>>0
 return state.randomState/4294967296
}
export function scheduleVisits(state:GameState, config:GameConfig, controlled?:{customers:number;fromMinute:number}):void {
 const retail=config.retail;if(!retail)return
 state.visitors??=[]
 const {startMinute,endMinute}=retail.time
 for(const loc of state.locations??(state.location?[state.location]:[])) {
  if(!loc.id)continue
  if(!controlled&&state.visitors.some(v=>v.day===state.day&&v.locationId===loc.id))continue
  if(controlled)state.visitors=state.visitors.filter(v=>!(v.day===state.day&&v.locationId===loc.id&&v.status==='scheduled'))
  const variation=retail.visitorVariation??0.2
  const completed=state.visitors.filter(v=>v.day===state.day&&v.locationId===loc.id).length
  const count=controlled?Math.max(0,Math.ceil(controlled.customers*(loc.level==='store'?(config.levels?.store?.customerMultiplier??config.storeCustomerMultiplier??2):(config.levels?.kiosk?.customerMultiplier??1)))-completed):Math.max(0,Math.round(dailyVisitors(config,loc)*(loc.popularity??retail.popularity.initial)/100*(1+(randomValue(state)*2-1)*variation)))
  for(let i=0;i<count;i++){
   const first=Math.max(startMinute+1,(controlled?.fromMinute??startMinute)+1),span=endMinute-first
   if(span<=0)break
   const minute=first+Math.floor(randomValue(state)*span)
   const visit:Visit={id:`visit-${state.day}-${loc.id}-${controlled?`controlled-${completed}-`:''}${i}`,locationId:loc.id,day:state.day,minute,status:'scheduled'}
   visit.motion=visitMotion(visit,config);state.visitors.push(visit)
  }
 }
 state.visitors.sort((a,b)=>a.day-b.day||a.minute-b.minute||a.id.localeCompare(b.id))
}

/** Add one explicit current-time visit without consuming randomness or rebuilding the schedule. */
export function createCurrentVisit(state:GameState,locationId:string,minute:number,config?:GameConfig):Visit {
 const visits=state.visitors??(state.visitors=[])
 const prefix=`debug-visit-${state.day}-${locationId}-${minute}-${state.revision}`
 const existing=new Set(visits.map(visit=>visit.id))
 let id=prefix,suffix=1
 while(existing.has(id))id=`${prefix}-${suffix++}`
 const visit:Visit={id,locationId,day:state.day,minute,status:'scheduled'}
 if(config)visit.motion=visitMotion(visit,config)
 visits.push(visit)
 return visit
}

/** Attach only this visit's freshly produced sales; the service persists before presenting them. */
export function completeVisit(state:GameState,visit:Visit,items:VisitResultItem[],firstEntry:number):void {
 if(visit.status!=='scheduled')throw new Error('Визит уже завершён')
 const sales=state.entries.slice(firstEntry).filter(entry=>entry.kind==='Продажа')
 if(sales.some(entry=>entry.locationId!==visit.locationId||entry.day!==visit.day||entry.hour===undefined||!Number.isFinite(entry.hour)||Math.abs(entry.hour*60-visit.minute)>1e-8))throw new Error('Продажа не соответствует визиту')
 const result:VisitResult={
  outcome:items.some(item=>item.sold>0)?'purchase':items.some(item=>item.unfulfilled>0)?'unavailable':'no-demand',
  items,amount:sumMoney(items.map(item=>item.amount)),entryIds:sales.map(entry=>entry.id),
 }
 if(result.amount!==sumMoney(sales.map(entry=>entry.amount)))throw new Error('Сумма визита не соответствует продажам')
 for(const entry of sales)entry.visitId=visit.id
 visit.result=result;visit.status='completed'
}
