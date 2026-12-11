import type { Entry } from './game-state'
import { moneyFromUnits, moneyUnits, savedCost } from './ledger'
export function periodSummary(entries:Entry[], locationId:string | null | undefined, from?:number, to?:number) {
 const rows=entries.filter(e=>!!locationId && e.locationId===locationId && (from===undefined||e.day>=from) && (to===undefined||e.day<=to))
 const result={revenue:0n,cost:0n,accrued:0n,profit:0n,cashIn:0n,cashOut:0n,salesIn:0n,supplierOut:0n,expenseOut:0n,ownerIn:0n,ownerOut:0n,openingOwner:0n,upgradeOut:0n,cashChange:0n}
 for(const e of rows){const amount=moneyUnits(e.amount),delta=moneyUnits(e.cashDelta);if(delta>0n)result.cashIn+=delta;if(delta<0n)result.cashOut-=delta;result.cashChange+=delta
  switch(e.kind){case 'Продажа':result.revenue+=amount;result.salesIn+=delta;result.cost+=moneyUnits(savedCost(e.detail)??0);break;case 'Поставка':result.supplierOut-=delta;break;case 'Начисление':result.accrued+=amount;break;case 'Оплата расхода':result.expenseOut-=delta;break;case 'Пополнение':result.ownerIn+=delta;break;case 'Вывод':result.ownerOut-=delta;break;case 'Открытие':result.openingOwner+=amount;break;case 'Улучшение':result.upgradeOut-=delta;break}
 }
 result.profit=result.revenue-result.cost-result.accrued
 return Object.fromEntries(Object.entries(result).map(([key,value])=>[key,moneyFromUnits(value)])) as Record<keyof typeof result,number>
}
