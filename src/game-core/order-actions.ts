import { earliestDeliveryDay } from './delivery-date'
import type { GameState } from './game-state'
import { available } from './game-state'
import type { GameConfig } from './game-config'
import { positiveInteger } from './ledger'
export function placeOrder(state: GameState, quantity: number, arrivalDay: number, config: GameConfig): void {
  const loc=state.location; if (!loc) throw new Error('Сначала откройте ларёк')
  if (!positiveInteger(quantity)) throw new Error('Введите положительное целое количество')
  const earliest=earliestDeliveryDay(state.day,state.hour,config)
  if (!Number.isSafeInteger(arrivalDay)||arrivalDay<earliest) throw new Error(`Ближайшая поставка: день ${earliest}`)
  const amount=quantity*config.purchasePrice; if (!Number.isSafeInteger(amount)) throw new Error('Сумма заказа слишком велика')
  if (amount>available(state)) throw new Error(`Недостаточно средств: ${amount-available(state)}`)
  loc.reserved+=amount; loc.orders.push({id:`order-${state.revision+1}`,quantity,amount,arrivalDay,status:'planned',source:'manual',createdDay:state.day,createdHour:state.hour})
}
