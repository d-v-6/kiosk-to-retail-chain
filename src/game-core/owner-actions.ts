import type { GameState } from './game-state'
import { available } from './game-state'
import type { GameConfig } from './game-config'
import { positiveInteger, record } from './ledger'
export function openKiosk(state: GameState, config: GameConfig): void {
  if (state.location) throw new Error('В этом этапе доступен один ларёк')
  if (state.owner < config.openingCost) throw new Error('Недостаточно денег на личном счёте')
  state.owner -= config.openingCost; state.location = { cash: 0, reserved: 0, lots: [], orders: [] }
  record(state, { kind:'Открытие', amount:config.openingCost, quantity:0, cashDelta:0, stockDelta:0, detail:'Вложение владельца' })
}
export function transferMoney(state: GameState, amount: number, direction: 'in' | 'out'): void {
  const loc=state.location; if (!loc) throw new Error('Сначала откройте ларёк')
  if (!positiveInteger(amount)) throw new Error('Введите положительную целую сумму')
  if (amount > (direction === 'in' ? state.owner : available(state))) throw new Error('Недостаточно доступных средств')
  const delta=direction === 'in' ? amount : -amount; if(!Number.isSafeInteger(state.owner-delta)||!Number.isSafeInteger(loc.cash+delta))throw new Error('Сумма перевода слишком велика'); state.owner-=delta; loc.cash+=delta
  record(state, { kind:direction === 'in' ? 'Пополнение' : 'Вывод', amount, quantity:0, cashDelta:delta, stockDelta:0, detail:'Перевод владельца' })
}
