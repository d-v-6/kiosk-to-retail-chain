import {startingKiosk,chooseStartingIntent} from './visit-demand'
import { lineTotal, priceWithMarkup } from './ledger'
import {closeExpenses} from './regular-expenses'
import {stock,gameMinute,type GameState,type Location,type Visit,type VisitIntentItem,type VisitResultItem} from './game-state'
import {levelDescriptor,tradingHours,type GameConfig} from './game-config'
import {futureDay} from './delivery-date'
import {checkAutoOrder,checkReplenishmentRules} from './auto-replenishment'
import {addDemand,purchaseProbability} from './demand'
import {sell,receiveDeliveries} from './trade-actions'
import {randomValue,scheduleVisits,completeVisit,createCurrentVisit} from './visitors'
import {updatePopularity} from './popularity'
import {visitMotion,nextVisitPreparation} from './visit-motion'

function selectedConfig(config:GameConfig,loc:Location):GameConfig {
 return {...config,purchasePrice:loc.purchasePrice??config.purchasePrice,salePrice:loc.salePrice??config.salePrice}
}
function select(state:GameState,loc:Location):void {state.location=loc;state.selectedLocationId=loc.id}
/** Called only when the timeline reaches opening; replay and reload never reapply a later edit. */
function applyMarkups(loc:Location):void {for(const product of loc.products??[])product.currentMarkup=product.futureMarkup}
/** Freeze only demand; inventory remains authoritative at the later arrival. */
function chooseIntent(state:GameState,config:GameConfig,visit:Visit,controlled:boolean):VisitIntentItem[] {
 const retail=config.retail!,loc=(state.locations??[]).find(item=>item.id===visit.locationId)!
 const intent:VisitIntentItem[]=[]
 const hasLegacyTea=loc.lots.length>0||(loc.demand?.length??0)>0||loc.orders.some(order=>!order.lines)
 if(controlled&&hasLegacyTea)intent.push({productId:null,name:'Чай',requested:1})
 if(startingKiosk(config,loc))return [...intent,...chooseStartingIntent(state,config,loc)]
 for(const item of loc.products??[]){
  const product=retail.products.find(product=>product.id===item.productId)
  if(!product||randomValue(state)>=purchaseProbability(product,item.currentMarkup))continue
  const maxUnits=Math.max(1,Math.floor(retail.maxUnitsPerProduct??1))
  intent.push({productId:product.id,name:product.name,requested:maxUnits===1?1:1+Math.floor(randomValue(state)*maxUnits)})
 }
 return intent
}
/** An engine deadline prepares the whole next arrival slot in its ordinary RNG
 * order. No inventory, money, demand history or sales are committed here. */
export function prepareVisits(state:GameState,config:GameConfig,absoluteMinute:number):void {
 const now=state.day*1440+Math.round(state.hour*60)
 if(!Number.isFinite(absoluteMinute)||absoluteMinute<now||absoluteMinute>=now+1)throw new Error('Некорректное время подготовки покупателей')
 const next=nextVisitPreparation(state,config)
 if(next===undefined||absoluteMinute+1e-8<next)return
 state.clockCheckpoint={absoluteMinute:now,fraction:Math.round((absoluteMinute-now)*1e9)/1e9}
 for(const visit of (state.visitors??[]).filter(visit=>visit.status==='scheduled'&&!visit.immediate&&!visit.intent&&visit.day*1440+visit.minute===now+1).sort((a,b)=>a.id.localeCompare(b.id))){
  visit.motion??=visitMotion(visit,config)
  visit.intent=chooseIntent(state,config,visit,false)
 }
}
function processVisit(state:GameState,config:GameConfig,visit:Visit,controlled:boolean):void {
 const retail=config.retail;if(!retail||visit.status!=='scheduled')return
 const loc=(state.locations??(state.location?[state.location]:[])).find(x=>x.id===visit.locationId)
 if(!loc)throw new Error('Точка визита не найдена')
 select(state,loc)
 const firstEntry=state.entries.length,items:VisitResultItem[]=[]
 visit.motion??=visitMotion(visit,config)
 visit.intent??=chooseIntent(state,config,visit,controlled)
 for(const wanted of visit.intent){
  if(wanted.productId===null){
   const localConfig=selectedConfig(config,loc),sold=stock(state)>0?1:0
   if(sold)sell(state,1,localConfig);else addDemand(state,0,1)
   items.push({...wanted,sold,unfulfilled:1-sold,unitPrice:localConfig.salePrice,amount:lineTotal(localConfig.salePrice,sold)})
   continue
  }
  const product=retail.products.find(product=>product.id===wanted.productId),item=loc.products?.find(item=>item.productId===wanted.productId)
  if(!product||!item)throw new Error('Товар намерения покупателя не найден')
  const inStock=item.lots.reduce((sum,lot)=>sum+lot.quantity,0),quantity=Math.min(wanted.requested,inStock)
  if(quantity>0)sell(state,quantity,selectedConfig(config,loc),item.productId)
  if(wanted.requested>quantity){let day=item.demand.find(x=>x.day===state.day);if(!day){day={day:state.day,sold:0,unfulfilled:0};item.demand.push(day)}day.unfulfilled+=wanted.requested-quantity}
  const unitPrice=priceWithMarkup(product.basePrice,item.currentMarkup)
  items.push({...wanted,sold:quantity,unfulfilled:wanted.requested-quantity,unitPrice,amount:lineTotal(unitPrice,quantity)})
 }
 completeVisit(state,visit,items,firstEntry)
}

/** Explicit debug visit still uses ordinary demand, inventory, FIFO and result processing. */
export function addCurrentCustomer(state:GameState,config:GameConfig,absoluteMinute=state.day*1440+gameMinute(state)+(state.clockCheckpoint?.fraction??0)):void {
 const retail=config.retail,minute=gameMinute(state),location=state.location,now=state.day*1440+minute
 if(!retail)throw new Error('Симуляция покупателей не настроена')
 if(!location?.id||!state.locations?.some(item=>item.id===location.id))throw new Error('Сначала выберите торговую точку')
 if(!Number.isSafeInteger(state.day)||state.day<0||!Number.isSafeInteger(now)||!Number.isFinite(absoluteMinute)||absoluteMinute<now||absoluteMinute>=now+1)throw new Error('Некорректный игровой день')
 if(minute<retail.time.startMinute||minute>=retail.time.endMinute)throw new Error('Покупатель доступен только в торговые часы')
 const visit=createCurrentVisit(state,location.id,minute,config)
 const arrival=Math.round((absoluteMinute-state.day*1440+visit.motion!.approachMinutes)*1e9)/1e9
 if(arrival>=retail.time.endMinute)throw new Error('Покупатель не успеет подойти до закрытия')
 visit.minute=arrival;visit.immediate=true;visit.intent=chooseIntent(state,config,visit,false)
 state.clockCheckpoint={absoluteMinute:now,fraction:Math.round((absoluteMinute-now)*1e9)/1e9}
}

/** Sub-minute arrivals use the ordinary transaction pipeline without advancing
 * the integer economic clock or asking the scene to trigger a sale. */
export function arriveVisits(state:GameState,config:GameConfig,absoluteMinute:number):void {
 const now=state.day*1440+gameMinute(state)
 if(!Number.isFinite(absoluteMinute)||absoluteMinute<now||absoluteMinute>=now+1)throw new Error('Некорректное время прибытия покупателей')
 const selected=state.selectedLocationId,hour=state.hour
 for(const visit of (state.visitors??[]).filter(visit=>visit.immediate&&visit.status==='scheduled'&&visit.day*1440+visit.minute<=absoluteMinute+1e-8).sort((a,b)=>a.day-b.day||a.minute-b.minute||a.id.localeCompare(b.id))){
  state.hour=visit.minute/60
  processVisit(state,config,visit,false)
 }
 state.hour=hour;state.location=state.locations?.find(location=>location.id===selected)??null;state.selectedLocationId=selected
 state.clockCheckpoint={absoluteMinute:now,fraction:Math.round((absoluteMinute-now)*1e9)/1e9}
}

// One global timeline: finish today's events in all locations before any next-day event.
export function* advanceDaySteps(state:GameState,config:GameConfig,customers=0,controlled=false):Generator<void> {
 if(config.retail){
  // The controlled flow replaces, rather than adds to, scheduled retail visitors.
  const tomorrow=futureDay(state.day,1)
  const now=Math.round(state.hour*60),start=config.retail.time.startMinute,end=config.retail.time.endMinute
  if(controlled){
   const selected=state.selectedLocationId,locations=state.locations??(state.location?[state.location]:[])
   for(const loc of locations){
    const rule=loc.automation,marker=loc.lastManualSale
    if(rule?.enabled&&rule.hour===state.hour&&rule.lastCheckedDay!==state.day&&!(marker?.day===state.day&&marker.hour===state.hour)){
     select(state,loc);checkAutoOrder(state,selectedConfig(config,loc))
    }
    if(!(marker?.day===state.day&&marker.hour===state.hour)){select(state,loc);checkReplenishmentRules(state,selectedConfig(config,loc))}
   }
   state.location=locations.find(loc=>loc.id===selected)??null;state.selectedLocationId=selected
  }
  if(controlled&&now>=start&&now<end){
   const selected=state.selectedLocationId
   scheduleVisits(state,config,{customers,fromMinute:now-1})
   for(const visit of state.visitors??[])if(visit.day===state.day&&visit.minute===now&&visit.status==='scheduled')processVisit(state,config,visit,true)
   state.location=(state.locations??[]).find(loc=>loc.id===selected)??null;state.selectedLocationId=selected
  }
  const remaining=(tomorrow-state.day)*1440+Math.round(config.arrivalHour*60)-Math.round(state.hour*60)
  if(!Number.isSafeInteger(remaining)||remaining<0)throw new Error('Проверьте время поставки')
  for(let left=remaining;left>0;){const untilMidnight=1440-Math.round(state.hour*60);const step=Math.min(left,60,untilMidnight);advanceMinutes(state,config,step,controlled&&state.day<tomorrow?customers:undefined);left-=step;yield}
  return
 }
 const tomorrow=futureDay(state.day,1)
 const locations=state.locations??(state.location?[state.location]:[])
 const selected=state.selectedLocationId,day=state.day,hour=state.hour
 const saleTime=Math.max(hour,tradingHours(config).start)
 const events:{hour:number;kind:'check'|'sales';loc:Location}[]=[]
 for(const loc of locations){
  const rule=loc.automation,marker=loc.lastManualSale
  const saleAlreadyStarted=marker?.day===day&&marker.hour===hour
  if(rule?.enabled&&(rule.hour>hour||(rule.hour===hour&&!saleAlreadyStarted))&&rule.lastCheckedDay!==day)events.push({hour:rule.hour,kind:'check',loc})
  if(customers>0&&saleTime<tradingHours(config).end)events.push({hour:saleTime,kind:'sales',loc})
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
 for(const loc of locations){select(state,loc);receiveDeliveries(state);if(config.arrivalHour===tradingHours(config).start)applyMarkups(loc)}
 for(const loc of locations)if(loc.automation?.enabled&&loc.automation.hour===config.arrivalHour){select(state,loc);checkAutoOrder(state,selectedConfig(config,loc))}
 state.location=locations.find(loc=>loc.id===selected)??null;state.selectedLocationId=selected;state.day=tomorrow;state.hour=config.arrivalHour
 yield
}
export function advanceDay(state:GameState,config:GameConfig,customers=0,controlled=false):void {for(const _ of advanceDaySteps(state,config,customers,controlled)){/* exhaust same timeline */}}
export function startTradingDay(state:GameState,config:GameConfig):void {
 const target=tradingHours(config).start
 if(state.hour>=target)throw new Error('Торговый день уже начался')
 if(config.retail){advanceMinutes(state,config,Math.round((target-state.hour)*60));return}
 const selected=state.selectedLocationId,initialHour=state.hour
 const locations=state.locations??(state.location?[state.location]:[])
 const due=locations.filter(loc=>loc.automation?.enabled&&loc.automation.hour>=initialHour&&loc.automation.hour<=target&&loc.automation.lastCheckedDay!==state.day)
 due.sort((a,b)=>a.automation!.hour-b.automation!.hour)
 for(const loc of due){select(state,loc);state.hour=loc.automation!.hour;checkAutoOrder(state,selectedConfig(config,loc))}
 state.location=locations.find(loc=>loc.id===selected)??null;state.selectedLocationId=selected;state.hour=target
 for(const loc of locations)applyMarkups(loc)
}

/** Process each crossed minute exactly once. Economic events happen at their clock boundaries. */
export function advanceMinutes(state:GameState,config:GameConfig,minutes:number,controlledCustomers?:number):void {
 if(!Number.isSafeInteger(minutes)||minutes<0||!Number.isSafeInteger(state.day*1440+Math.round(state.hour*60)+minutes))throw new Error('Проверьте время')
 const retail=config.retail;if(!retail)throw new Error('Симуляция времени не настроена')
 const locations=state.locations??(state.location?[state.location]:[])
 const selected=state.selectedLocationId
 let currentVisits=(state.visitors??[]).filter(v=>v.day===state.day&&v.status==='scheduled').sort((a,b)=>a.minute-b.minute||a.id.localeCompare(b.id)),visitIndex=0
 for(let i=0;i<minutes;i++){
  let minute=Math.round(state.hour*60)+1
  while(visitIndex<currentVisits.length&&currentVisits[visitIndex]!.minute<minute){
   const visit=currentVisits[visitIndex++]!
   if(visit.immediate){state.hour=visit.minute/60;processVisit(state,config,visit,controlledCustomers!==undefined)}
  }
  if(minute>=1440){state.day=futureDay(state.day,1);minute=0;currentVisits=(state.visitors??[]).filter(v=>v.day===state.day&&v.status==='scheduled').sort((a,b)=>a.minute-b.minute||a.id.localeCompare(b.id));visitIndex=0}
  state.hour=minute/60;state.minute=minute
  if(minute===retail.time.startMinute){
   for(const loc of locations){select(state,loc);receiveDeliveries(state);applyMarkups(loc)}
   scheduleVisits(state,config,controlledCustomers===undefined?undefined:{customers:controlledCustomers,fromMinute:minute})
   currentVisits=(state.visitors??[]).filter(v=>v.day===state.day&&v.status==='scheduled').sort((a,b)=>a.minute-b.minute||a.id.localeCompare(b.id));visitIndex=0
  }
  for(const loc of locations){
   const rule=loc.automation
   if(rule?.enabled&&Math.round(rule.hour*60)===minute&&rule.lastCheckedDay!==state.day){select(state,loc);checkAutoOrder(state,selectedConfig(config,loc))}
   if(loc.replenishmentRules?.some(rule=>rule.active&&rule.lastCheckedDay!==state.day&&Math.round(rule.hour*60)===minute)){select(state,loc);checkReplenishmentRules(state,selectedConfig(config,loc))}
  }
  while(visitIndex<currentVisits.length&&currentVisits[visitIndex]!.minute<minute)visitIndex++
  while(visitIndex<currentVisits.length&&currentVisits[visitIndex]!.minute===minute){
   const visit=currentVisits[visitIndex++]!
   processVisit(state,config,visit,controlledCustomers!==undefined)
  }
  if(minute===retail.time.endMinute)for(const loc of locations){select(state,loc);closeExpenses(state,{...selectedConfig(config,loc),random:()=>randomValue(state)});updatePopularity(loc,config)}
  state.eventCursor=state.day*1440+minute
 }
 state.location=locations.find(loc=>loc.id===selected)??null;state.selectedLocationId=selected
}

/** Advance to the configured morning on the target date via the same event path as ticks. */
export function* advanceDaysSteps(state:GameState,config:GameConfig,days:number):Generator<void> {
 if(!Number.isSafeInteger(days)||days<1||!config.retail)throw new Error('Проверьте количество дней')
 const targetDay=futureDay(state.day,days)
 const minutes=(targetDay-state.day)*1440+config.retail.time.initialMinute-Math.round(state.hour*60)
 if(!Number.isSafeInteger(minutes)||minutes<0)throw new Error('Игровая дата выходит за безопасный диапазон')
 for(let left=minutes;left>0;){const step=Math.min(left,1440);advanceMinutes(state,config,step);left-=step;yield}
}
export function advanceDays(state:GameState,config:GameConfig,days:number):void {for(const _ of advanceDaysSteps(state,config,days)){/* same event timeline */}}

/** Validate an absolute future target before processing any economic event. */
function minutesToTarget(state:GameState,day:number,minute:number):number {
 if(!Number.isSafeInteger(day)||day<0||!Number.isSafeInteger(minute)||minute<0||minute>=1440||!Number.isSafeInteger(state.day)||state.day<0)throw new Error('Проверьте день и время перемотки')
 const current=BigInt(state.day)*1440n+BigInt(gameMinute(state)),target=BigInt(day)*1440n+BigInt(minute),limit=BigInt(Number.MAX_SAFE_INTEGER)
 if(current>limit||target>limit)throw new Error('Игровая дата выходит за безопасный диапазон')
 if(target<=current)throw new Error('Выберите будущий день и время')
 return Number(target-current)
}

/** Each bounded slice uses exactly the same minute/event processor as the live clock. */
export function* advanceToSteps(state:GameState,config:GameConfig,day:number,minute:number):Generator<void> {
 if(!config.retail)throw new Error('Симуляция времени не настроена')
 const count=minutesToTarget(state,day,minute)
 for(let left=count;left>0;){const step=Math.min(left,60);advanceMinutes(state,config,step);left-=step;yield}
}
export function advanceTo(state:GameState,config:GameConfig,day:number,minute:number):void {
 for(const _ of advanceToSteps(state,config,day,minute)){/* same event timeline without asynchronous publication */}
}
