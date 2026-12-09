import {futureDay} from './delivery-date'
import { stock, type GameState } from './game-state'
import type { GameConfig } from './game-config'
import { positiveInteger, record } from './ledger'
import { addDemand } from './demand'
export function nextDay(state: GameState, config: GameConfig): void {
  const loc=state.location; if (!loc) throw new Error('Сначала откройте ларёк')
  state.day=futureDay(state.day,1); state.hour=config.arrivalHour
  receiveDeliveries(state)
}
export function receiveDeliveries(state:GameState):void {
  const loc=state.location;if(!loc)throw new Error('Сначала откройте ларёк')
  for (const order of loc.orders) if (order.status==='planned' && order.arrivalDay===state.day) { order.status='delivered'; loc.reserved-=order.amount; loc.cash-=order.amount; loc.lots.push({quantity:order.quantity,price:order.amount/order.quantity}); record(state,{kind:'Поставка',product:'Чай',amount:order.amount,quantity:order.quantity,cashDelta:-order.amount,stockDelta:order.quantity,detail:order.id}) }
}
export function sell(state: GameState, quantity: number, config: GameConfig): void {
  const loc=state.location; if (!loc) throw new Error('Сначала откройте ларёк')
  if (state.hour < (config.tradeStart ?? 10) || state.hour >= (config.tradeEnd ?? 18)) throw new Error('Продажа доступна только в торговые часы')
  if (!positiveInteger(quantity)) throw new Error('Введите положительное целое количество')
  if (quantity>stock(state)) throw new Error(`Недостаточно товара: доступно ${stock(state)}`)
  const amount=quantity*config.salePrice; if (!Number.isSafeInteger(amount)||!Number.isSafeInteger(loc.cash+amount)) throw new Error('Сумма продажи слишком велика')
  let left=quantity; let cost=0; for (const lot of loc.lots) { const take=Math.min(left,lot.quantity); left-=take; cost+=take*lot.price; if (!left) break }
  if(!Number.isSafeInteger(cost))throw new Error('Себестоимость продажи слишком велика')
  left=quantity;for(const lot of loc.lots){const take=Math.min(left,lot.quantity);lot.quantity-=take;left-=take;if(!left)break}
  loc.cash+=amount; addDemand(state,quantity,0); record(state,{kind:'Продажа',product:'Чай',amount,quantity,cashDelta:amount,stockDelta:-quantity,detail:`Себестоимость ${cost}`})
}
