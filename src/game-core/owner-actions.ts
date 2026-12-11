import type { GameState } from './game-state'
import { available } from './game-state'
import type { GameConfig } from './game-config'
import { isMoney, moneyAdd, moneySubtract, record } from './ledger'
export function openKiosk(state: GameState, config: GameConfig): void {
  if (state.location) throw new Error('В этом этапе доступен один ларёк')
  if (state.owner < config.openingCost) throw new Error('Недостаточно денег на личном счёте')
  state.owner = moneySubtract(state.owner,config.openingCost); state.location = { cash: 0, reserved: 0, lots: [], orders: [] }
  record(state, { kind:'Открытие', amount:config.openingCost, quantity:0, cashDelta:0, stockDelta:0, detail:'Вложение владельца' })
}
export function transferMoney(state: GameState, amount: number, direction: 'in' | 'out'): void {
  const loc=state.location; if (!loc) throw new Error('Сначала откройте ларёк')
  if (!isMoney(amount)||amount<=0) throw new Error('Введите положительную денежную сумму')
  if (amount > (direction === 'in' ? state.owner : available(state))) throw new Error('Недостаточно доступных средств')
  const delta=direction === 'in' ? amount : -amount; const owner=moneySubtract(state.owner,delta),cash=moneyAdd(loc.cash,delta);state.owner=owner;loc.cash=cash
  record(state, { kind:direction === 'in' ? 'Пополнение' : 'Вывод', amount, quantity:0, cashDelta:delta, stockDelta:0, detail:'Перевод владельца' })
}
