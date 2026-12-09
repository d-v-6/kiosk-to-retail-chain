import type { GameConfig } from './game-config'
export function futureDay(day:number,increment:number):number {
  if(!Number.isSafeInteger(day)||day<0||!Number.isSafeInteger(increment)||increment<0||!Number.isSafeInteger(day+increment))throw new Error('Игровая дата выходит за безопасный диапазон')
  return day+increment
}
export function earliestDeliveryDay(day:number,hour:number,config:GameConfig):number {
  const minimum=config.minimumDeliveryDays
  if(!Number.isSafeInteger(minimum)||minimum<1)throw new Error('Минимальный срок поставки должен быть положительным целым числом')
  return futureDay(futureDay(day,minimum),hour<=config.cutoffHour?0:1)
}
