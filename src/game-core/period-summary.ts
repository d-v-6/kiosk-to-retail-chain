import type { Entry } from './game-state'
export function periodSummary(entries:Entry[], locationId:string | null | undefined, from?:number, to?:number) {
 const rows=entries.filter(e=>!!locationId && e.locationId===locationId && (from===undefined||e.day>=from) && (to===undefined||e.day<=to))
 const result={revenue:0,cost:0,accrued:0,profit:0,cashIn:0,cashOut:0,salesIn:0,supplierOut:0,expenseOut:0,ownerIn:0,ownerOut:0,openingOwner:0,upgradeOut:0,cashChange:0}
 for(const e of rows){ if(e.cashDelta>0)result.cashIn+=e.cashDelta; if(e.cashDelta<0)result.cashOut-=e.cashDelta; result.cashChange+=e.cashDelta
  switch(e.kind){case 'Продажа':result.revenue+=e.amount;result.salesIn+=e.cashDelta;result.cost+=Number(e.detail.replace('Себестоимость ',''))||0;break;case 'Поставка':result.supplierOut-=e.cashDelta;break;case 'Начисление':result.accrued+=e.amount;break;case 'Оплата расхода':result.expenseOut-=e.cashDelta;break;case 'Пополнение':result.ownerIn+=e.cashDelta;break;case 'Вывод':result.ownerOut-=e.cashDelta;break;case 'Открытие':result.openingOwner+=e.amount;break;case 'Улучшение':result.upgradeOut-=e.cashDelta;break}
 }
 result.profit=result.revenue-result.cost-result.accrued;return result
}
