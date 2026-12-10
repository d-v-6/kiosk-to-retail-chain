import type { Entry, GameState } from './game-state'
export function record(state: GameState, entry: Omit<Entry, 'id' | 'day' | 'hour'>): void { state.entries.push({ ...entry, locationId: state.location?.id, id: `${String(state.revision + 1).padStart(12, '0')}-${String(state.entries.length).padStart(8, '0')}`, day: state.day, hour:state.hour }) }
export const positiveInteger = (value: number) => Number.isSafeInteger(value) && value > 0

/** Values are stored in the smallest currency unit; existing saves use 1 unit per KRD. */
export const DEFAULT_MINOR_UNITS_PER_KRD = 1

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER)

function nonNegativeSafeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${label}: ожидается неотрицательное целое число`)
}

function safeAmount(value: bigint): number {
  if (value > MAX_SAFE) throw new Error('Денежная сумма слишком велика')
  return Number(value)
}

/** Markup is a non-negative integer percentage. Half a minor unit rounds up. */
export function priceWithMarkup(baseMinor: number, markupPercent: number): number {
  nonNegativeSafeInteger(baseMinor, 'Базовая цена')
  nonNegativeSafeInteger(markupPercent, 'Наценка')
  const numerator = BigInt(baseMinor) * (BigInt(100) + BigInt(markupPercent))
  return safeAmount((numerator + BigInt(50)) / BigInt(100))
}

/** Use the already rounded unit price for both reservation and settlement. */
export function lineTotal(unitPriceMinor: number, quantity: number): number {
  nonNegativeSafeInteger(unitPriceMinor, 'Цена')
  nonNegativeSafeInteger(quantity, 'Количество')
  return safeAmount(BigInt(unitPriceMinor) * BigInt(quantity))
}
