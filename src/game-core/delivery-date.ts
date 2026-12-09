import type { GameConfig } from './game-config'
export function earliestDeliveryDay(day: number, hour: number, config: GameConfig): number {
  const minimum = config.minimumDeliveryDays
  if (!Number.isSafeInteger(minimum) || minimum < 1) throw new Error('Минимальный срок поставки должен быть положительным целым числом')
  return day + minimum + (hour <= config.cutoffHour ? 0 : 1)
}
