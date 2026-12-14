import { earliestDeliveryDay } from './delivery-date'
import type { GameState, Order, OrderLine } from './game-state'
import { available } from './game-state'
import type { GameConfig } from './game-config'
import { lineTotal, moneyAdd, moneySubtract, moneyUnits, moneyFromUnits, positiveInteger } from './ledger'

export type ProductOrderLine = OrderLine

function reservationAfterOrder(state:GameState,amount:number):number {
  const funds=available(state)
  if(amount>funds)throw new Error(`Недостаточно средств: ${moneySubtract(amount,funds)}`)
  // Available funds are a public Money result too; never persist an unusable balance.
  moneySubtract(funds,amount)
  return moneyAdd(state.location!.reserved,amount)
}

/** Price and validate the complete basket before reserving any money. */
export function placeProductOrder(state:GameState, lines:{productId:string;quantity:number}[], arrivalDay:number, config:GameConfig):void {
 placePricedOrder(state,lines,arrivalDay,config,earliestDeliveryDay(state.day,state.hour,config))
}
/** Explicit first-opening exception; ordinary orders keep their existing deadline. */
export function placeOpeningStockOrder(state:GameState,config:GameConfig):void {
 const loc=state.location
 if(!state.startingStockEligible||!config.startingKiosk||!loc?.startingKioskProfile||loc.openedDay!==state.day||loc.orders.length||loc.products?.some(item=>item.lots.length))throw new Error('Первая закупка к открытию уже недоступна')
 placePricedOrder(state,config.startingKiosk.stock,state.day,config,state.day)
}
function placePricedOrder(state:GameState, lines:{productId:string;quantity:number}[], arrivalDay:number, config:GameConfig,earliest:number):void {
  const loc=state.location
  if(!loc) throw new Error('Сначала откройте ларёк')
  if(!config.retail || !Array.isArray(lines) || lines.length===0) throw new Error('Добавьте товары в заказ')
  if(!Number.isSafeInteger(arrivalDay)||arrivalDay<earliest) throw new Error(`Ближайшая поставка: день ${earliest}`)
  const seen=new Set<string>()
  let amountUnits=0n, quantity=0
  const priced:ProductOrderLine[]=lines.map(line=>{
    if(!line||typeof line.productId!=='string')throw new Error('Проверьте товары и количество')
    const product=config.retail!.products.find(p=>p.id===line.productId)
    if(!product || seen.has(line.productId) || !positiveInteger(line.quantity)) throw new Error('Проверьте товары и количество')
    seen.add(line.productId)
    // Delivery publishes each line subtotal as a journal amount, so validate it independently.
    const subtotal=lineTotal(product.basePrice,line.quantity)
    amountUnits+=moneyUnits(subtotal); quantity+=line.quantity
    if(!Number.isSafeInteger(quantity)) throw new Error('Сумма заказа слишком велика')
    return {productId:product.id,quantity:line.quantity,unitPrice:product.basePrice}
  })
  const amount=moneyFromUnits(amountUnits)
  const reserved=reservationAfterOrder(state,amount)
  const draft:Order={id:`order-${state.revision+1}-${loc.orders.length}`,quantity,amount,arrivalDay,status:'planned',source:'manual',createdDay:state.day,createdHour:state.hour,lines:priced}
  // All lines and the exact aggregate reserve are validated before either is published.
  loc.reserved=reserved
  loc.orders.push(draft)
}
export function placeOrder(state: GameState, quantity: number, arrivalDay: number, config: GameConfig): void {
  const loc=state.location; if (!loc) throw new Error('Сначала откройте ларёк')
  if (!positiveInteger(quantity)) throw new Error('Введите положительное целое количество')
  const earliest=earliestDeliveryDay(state.day,state.hour,config)
  if (!Number.isSafeInteger(arrivalDay)||arrivalDay<earliest) throw new Error(`Ближайшая поставка: день ${earliest}`)
  const amount=lineTotal(config.purchasePrice,quantity)
  const reserved=reservationAfterOrder(state,amount)
  loc.reserved=reserved; loc.orders.push({id:`order-${state.revision+1}`,quantity,amount,arrivalDay,status:'planned',source:'manual',createdDay:state.day,createdHour:state.hour})
}
