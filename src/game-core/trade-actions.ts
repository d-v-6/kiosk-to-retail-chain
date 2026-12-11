import {futureDay} from './delivery-date'
import { stock, type GameState } from './game-state'
import { tradingHours, type GameConfig } from './game-config'
import { lineTotal, moneyAdd, moneySubtract, moneyUnits, moneyFromUnits, formatMoney, positiveInteger, priceWithMarkup, record } from './ledger'
import { addDemand } from './demand'
export function nextDay(state: GameState, config: GameConfig): void {
  const loc=state.location; if (!loc) throw new Error('Сначала откройте ларёк')
  state.day=futureDay(state.day,1); state.hour=config.arrivalHour
  receiveDeliveries(state)
}
export function receiveDeliveries(state:GameState):void {
  const loc=state.location;if(!loc)throw new Error('Сначала откройте ларёк')
  for (const order of loc.orders) if (order.status==='planned' && order.arrivalDay===state.day) {
    const reserved=moneySubtract(loc.reserved,order.amount),cash=moneySubtract(loc.cash,order.amount)
    if(order.lines){
      const targets=order.lines.map(line=>{const target=loc.products?.find(p=>p.productId===line.productId);if(!target)throw new Error('Товар поставки не найден');return {line,target,amount:lineTotal(line.unitPrice,line.quantity)}})
      order.status='delivered';loc.reserved=reserved;loc.cash=cash
      for(const {line,target,amount} of targets){target.lots.push({quantity:line.quantity,price:line.unitPrice});record(state,{kind:'Поставка',product:line.productId,productId:line.productId,amount,quantity:line.quantity,cashDelta:-amount,stockDelta:line.quantity,detail:order.id})}
    }else{const price=exactUnitPrice(order.amount,order.quantity);order.status='delivered';loc.reserved=reserved;loc.cash=cash;loc.lots.push({quantity:order.quantity,price});record(state,{kind:'Поставка',product:'Чай',amount:order.amount,quantity:order.quantity,cashDelta:-order.amount,stockDelta:order.quantity,detail:order.id})}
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
  const amount=lineTotal(item&&definition?priceWithMarkup(definition.basePrice,item.currentMarkup):config.salePrice,quantity); const cash=moneyAdd(loc.cash,amount)
  let left=quantity, costUnits=0n
  for(const lot of lots){
    const take=Math.min(left,lot.quantity),unitCost=moneyUnits(lot.price)
    if(unitCost<0n||!Number.isSafeInteger(take)||take<0)throw new Error('Проверьте цену и целое количество партии')
    left-=take
    costUnits+=unitCost*BigInt(take)
    if(!left)break
  }
  const cost=moneyFromUnits(costUnits)
  left=quantity;for(const lot of lots){const take=Math.min(left,lot.quantity);lot.quantity-=take;left-=take;if(!left)break}
  loc.cash=cash; if(!item)addDemand(state,quantity,0); else {const day=item.demand.find(d=>d.day===state.day);if(day)day.sold+=quantity;else item.demand.push({day:state.day,sold:quantity,unfulfilled:0})}; record(state,{kind:'Продажа',product:definition?.name??'Чай',...(productId===undefined?{}:{productId}),amount,quantity,cashDelta:amount,stockDelta:-quantity,detail:`Себестоимость ${formatMoney(cost)}`})
}

function exactUnitPrice(amount:number,quantity:number):number {
 if(!positiveInteger(quantity))throw new Error('Некорректное количество поставки')
 const units=moneyUnits(amount),divisor=BigInt(quantity)
 if(units%divisor!==0n)throw new Error('Цена поставки непредставима без потери точности')
 return moneyFromUnits(units/divisor)
}
