import {futureDay} from './delivery-date'
import { stock, type GameState } from './game-state'
import { tradingHours, type GameConfig } from './game-config'
import { lineTotal, positiveInteger, priceWithMarkup, record } from './ledger'
import { addDemand } from './demand'
export function nextDay(state: GameState, config: GameConfig): void {
  const loc=state.location; if (!loc) throw new Error('Сначала откройте ларёк')
  state.day=futureDay(state.day,1); state.hour=config.arrivalHour
  receiveDeliveries(state)
}
export function receiveDeliveries(state:GameState):void {
  const loc=state.location;if(!loc)throw new Error('Сначала откройте ларёк')
  for (const order of loc.orders) if (order.status==='planned' && order.arrivalDay===state.day) {
    if(order.lines){
      const targets=order.lines.map(line=>{const target=loc.products?.find(p=>p.productId===line.productId);if(!target)throw new Error('Товар поставки не найден');return {line,target}})
      order.status='delivered';loc.reserved-=order.amount;loc.cash-=order.amount
      for(const {line,target} of targets){target.lots.push({quantity:line.quantity,price:line.unitPrice});const amount=lineTotal(line.unitPrice,line.quantity);record(state,{kind:'Поставка',product:line.productId,productId:line.productId,amount,quantity:line.quantity,cashDelta:-amount,stockDelta:line.quantity,detail:order.id})}
    }else{order.status='delivered';loc.reserved-=order.amount;loc.cash-=order.amount;loc.lots.push({quantity:order.quantity,price:order.amount/order.quantity});record(state,{kind:'Поставка',product:'Чай',amount:order.amount,quantity:order.quantity,cashDelta:-order.amount,stockDelta:order.quantity,detail:order.id})}
  }
}
export function sell(state: GameState, quantity: number, config: GameConfig, productId?:string): void {
  const loc=state.location; if (!loc) throw new Error('Сначала откройте ларёк')
  const hours=tradingHours(config)
  if (state.hour < hours.start || state.hour >= hours.end) throw new Error('Продажа доступна только в торговые часы')
  if (!positiveInteger(quantity)) throw new Error('Введите положительное целое количество')
  const item=productId===undefined?undefined:loc.products?.find(p=>p.productId===productId)
  const definition=productId===undefined?undefined:config.retail?.products.find(p=>p.id===productId)
  if(productId!==undefined&&(!item||!definition))throw new Error('Товар не найден')
  const lots=item?.lots??loc.lots
  const inStock=productId===undefined?stock(state):lots.reduce((sum,lot)=>sum+lot.quantity,0)
  if (quantity>inStock) throw new Error(`Недостаточно товара: доступно ${inStock}`)
  const amount=lineTotal(item&&definition?priceWithMarkup(definition.basePrice,item.currentMarkup):config.salePrice,quantity); if (!Number.isSafeInteger(loc.cash+amount)) throw new Error('Сумма продажи слишком велика')
  let left=quantity; let cost=0; for (const lot of lots) { const take=Math.min(left,lot.quantity); left-=take; cost+=take*lot.price; if (!left) break }
  if(!Number.isSafeInteger(cost))throw new Error('Себестоимость продажи слишком велика')
  left=quantity;for(const lot of lots){const take=Math.min(left,lot.quantity);lot.quantity-=take;left-=take;if(!left)break}
  loc.cash+=amount; if(!item)addDemand(state,quantity,0); else {const day=item.demand.find(d=>d.day===state.day);if(day)day.sold+=quantity;else item.demand.push({day:state.day,sold:quantity,unfulfilled:0})}; record(state,{kind:'Продажа',product:definition?.name??'Чай',...(productId===undefined?{}:{productId}),amount,quantity,cashDelta:amount,stockDelta:-quantity,detail:`Себестоимость ${cost}`})
}
