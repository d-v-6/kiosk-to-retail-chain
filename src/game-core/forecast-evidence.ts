import type { GameState, Order } from './game-state'

export interface ForecastDayEvidence { day:number; sold:number; unfulfilled:number; total:number }
export interface DemandForecastEvidence {
  source:'initial'|'average'
  initial:number
  value:number
  days:ForecastDayEvidence[]
  resetDay:number|null
  eligibleFromDay:number
  windowStartDay:number
  windowEndDay:number
}
export interface AutoOrderForecastEvidence {
  ruleId?:string
  quantityMode?:'fixed'
  version:1
  day:number
  hour:number
  arrivalDay:number
  daily:DemandForecastEvidence
  demandUntilArrival:number
  inbound:number
  stock:number
  projected:number
  minimum:number
  quantity:number
  unitPrice:number
}

// Capture the inputs at decision time; saved orders never consult today's history.
export function forecastEvidence(state:GameState,day:number,initial:number,productId?:string):DemandForecastEvidence {
  const loc=state.location
  const history=productId===undefined ? loc?.demand : loc?.products?.find(product=>product.productId===productId)?.demand
  const resetDay=loc?.demandResetDay??null
  const eligibleFromDay=Math.max(loc?.demandStartDay??0,resetDay===null?0:resetDay+1)
  const windowStartDay=Math.max(eligibleFromDay,day-3)
  const days:ForecastDayEvidence[]=[]
  for(let d=windowStartDay;d<day;d++){
    const row=history?.find(item=>item.day===d)
    const sold=row?.sold??0,unfulfilled=row?.unfulfilled??0
    days.push({day:d,sold,unfulfilled,total:sold+unfulfilled})
  }
  const source=day-eligibleFromDay>=3?'average':'initial'
  return {source,initial,value:source==='average'?days.reduce((sum,row)=>sum+row.total,0)/3:initial,days,resetDay,eligibleFromDay,windowStartDay,windowEndDay:day-1}
}

export function formatAutoOrderExplanation(value:AutoOrderForecastEvidence):string {
  const clock=`${String(Math.floor(value.hour)).padStart(2,'0')}:${String(Math.round((value.hour%1)*60)).padStart(2,'0')}`
  const source=value.daily.source==='initial'?'стартовый прогноз':'среднее трёх завершённых дней'
  const inputs=value.daily.days.map(row=>`день ${row.day}: продано ${row.sold}, не хватило ${row.unfulfilled}, спрос ${row.total}`).join('; ')||'завершённых дней ещё нет'
  const reset=value.daily.resetDay===null?'сброса не было':`сброс в день ${value.daily.resetDay}; новое окно с дня ${value.daily.eligibleFromDay}`
  const policy=value.quantityMode==='fixed'?` · Количество по правилу: ${value.quantity} шт. (фиксированное)`:''
  return `День ${value.day}, ${clock} · спрос ${value.daily.value.toFixed(2)}/день, до поставки ${value.demandUntilArrival}, в пути ${value.inbound}, остаток ${value.stock}, прогноз ${value.projected}, минимум ${value.minimum} · Источник: ${source}; старт ${value.daily.initial}; ${inputs}; ${reset}${policy}`
}

export function orderExplanation(order:Order):string {
  if(order.source==='manual')return 'Для ручного заказа прогноз автопополнения неприменим'
  return order.explanation??(order.forecast?formatAutoOrderExplanation(order.forecast):'Расчёт недоступен для старого заказа')
}
