import { sumMoney } from '../game-core/ledger'
import {normalizeSearchTerm,matchesSearchTerm} from './search-term'
import type { Entry } from '../game-core/game-state'
export interface JournalFilter { locationId?: string; search?: string; kind?: string; day?: number; page?: number; pageSize?: number }
export type JournalTotal = 'cash'|'stock'|'amount'
export interface JournalResult {
 rows:Entry[];count:number
 // null means that an aggregate cannot be represented exactly. Individual
 // rows remain valid and available; never replace an unavailable total by 0.
 totals:Record<JournalTotal,number|null>
 totalsErrors?:Partial<Record<JournalTotal,string>>
}
export function queryJournal(entries: Entry[], filter: JournalFilter, products: readonly {id:string;name:string}[] = []):JournalResult {
 const term=normalizeSearchTerm(filter.search); const page=Math.max(1,filter.page??1); const pageSize=Math.max(1,filter.pageSize??10)
 const names=new Map(products.map(product=>[product.id,product.name]))
 const matching=entries.filter(e=>(!filter.locationId||e.locationId===filter.locationId)&&(!filter.kind||e.kind===filter.kind)&&(filter.day===undefined||e.day===filter.day)&&matchesSearchTerm(term,[e.kind,e.detail,'ларёк',names.get(e.productId??'')??'',names.get(e.product??'')??'',...(e.product?[e.product]:((e.kind==='Продажа'||e.kind==='Поставка')?['Чай']:[]))]))
 const totalsErrors:Partial<Record<JournalTotal,string>>={}
 function exactTotal(name:JournalTotal,calculate:()=>number):number|null {
  try{return calculate()}catch(error){totalsErrors[name]=error instanceof Error?error.message:'Не удалось точно рассчитать итог';return null}
 }
 const totals={
  cash:exactTotal('cash',()=>sumMoney(matching.map(e=>e.cashDelta))),
  stock:exactTotal('stock',()=>{
   let total=0n
   for(const entry of matching){if(!Number.isSafeInteger(entry.stockDelta))throw new Error('Некорректное изменение количества');total+=BigInt(entry.stockDelta)}
   if(total>BigInt(Number.MAX_SAFE_INTEGER)||total<BigInt(Number.MIN_SAFE_INTEGER))throw new Error('Итог количества слишком велик для точного отображения')
   return Number(total)
  }),
  amount:exactTotal('amount',()=>sumMoney(matching.map(e=>e.amount))),
 }
 return { rows:matching.slice().reverse().slice((page-1)*pageSize,page*pageSize), count:matching.length, totals,...(Object.keys(totalsErrors).length?{totalsErrors}:{}) }
}
