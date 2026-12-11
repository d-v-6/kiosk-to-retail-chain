import type { Entry, GameState } from './game-state'
export function record(state: GameState, entry: Omit<Entry, 'id' | 'day' | 'hour'>): void { state.entries.push({ ...entry, locationId: state.location?.id, id: `${String(state.revision + 1).padStart(12, '0')}-${String(state.entries.length).padStart(8, '0')}`, day: state.day, hour:state.hour }) }
export const positiveInteger = (value: number) => Number.isSafeInteger(value) && value > 0

/** Persisted numbers are credits. Bigint coefficients never leave the arithmetic boundary. */
export const DEFAULT_MINOR_UNITS_PER_KRD = 1
export const MONEY_SCALE = 1_000_000n
const MAX_UNITS = BigInt(Number.MAX_SAFE_INTEGER) * MONEY_SCALE

function decimalUnits(raw: string): bigint {
  const match = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(raw.trim())
  if (!match) throw new Error('Введите денежную сумму с десятичной точкой')
  const exponent = Number(match[5] ?? 0)
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 400) throw new Error('Денежная сумма выходит за допустимую точность')
  const fraction = match[3] ?? match[4] ?? ''
  let digits = `${match[2] ?? '0'}${fraction}`.replace(/^0+/, '') || '0'
  if (digits === '0') return 0n
  let shift = 6 + exponent - fraction.length
  while (shift < 0 && digits.endsWith('0')) { digits = digits.slice(0, -1); shift++ }
  if (shift < 0) throw new Error('Денежная сумма допускает не более шести знаков после точки')
  if (digits.length + shift > 22) throw new Error('Денежная сумма слишком велика')
  const units = BigInt(digits) * 10n ** BigInt(shift) * (match[1] === '-' ? -1n : 1n)
  if (units > MAX_UNITS || units < -MAX_UNITS) throw new Error('Денежная сумма слишком велика')
  return units
}

function unitsText(units: bigint): string {
  const sign = units < 0n ? '-' : '', absolute = units < 0n ? -units : units
  const fraction = String(absolute % MONEY_SCALE).padStart(6, '0').replace(/0+$/, '')
  return `${sign}${absolute / MONEY_SCALE}${fraction ? `.${fraction}` : ''}`
}

export function moneyFromUnits(units: bigint): number {
  if (units > MAX_UNITS || units < -MAX_UNITS) throw new Error('Денежная сумма слишком велика')
  const result = Number(unitsText(units))
  if (!Number.isFinite(result) || decimalUnits(String(result)) !== units) throw new Error('Денежная сумма непредставима без потери точности')
  return result === 0 ? 0 : result
}

/** Validate the original text before Number can discard its fractional digits. */
export function parseMoneyInput(raw: string): number { return moneyFromUnits(decimalUnits(raw)) }
/** Preserve the old whole-string Number(detail.replace(prefix, '')) interpretation. */
export function savedCost(detail: string): number | undefined {
  const candidate = detail.replace('Себестоимость ', '').trim()
  if (/^[+-]?Infinity$/.test(candidate)) throw new Error('Некорректная себестоимость')
  let cost: number
  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(candidate)) cost = parseMoneyInput(candidate)
  else if (/^0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(candidate)) cost = moneyFromUnits(BigInt(candidate) * MONEY_SCALE)
  else return undefined
  if (cost < 0) throw new Error('Некорректная себестоимость')
  return cost
}
export function moneyUnits(value: number): bigint {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Некорректная денежная сумма')
  return decimalUnits(String(value))
}
export function isMoney(value: number, signed = false): boolean {
  try { const units = moneyUnits(value); return signed || units >= 0n } catch { return false }
}
export function moneyAdd(left: number, right: number): number { return moneyFromUnits(moneyUnits(left) + moneyUnits(right)) }
export function moneySubtract(left: number, right: number): number { return moneyFromUnits(moneyUnits(left) - moneyUnits(right)) }
export function moneyCompare(left: number, right: number): number {
  const a = moneyUnits(left), b = moneyUnits(right)
  return a < b ? -1 : a > b ? 1 : 0
}
export function sumMoney(values: Iterable<number>): number {
  let units = 0n
  for (const value of values) units += moneyUnits(value)
  return moneyFromUnits(units)
}
export function formatMoney(value: number): string { return unitsText(moneyUnits(value)) }

/** Legacy scale conversion must be exact; never round saved purchasing power. */
export function scaleMoney(value: number, oldScale: number): number {
  if (!positiveInteger(oldScale)) throw new Error('Некорректный прежний масштаб денег')
  const units = moneyUnits(value), scale = BigInt(oldScale)
  if (units % scale !== 0n) throw new Error('Старую сумму нельзя перенести без потери точности')
  return moneyFromUnits(units / scale)
}

/** Only an indivisible new unit price rounds, half a micro-credit upwards. */
export function priceWithMarkup(basePrice: number, markupPercent: number): number {
  if (!isMoney(basePrice) || !Number.isSafeInteger(markupPercent) || markupPercent < 0) throw new Error('Проверьте базовую цену и целую наценку')
  const numerator = moneyUnits(basePrice) * (100n + BigInt(markupPercent))
  return moneyFromUnits((numerator + 50n) / 100n)
}

export function lineTotal(unitPrice: number, quantity: number): number {
  if (!isMoney(unitPrice) || !Number.isSafeInteger(quantity) || quantity < 0) throw new Error('Проверьте цену и целое количество')
  return moneyFromUnits(moneyUnits(unitPrice) * BigInt(quantity))
}
