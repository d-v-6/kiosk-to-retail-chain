import type {AutoOrderForecastEvidence} from './forecast-evidence'
export interface Lot { quantity: number; price: number }
export interface Order { forecast?:AutoOrderForecastEvidence; id: string; quantity: number; amount: number; arrivalDay: number; status: 'planned' | 'delivered' | 'failed'; source?: 'manual' | 'auto'; createdDay?: number; createdHour?: number; reason?: string; explanation?: string; lines?:{productId:string;quantity:number;unitPrice:number}[] }
export interface Entry { product?: string; productId?:string; hour?:number; locationId?: string | undefined; id: string; day: number; kind: string; amount: number; quantity: number; cashDelta: number; stockDelta: number; detail: string }
export interface DemandDay { day: number; sold: number; unfulfilled: number }
export interface AutomationRule { enabled: boolean; hour: number; minimum: number; lastCheckedDay: number | null }
export interface ExpenseAccrual { ruleIndex?:number; id:string; day:number; name:string; amount:number; paid:boolean }
export interface ProductDefinition { id:string; name:string; description:string; basePrice:number; demand:number; priceSensitivity:number }
export interface LocationProduct { productId:string; lots:Lot[]; currentMarkup:number; futureMarkup:number; demand:DemandDay[]; demandBeforeReset?:number }
export interface Visit { id:string; locationId:string; day:number; minute:number; status:'scheduled'|'completed' }
export interface Location { lastManualSale?: {day:number;hour:number} | null; id?: string | undefined; name?: string; openedDay?: number; demandStartDay?: number; level?: 'kiosk' | 'store'; purchasePrice?: number; salePrice?: number; levelStartDay?: number; previousLevelStartDay?: number; previousLevel?: 'kiosk'|'store'; upgradedDay?: number; accruals?: ExpenseAccrual[]; cash: number; reserved: number; lots: Lot[]; orders: Order[]; demandResetDay?: number; demandBeforeReset?: number; demand?: DemandDay[]; automation?: AutomationRule | null; products?:LocationProduct[]; popularity?:number }
export interface GameState { version: number; revision: number; day: number; hour: number; owner: number; location: Location | null; locations?: Location[]; selectedLocationId?: string | null | undefined; entries: Entry[]; lastManualSale?: { day:number; hour:number; locationId?:string } | null; visitors?:Visit[]; randomState?:number; eventCursor?:number }
export const stock = (state: GameState) => state.location?.lots.reduce((sum, lot) => sum + lot.quantity, 0) ?? 0
export const available = (state: GameState) => state.location ? state.location.cash - state.location.reserved : 0
export function newGame(owner: number, options?:{initialMinute:number; randomSeed:number}): GameState {
 if(options&&(!Number.isSafeInteger(options.initialMinute)||options.initialMinute<0||options.initialMinute>=1440||!Number.isSafeInteger(options.randomSeed)||options.randomSeed<0))throw new Error('Некорректные начальные часы или случайность')
 return { version: 2, revision: 0, day: 0, hour: options ? options.initialMinute/60 : 10, owner, location: null, entries: [], lastManualSale:null, visitors:[], randomState:options?.randomSeed??1, eventCursor:0 }
}

/** Validate new simulation data before committing it; legacy snapshots may omit it. */
export function validateGameState(state:GameState, products:ProductDefinition[] = [], markupRange:{min:number;max:number} = {min:0,max:200}):void {
 const integer=(n:number)=>Number.isSafeInteger(n)&&n>=0
 if(!Number.isSafeInteger(state.version)||state.version<1||state.version>2)throw new Error('Неподдерживаемая версия сохранения')
 if(!integer(state.revision)||!integer(state.day)||!integer(state.owner)||!Number.isFinite(state.hour)||state.hour<0||state.hour>=24||Math.abs(state.hour*60-Math.round(state.hour*60))>1e-8) throw new Error('Некорректное состояние времени или счёта')
 if(state.randomState!==undefined&&!integer(state.randomState))throw new Error('Некорректное состояние случайности')
 if(state.eventCursor!==undefined&&!integer(state.eventCursor))throw new Error('Некорректный курсор событий')
 const productIds=new Set<string>()
 for(const p of products){if(!p.id||productIds.has(p.id)||!integer(p.basePrice)||!Number.isFinite(p.demand)||p.demand<0||p.demand>1||!Number.isFinite(p.priceSensitivity)||p.priceSensitivity<0)throw new Error('Некорректный товар');productIds.add(p.id)}
 for(const loc of state.locations??(state.location?[state.location]:[])){
  if(!integer(loc.cash)||!integer(loc.reserved)||loc.reserved>loc.cash)throw new Error('Некорректная касса или резерв')
  if(loc.lots.some(l=>!integer(l.quantity)||!integer(l.price)))throw new Error('Некорректный остаток товара')
  if(loc.popularity!==undefined&&(!Number.isFinite(loc.popularity)||loc.popularity<0))throw new Error('Некорректная популярность')
  const seen=new Set<string>()
  for(const p of loc.products??[]){
   if(!p.productId||seen.has(p.productId)||(products.length>0&&!productIds.has(p.productId)))throw new Error('Некорректный товар точки')
   seen.add(p.productId)
   if(p.demandBeforeReset!==undefined&&(!Number.isFinite(p.demandBeforeReset)||p.demandBeforeReset<0))throw new Error('Некорректный прошлый прогноз')
   if(!integer(p.currentMarkup)||!integer(p.futureMarkup)||p.currentMarkup<markupRange.min||p.currentMarkup>markupRange.max||p.futureMarkup<markupRange.min||p.futureMarkup>markupRange.max)throw new Error('Некорректная наценка')
   if(p.lots.some(l=>!integer(l.quantity)||!integer(l.price)))throw new Error('Некорректный остаток товара')
  }
  // Old snapshots may contain historical reservations without detailed orders.
  // Once a new basket is present, all known planned orders must be covered.
  let planned=0n, hasNewPlanned=false
  for(const order of loc.orders){
   if(order.lines!==undefined){
    if(!Array.isArray(order.lines)||order.lines.length===0||!integer(order.amount)||!integer(order.quantity)||!integer(order.arrivalDay)||!['planned','delivered','failed'].includes(order.status))throw new Error('Некорректный заказ товаров')
    const orderedProducts=new Set<string>();let total=0n,quantity=0n
    for(const line of order.lines){
     if(!line||typeof line.productId!=='string'||!line.productId||orderedProducts.has(line.productId)||!seen.has(line.productId)||!integer(line.quantity)||line.quantity===0||!integer(line.unitPrice))throw new Error('Некорректная строка заказа')
     orderedProducts.add(line.productId);quantity+=BigInt(line.quantity);total+=BigInt(line.quantity)*BigInt(line.unitPrice)
    }
    if(total!==BigInt(order.amount)||quantity!==BigInt(order.quantity))throw new Error('Сумма или количество заказа не совпадает со строками')
    if(order.status==='planned')hasNewPlanned=true
   }
   if(order.status==='planned'){
    if(!integer(order.amount))throw new Error('Некорректная сумма заказа')
    planned+=BigInt(order.amount)
   }
  }
  if(hasNewPlanned&&planned>BigInt(loc.reserved))throw new Error('Недостаточный резерв для плановых заказов')
 }
 const visitIds=new Set<string>()
 const locationIds=new Set((state.locations??(state.location?[state.location]:[])).map(l=>l.id).filter((id):id is string=>!!id))
 for(const v of state.visitors??[]){if(!v.id||visitIds.has(v.id)||!v.locationId||!locationIds.has(v.locationId)||!integer(v.day)||!integer(v.minute)||v.minute>=1440||!['scheduled','completed'].includes(v.status))throw new Error('Некорректный визит');visitIds.add(v.id)}
}
// Old snapshots have no demand or automation fields. Reconstruct known sales without changing saved operations.
export function normalizeGame(state: GameState): GameState { if (!Number.isSafeInteger(state.version)||state.version<1||state.version>2) throw new Error('Неподдерживаемая версия сохранения'); state.version=2; state.visitors ??= []; state.randomState ??= 1; state.eventCursor ??= 0; if (state.lastManualSale === undefined) { const soldToday=state.entries.some(entry=>entry.kind==='Продажа' && entry.day===state.day); state.lastManualSale=soldToday ? {day:state.day,hour:state.hour} : null } if (!state.locations) state.locations=state.location ? [state.location] : []; for (const [i,loc] of state.locations.entries()) { loc.id ??= `location-${i+1}`; loc.name ??= `Точка ${i+1}`; loc.level ??= 'kiosk'; loc.openedDay ??= state.entries.find(e=>e.kind==='Открытие' && (e.locationId===loc.id || (!e.locationId && i===0)))?.day ?? 0; loc.demandStartDay ??= loc.openedDay; if(loc.lastManualSale===undefined){const marker=state.lastManualSale;const sale=state.entries.findLast(e=>e.kind==='Продажа' && e.day===state.day && (e.locationId===loc.id || (!e.locationId && i===0)));loc.lastManualSale=marker?.day===state.day && (marker.locationId===loc.id || (!marker.locationId && sale)) ? {day:marker.day,hour:marker.hour} : null} }; state.selectedLocationId ??= state.location ? state.locations[0]?.id ?? null : null; state.location = state.locations.find(loc=>loc.id===state.selectedLocationId) ?? null; for (const entry of state.entries) { entry.locationId ??= state.locations[0]?.id; if (!entry.product && (entry.kind === 'Продажа' || entry.kind === 'Поставка')) entry.product = 'Чай' } if (state.location) { state.location.orders.forEach(o => { o.source ??= 'manual' }); if (!state.location.demand) { const days = new Map<number, DemandDay>(); for (const e of state.entries) if (e.kind === 'Продажа' && e.locationId === state.location.id) { const d = days.get(e.day) ?? { day:e.day, sold:0, unfulfilled:0 }; d.sold += e.quantity; days.set(e.day,d) } state.location.demand = [...days.values()] } state.location.automation ??= null } return state }
