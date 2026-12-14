import { isMoney, moneyUnits, moneyFromUnits, moneySubtract, scaleMoney, savedCost, formatMoney } from './ledger'
import type {AutoOrderForecastEvidence} from './forecast-evidence'
export interface Lot { quantity: number; price: number }
export interface OrderLine { productId:string; quantity:number; unitPrice:number }
/** amount is the persisted Order.total contract; retain its name for old saves and evidence. */
export interface Order { ruleId?:string; forecast?:AutoOrderForecastEvidence; id: string; quantity: number; amount: number; arrivalDay: number; status: 'planned' | 'delivered' | 'failed'; source?: 'manual' | 'auto'; createdDay?: number; createdHour?: number; reason?: string; explanation?: string; lines?:OrderLine[] }
export interface Entry { visitId?:string; product?: string; productId?:string; hour?:number; locationId?: string | undefined; id: string; day: number; kind: string; amount: number; quantity: number; cashDelta: number; stockDelta: number; detail: string }
export interface DemandDay { day: number; sold: number; unfulfilled: number }
export interface ReplenishmentRule { id:string; locationId:string; productId:string; hour:number; minimum:number; quantity:number; active:boolean; lastCheckedDay:number|null }
export interface AutomationRule { enabled: boolean; hour: number; minimum: number; lastCheckedDay: number | null }
export interface ExpenseAccrual { ruleIndex?:number; id:string; day:number; name:string; amount:number; paid:boolean }
export interface ProductDefinition { id:string; name:string; description:string; basePrice:number; demand:number; priceSensitivity:number }
export interface LocationProduct { productId:string; lots:Lot[]; currentMarkup:number; futureMarkup:number; demand:DemandDay[]; demandBeforeReset?:number }
export interface VisitResultItem { productId:string|null; name:string; requested:number; sold:number; unfulfilled:number; unitPrice:number; amount:number }
export interface VisitResult { outcome:'purchase'|'unavailable'|'no-demand'; items:VisitResultItem[]; amount:number; entryIds:string[] }
export interface VisitMotion { approachMinutes:number; waitingMinutes:number; leaveMinutes:number }
export interface VisitIntentItem { productId:string|null; name:string; requested:number }
export interface Visit { immediate?:true; motion?:VisitMotion; intent?:VisitIntentItem[]; id:string; locationId:string; day:number; minute:number; status:'scheduled'|'completed'; result?:VisitResult }
export interface LocationPalette { wall:string; roof:string; accent:string }
export interface Location { startingKioskProfile?:true; replenishmentRules?:ReplenishmentRule[]; palette?:LocationPalette; lastManualSale?: {day:number;hour:number} | null; id?: string | undefined; name?: string; openedDay?: number; demandStartDay?: number; level?: 'kiosk' | 'store'; purchasePrice?: number; salePrice?: number; levelStartDay?: number; previousLevelStartDay?: number; previousLevel?: 'kiosk'|'store'; upgradedDay?: number; accruals?: ExpenseAccrual[]; cash: number; reserved: number; lots: Lot[]; orders: Order[]; demandResetDay?: number; demandBeforeReset?: number; demand?: DemandDay[]; automation?: AutomationRule | null; products?:LocationProduct[]; popularity?:number }
export interface GameState { startingStockEligible?:true; clockCheckpoint?:{absoluteMinute:number;fraction:number}; version: number; revision: number; day: number; hour: number; minute?:number; owner: number; location: Location | null; locations?: Location[]; selectedLocationId?: string | null | undefined; entries: Entry[]; lastManualSale?: { day:number; hour:number; locationId?:string } | null; visitors?:Visit[]; randomState?:number; eventCursor?:number }
export const stock = (state: GameState) => state.location?.lots.reduce((sum, lot) => sum + lot.quantity, 0) ?? 0
export const available = (state: GameState) => state.location ? moneySubtract(state.location.cash, state.location.reserved) : 0
export function newGame(owner: number, options?:{initialMinute:number; randomSeed:number;startingStockEligible?:boolean}): GameState {
 if(options&&(!Number.isSafeInteger(options.initialMinute)||options.initialMinute<0||options.initialMinute>=1440||!Number.isSafeInteger(options.randomSeed)||options.randomSeed<0))throw new Error('Некорректные начальные часы или случайность')
 return { ...(options?.startingStockEligible?{startingStockEligible:true as const}:{}),version: 4, revision: 0, day: 0, hour: options ? options.initialMinute/60 : 10, minute:options?.initialMinute??600, owner, location: null, entries: [], lastManualSale:null, visitors:[], randomState:options?.randomSeed??1, eventCursor:0 }
}

/** hour remains the legacy source of truth; minute is its serialisable integer projection. */
export function gameMinute(state:GameState):number {
 const minute=Math.round(state.hour*60)
 if(!Number.isFinite(state.hour)||state.hour<0||state.hour>=24||!Number.isSafeInteger(minute)||minute<0||minute>=1440||Math.abs(state.hour*60-minute)>1e-8)throw new Error('Некорректное игровое время')
 return minute
}
export function synchronizeGameMinute(state:GameState):void {
 state.minute=gameMinute(state)
 if(state.clockCheckpoint?.absoluteMinute!==state.day*1440+state.minute)delete state.clockCheckpoint
}

/** Validate new simulation data before committing it; legacy snapshots may omit it. */
export function validateGameState(state:GameState, products:ProductDefinition[] = [], markupRange:{min:number;max:number} = {min:0,max:200}):void {
 const integer=(n:number)=>Number.isSafeInteger(n)&&n>=0
 if(!Number.isSafeInteger(state.version)||state.version<1||state.version>4)throw new Error('Неподдерживаемая версия сохранения')
 if(!integer(state.revision)||!integer(state.day)||!isMoney(state.owner)||!Number.isFinite(state.hour)||state.hour<0||state.hour>=24||Math.abs(state.hour*60-Math.round(state.hour*60))>1e-8) throw new Error('Некорректное состояние времени или счёта')
 if(state.minute!==undefined&&(!integer(state.minute)||state.minute>=1440||state.minute!==Math.round(state.hour*60)))throw new Error('Игровые минуты не совпадают с часами')
 if(state.clockCheckpoint&&(!integer(state.clockCheckpoint.absoluteMinute)||state.clockCheckpoint.absoluteMinute!==state.day*1440+Math.round(state.hour*60)||!Number.isFinite(state.clockCheckpoint.fraction)||state.clockCheckpoint.fraction<0||state.clockCheckpoint.fraction>=1))throw new Error('Некорректная сохранённая доля минуты')
 if(state.randomState!==undefined&&!integer(state.randomState))throw new Error('Некорректное состояние случайности')
 if(state.eventCursor!==undefined&&!integer(state.eventCursor))throw new Error('Некорректный курсор событий')
 if(state.startingStockEligible!==undefined&&(state.startingStockEligible!==true||(state.locations?.length??0)>0||state.location!==null))throw new Error('Некорректное право первой закупки')
 const identities=new Set<string>()
 for(const loc of state.locations??(state.location?[state.location]:[])){if(loc.startingKioskProfile!==undefined&&loc.startingKioskProfile!==true)throw new Error('Некорректный профиль точки');if(loc.id!==undefined&&(typeof loc.id!=='string'||!loc.id.trim()||identities.has(loc.id)))throw new Error('Некорректный или повторный идентификатор точки');if(loc.id)identities.add(loc.id);if(loc.name!==undefined&&(typeof loc.name!=='string'||!loc.name.trim()))throw new Error('Некорректное имя точки');if(loc.palette!==undefined&&!validLocationPalette(loc.palette))throw new Error('Некорректная палитра точки')}
 if(state.selectedLocationId!==undefined&&state.selectedLocationId!==null&&!identities.has(state.selectedLocationId))throw new Error('Выбранная точка не найдена')
 const ruleIds=new Set<string>()
 const productIds=new Set<string>()
 for(const p of products){if(!p.id||productIds.has(p.id)||!isMoney(p.basePrice)||!Number.isFinite(p.demand)||p.demand<0||p.demand>1||!Number.isFinite(p.priceSensitivity)||p.priceSensitivity<0)throw new Error('Некорректный товар');productIds.add(p.id)}
 for(const loc of state.locations??(state.location?[state.location]:[])){
  if(!isMoney(loc.cash)||!isMoney(loc.reserved)||loc.reserved>loc.cash)throw new Error('Некорректная касса или резерв')
  moneySubtract(loc.cash,loc.reserved)
  for(const price of [loc.purchasePrice,loc.salePrice])if(price!==undefined&&!isMoney(price))throw new Error('Некорректная цена точки')
  for(const debt of loc.accruals??[])if(!isMoney(debt.amount))throw new Error('Некорректная сумма расхода')
  if(loc.lots.some(l=>!integer(l.quantity)||!isMoney(l.price)))throw new Error('Некорректный остаток товара')
  if(loc.popularity!==undefined&&(!Number.isFinite(loc.popularity)||loc.popularity<0))throw new Error('Некорректная популярность')
  const seen=new Set<string>()
  for(const p of loc.products??[]){
   if(!p.productId||seen.has(p.productId)||(products.length>0&&!productIds.has(p.productId)))throw new Error('Некорректный товар точки')
   seen.add(p.productId)
   if(p.demandBeforeReset!==undefined&&(!Number.isFinite(p.demandBeforeReset)||p.demandBeforeReset<0))throw new Error('Некорректный прошлый прогноз')
   if(!integer(p.currentMarkup)||!integer(p.futureMarkup)||p.currentMarkup<markupRange.min||p.currentMarkup>markupRange.max||p.futureMarkup<markupRange.min||p.futureMarkup>markupRange.max)throw new Error('Некорректная наценка')
   if(p.lots.some(l=>!integer(l.quantity)||!isMoney(l.price)))throw new Error('Некорректный остаток товара')
  }
  if(loc.replenishmentRules!==undefined&&!Array.isArray(loc.replenishmentRules))throw new Error('Некорректные правила автозаказа')
  for(const rule of loc.replenishmentRules??[]){
   if(!rule||typeof rule.id!=='string'||!rule.id||ruleIds.has(rule.id)||rule.locationId!==loc.id||!seen.has(rule.productId)||!Number.isFinite(rule.hour)||rule.hour<0||rule.hour>=24||Math.round(rule.hour*60)>=1440||Math.abs(rule.hour*60-Math.round(rule.hour*60))>1e-8||!integer(rule.minimum)||!integer(rule.quantity)||rule.quantity===0||typeof rule.active!=='boolean'||(rule.lastCheckedDay!==null&&(!integer(rule.lastCheckedDay)||rule.lastCheckedDay>state.day)))throw new Error('Некорректное правило автозаказа')
   ruleIds.add(rule.id)
  }
  // Old snapshots may contain historical reservations without detailed orders.
  // Once a new basket is present, all known planned orders must be covered.
  let planned=0n, hasNewPlanned=false
  for(const order of loc.orders){
   if(!isMoney(order.amount))throw new Error('Некорректная сумма заказа')
   if(order.ruleId!==undefined||order.forecast?.ruleId!==undefined||order.forecast?.quantityMode!==undefined){
    const evidence=order.forecast
    if(typeof order.ruleId!=='string'||!order.ruleId||order.source!=='auto'||!evidence||evidence.ruleId!==order.ruleId||evidence.quantityMode!=='fixed'||evidence.quantity!==order.quantity||!integer(evidence.minimum)||evidence.arrivalDay!==order.arrivalDay||evidence.day!==order.createdDay||evidence.hour!==order.createdHour||order.lines?.length!==1||evidence.unitPrice!==order.lines[0]!.unitPrice)throw new Error('Некорректная связь заказа с правилом')
   }
   if(order.forecast!==undefined&&(!order.forecast||!isMoney(order.forecast.unitPrice)))throw new Error('Некорректная цена сохранённого прогноза')
   if(order.lines!==undefined){
    if(!Array.isArray(order.lines)||order.lines.length===0||!isMoney(order.amount)||!integer(order.quantity)||!integer(order.arrivalDay)||!['planned','delivered','failed'].includes(order.status))throw new Error('Некорректный заказ товаров')
    const orderedProducts=new Set<string>();let total=0n,quantity=0n
    for(const line of order.lines){
     if(!line||typeof line.productId!=='string'||!line.productId||orderedProducts.has(line.productId)||!seen.has(line.productId)||!integer(line.quantity)||line.quantity===0||!isMoney(line.unitPrice))throw new Error('Некорректная строка заказа')
     const subtotal=BigInt(line.quantity)*moneyUnits(line.unitPrice)
     moneyFromUnits(subtotal)
     orderedProducts.add(line.productId);quantity+=BigInt(line.quantity);total+=subtotal
    }
    if(total!==moneyUnits(order.amount)||quantity!==BigInt(order.quantity))throw new Error('Сумма или количество заказа не совпадает со строками')
    if(order.status==='planned')hasNewPlanned=true
   }
   if(order.status==='planned'){
    if(!isMoney(order.amount))throw new Error('Некорректная сумма заказа')
    planned+=moneyUnits(order.amount)
   }
  }
  if(hasNewPlanned&&planned>moneyUnits(loc.reserved))throw new Error('Недостаточный резерв для плановых заказов')
 }
 for(const entry of state.entries){if(!isMoney(entry.amount,true)||!isMoney(entry.cashDelta,true))throw new Error('Некорректная денежная запись журнала');if(entry.kind==='Продажа')savedCost(entry.detail)}
 const visitIds=new Set<string>()
 const locationIds=new Set((state.locations??(state.location?[state.location]:[])).map(l=>l.id).filter((id):id is string=>!!id))
 for(const v of state.visitors??[]){if(!v.id||visitIds.has(v.id)||!v.locationId||!locationIds.has(v.locationId)||!integer(v.day)||!Number.isFinite(v.minute)||v.minute<0||v.minute>=1440||(!Number.isSafeInteger(v.minute)&&v.immediate!==true)||(v.immediate!==undefined&&v.immediate!==true)||!['scheduled','completed'].includes(v.status))throw new Error('Некорректный визит');visitIds.add(v.id)}
 for(const visit of state.visitors??[]){
  if(visit.motion!==undefined&&(!visit.motion||![visit.motion.approachMinutes,visit.motion.waitingMinutes,visit.motion.leaveMinutes].every(value=>Number.isFinite(value)&&value>0)||visit.motion.approachMinutes>=1))throw new Error('Некорректное движение покупателя')
  if(visit.intent!==undefined&&(!Array.isArray(visit.intent)||visit.intent.some(item=>!item||(item.productId!==null&&typeof item.productId!=='string')||typeof item.name!=='string'||!Number.isSafeInteger(item.requested)||item.requested<1)))throw new Error('Некорректное намерение покупателя')
 }
 validateVisitResults(state)
}
/** New result evidence must reconcile with exactly its own committed sales. */
function validateVisitResults(state:GameState):void {
 const integer=(value:number)=>Number.isSafeInteger(value)&&value>=0
 const entriesById=new Map<string,Entry[]>(),entriesByVisit=new Map<string,Entry[]>()
 for(const entry of state.entries){
  const sameId=entriesById.get(entry.id)??[];sameId.push(entry);entriesById.set(entry.id,sameId)
  if(entry.visitId!==undefined){
   if(typeof entry.visitId!=='string'||!entry.visitId)throw new Error('Некорректная связь продажи с визитом')
   const related=entriesByVisit.get(entry.visitId)??[];related.push(entry);entriesByVisit.set(entry.visitId,related)
  }
 }
 for(const visit of state.visitors??[]){
  const result=visit.result,related=entriesByVisit.get(visit.id)??[]
  entriesByVisit.delete(visit.id)
  if(result===undefined){if(related.length)throw new Error('Нет результата визита для связанной продажи');continue}
  if(!result||visit.status!=='completed'||!['purchase','unavailable','no-demand'].includes(result.outcome)||!Array.isArray(result.items)||!Array.isArray(result.entryIds)||!isMoney(result.amount))throw new Error('Некорректный результат визита')
  const ids=new Set<string>()
  for(const id of result.entryIds){
   if(typeof id!=='string'||!id||ids.has(id))throw new Error('Некорректные записи результата визита')
   ids.add(id)
   const matches=entriesById.get(id)
   if(matches?.length!==1||matches[0]!.visitId!==visit.id)throw new Error('Результат визита не связан с журналом')
  }
  if(ids.size!==related.length||related.some(entry=>!ids.has(entry.id)))throw new Error('Неполный журнал результата визита')
  let journalAmount=0n
  const salesByProduct=new Map<string|null,{quantity:bigint;amount:bigint;entries:Entry[]}>()
  for(const entry of related){
   if(entry.kind!=='Продажа'||entry.locationId!==visit.locationId||entry.day!==visit.day||entry.hour===undefined||!Number.isFinite(entry.hour)||Math.abs(entry.hour*60-visit.minute)>1e-8||!integer(entry.quantity)||entry.quantity===0||entry.stockDelta!==-entry.quantity||!isMoney(entry.amount)||moneyUnits(entry.cashDelta)!==moneyUnits(entry.amount))throw new Error('Продажа не соответствует результату визита')
   journalAmount+=moneyUnits(entry.amount)
   const product=entry.productId??null,totals=salesByProduct.get(product)??{quantity:0n,amount:0n,entries:[]}
   totals.quantity+=BigInt(entry.quantity);totals.amount+=moneyUnits(entry.amount);totals.entries.push(entry);salesByProduct.set(product,totals)
  }
  let itemAmount=0n
  const products=new Set<string|null>()
  for(const item of result.items){
   if(!item||(item.productId!==null&&(typeof item.productId!=='string'||!item.productId))||products.has(item.productId)||typeof item.name!=='string'||!integer(item.requested)||item.requested===0||!integer(item.sold)||!integer(item.unfulfilled)||BigInt(item.requested)!==BigInt(item.sold)+BigInt(item.unfulfilled)||!isMoney(item.unitPrice)||!isMoney(item.amount)||moneyUnits(item.amount)!==moneyUnits(item.unitPrice)*BigInt(item.sold))throw new Error('Некорректные товары результата визита')
   products.add(item.productId);itemAmount+=moneyUnits(item.amount)
   const sales=salesByProduct.get(item.productId)??{quantity:0n,amount:0n,entries:[]}
   if(sales.quantity!==BigInt(item.sold)||sales.amount!==moneyUnits(item.amount))throw new Error('Товары визита не соответствуют продажам')
   if(sales.entries.some(entry=>moneyUnits(entry.amount)!==moneyUnits(item.unitPrice)*BigInt(entry.quantity)))throw new Error('Цена визита не соответствует продажам')
   salesByProduct.delete(item.productId)
  }
  if(salesByProduct.size||itemAmount!==journalAmount||itemAmount!==moneyUnits(result.amount))throw new Error('Сумма визита не соответствует журналу')
  const outcome=result.items.some(item=>item.sold>0)?'purchase':result.items.some(item=>item.unfulfilled>0)?'unavailable':'no-demand'
  if(result.outcome!==outcome||(outcome==='no-demand'&&result.items.length))throw new Error('Исход визита не соответствует товарам')
 }
 if(entriesByVisit.size)throw new Error('Продажа ссылается на отсутствующий визит')
}

/** Stable scene colors depend on identity, never on current selection or array order. */
export function locationPalette(id:string):LocationPalette {
 let hash=2166136261
 for(const character of id)hash=Math.imul(hash^character.charCodeAt(0),16777619)>>>0
 const ordinal=/^location-([1-9]\d*)$/.exec(id)?.[1]
 const seed=ordinal&&Number.isSafeInteger(Number(ordinal))?Number(ordinal):hash
 const hue=Math.round(((seed%360)*137.508)%360)
 return {wall:`hsl(${hue} 42% 86%)`,roof:`hsl(${(hue+28)%360} 45% 43%)`,accent:`hsl(${(hue+190)%360} 38% 36%)`}
}
function validLocationPalette(palette:LocationPalette):boolean {
 return !!palette&&['wall','roof','accent'].every(key=>typeof palette[key as keyof LocationPalette]==='string'&&!!palette[key as keyof LocationPalette].trim())
}

// Fill legacy identity fields without changing existing names, money, or history.
export function normalizeGame(state:GameState):GameState {
 if(!Number.isSafeInteger(state.version)||state.version<1||state.version>4)throw new Error('Неподдерживаемая версия сохранения')
 if(state.version<3)state.version=2
 synchronizeGameMinute(state)
 state.visitors??=[];state.randomState??=1;state.eventCursor??=0
 if(state.lastManualSale===undefined){const soldToday=state.entries.some(entry=>entry.kind==='Продажа'&&entry.day===state.day);state.lastManualSale=soldToday?{day:state.day,hour:state.hour}:null}
 state.locations??=state.location?[state.location]:[]
 const ids=new Set<string>()
 for(const loc of state.locations){if(loc.id!==undefined){if(typeof loc.id!=='string'||!loc.id.trim()||ids.has(loc.id))throw new Error('Некорректный или повторный идентификатор точки');ids.add(loc.id)}}
 for(const [index,loc] of state.locations.entries()){
  if(loc.id===undefined){let suffix=index+1;while(ids.has(`location-${suffix}`))suffix++;loc.id=`location-${suffix}`;ids.add(loc.id)}
  loc.replenishmentRules??=[]
  loc.name??=`Точка ${index+1}`;loc.palette??=locationPalette(loc.id);loc.level??='kiosk'
  if(typeof loc.name!=='string'||!loc.name.trim()||!validLocationPalette(loc.palette))throw new Error('Некорректные имя или палитра точки')
  loc.openedDay??=state.entries.find(e=>e.kind==='Открытие'&&(e.locationId===loc.id||(!e.locationId&&index===0)))?.day??0
  loc.demandStartDay??=loc.openedDay
  if(loc.lastManualSale===undefined){const marker=state.lastManualSale;const sale=state.entries.findLast(e=>e.kind==='Продажа'&&e.day===state.day&&(e.locationId===loc.id||(!e.locationId&&index===0)));loc.lastManualSale=marker?.day===state.day&&(marker.locationId===loc.id||(!marker.locationId&&sale))?{day:marker.day,hour:marker.hour}:null}
 }
 state.selectedLocationId??=state.location?(state.locations.find(loc=>loc.id===state.location?.id)?.id??state.locations[0]?.id??null):null
 if(state.selectedLocationId!==null&&!ids.has(state.selectedLocationId))throw new Error('Выбранная точка не найдена')
 state.location=state.locations.find(loc=>loc.id===state.selectedLocationId)??null
 for(const entry of state.entries){entry.locationId??=state.locations[0]?.id;if(!entry.product&&(entry.kind==='Продажа'||entry.kind==='Поставка'))entry.product='Чай'}
 if(state.location){
  state.location.orders.forEach(order=>{order.source??='manual'})
  if(!state.location.demand){const days=new Map<number,DemandDay>();for(const entry of state.entries)if(entry.kind==='Продажа'&&entry.locationId===state.location.id){const day=days.get(entry.day)??{day:entry.day,sold:0,unfulfilled:0};day.sold+=entry.quantity;days.set(entry.day,day)}state.location.demand=[...days.values()]}
  state.location.automation??=null
 }
 return state
}

/** Prepare a migration on a private copy. The service publishes it only after save. */
export function migrateMoneyState(source: GameState, oldScale = 1): GameState {
 if(!Number.isSafeInteger(source.version)||source.version<1||source.version>4)throw new Error('Неподдерживаемая версия сохранения')
 const state=normalizeGame(structuredClone(source))
 if(state.version===4)return state
 if(source.version<3){
 const convert=(value:number)=>scaleMoney(value,oldScale)
 state.owner=convert(state.owner)
 for(const loc of state.locations??[]){
  loc.cash=convert(loc.cash);loc.reserved=convert(loc.reserved)
  if(loc.purchasePrice!==undefined)loc.purchasePrice=convert(loc.purchasePrice)
  if(loc.salePrice!==undefined)loc.salePrice=convert(loc.salePrice)
  for(const lot of loc.lots)lot.price=convert(lot.price)
  for(const item of loc.products??[])for(const lot of item.lots)lot.price=convert(lot.price)
  for(const debt of loc.accruals??[])debt.amount=convert(debt.amount)
  for(const order of loc.orders){
   order.amount=convert(order.amount)
   for(const line of order.lines??[])line.unitPrice=convert(line.unitPrice)
   if(order.forecast)order.forecast.unitPrice=convert(order.forecast.unitPrice)
  }
 }
 for(const entry of state.entries){
  entry.amount=convert(entry.amount);entry.cashDelta=convert(entry.cashDelta)
  if(oldScale!==1&&entry.kind==='Продажа'){const cost=savedCost(entry.detail);if(cost!==undefined)entry.detail=`Себестоимость ${formatMoney(convert(cost))}`}
 }
 for(const visit of state.visitors??[])if(visit.result){
  visit.result.amount=convert(visit.result.amount)
  for(const item of visit.result.items){item.unitPrice=convert(item.unitPrice);item.amount=convert(item.amount)}
 }
 }
 if(!Number.isSafeInteger(state.revision+1))throw new Error('Ревизия сохранения слишком велика')
 state.revision++;state.version=4
 return state
}
