import { earliestDeliveryDay } from './delivery-date'
import type { GameState } from './game-state'
import { available } from './game-state'
import type { GameConfig } from './game-config'
import { lineTotal, positiveInteger } from './ledger'

export interface ProductOrderLine { productId:string; quantity:number; unitPrice:number }

/** Price and validate the complete basket before reserving any money. */
export function placeProductOrder(state:GameState, lines:{productId:string;quantity:number}[], arrivalDay:number, config:GameConfig):void {
  const loc=state.location
  if(!loc) throw new Error('Сначала откройте ларёк')
  if(!config.retail || !Array.isArray(lines) || lines.length===0) throw new Error('Добавьте товары в заказ')
  const earliest=earliestDeliveryDay(state.day,state.hour,config)
  if(!Number.isSafeInteger(arrivalDay)||arrivalDay<earliest) throw new Error(`Ближайшая поставка: день ${earliest}`)
  const seen=new Set<string>()
  let amount=0, quantity=0
  const priced:ProductOrderLine[]=lines.map(line=>{
    const product=config.retail!.products.find(p=>p.id===line.productId)
    if(!product || seen.has(line.productId) || !positiveInteger(line.quantity)) throw new Error('Проверьте товары и количество')
    seen.add(line.productId)
    const subtotal=lineTotal(product.basePrice,line.quantity)
    amount+=subtotal; quantity+=line.quantity
    if(!Number.isSafeInteger(amount)||!Number.isSafeInteger(quantity)) throw new Error('Сумма заказа слишком велика')
    return {productId:product.id,quantity:line.quantity,unitPrice:product.basePrice}
  })
  if(amount>available(state)) throw new Error(`Недостаточно средств: ${amount-available(state)}`)
  loc.reserved+=amount
  loc.orders.push({id:`order-${state.revision+1}-${loc.orders.length}`,quantity,amount,arrivalDay,status:'planned',source:'manual',createdDay:state.day,createdHour:state.hour,lines:priced})
}
export function placeOrder(state: GameState, quantity: number, arrivalDay: number, config: GameConfig): void {
  const loc=state.location; if (!loc) throw new Error('Сначала откройте ларёк')
  if (!positiveInteger(quantity)) throw new Error('Введите положительное целое количество')
  const earliest=earliestDeliveryDay(state.day,state.hour,config)
  if (!Number.isSafeInteger(arrivalDay)||arrivalDay<earliest) throw new Error(`Ближайшая поставка: день ${earliest}`)
  const amount=quantity*config.purchasePrice; if (!Number.isSafeInteger(amount)) throw new Error('Сумма заказа слишком велика')
  if (amount>available(state)) throw new Error(`Недостаточно средств: ${amount-available(state)}`)
  loc.reserved+=amount; loc.orders.push({id:`order-${state.revision+1}`,quantity,amount,arrivalDay,status:'planned',source:'manual',createdDay:state.day,createdHour:state.hour})
}
