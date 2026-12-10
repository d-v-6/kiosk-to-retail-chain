import {normalizeSearchTerm,matchesSearchTerm} from './search-term'
import type { Entry } from '../game-core/game-state'
export interface JournalFilter { locationId?: string; search?: string; kind?: string; day?: number; page?: number; pageSize?: number }
export function queryJournal(entries: Entry[], filter: JournalFilter, products: readonly {id:string;name:string}[] = []) {
 const term=normalizeSearchTerm(filter.search); const page=Math.max(1,filter.page??1); const pageSize=Math.max(1,filter.pageSize??10)
 const names=new Map(products.map(product=>[product.id,product.name]))
 const matching=entries.filter(e=>(!filter.locationId||e.locationId===filter.locationId)&&(!filter.kind||e.kind===filter.kind)&&(filter.day===undefined||e.day===filter.day)&&matchesSearchTerm(term,[e.kind,e.detail,'ларёк',names.get(e.productId??'')??'',names.get(e.product??'')??'',...(e.product?[e.product]:((e.kind==='Продажа'||e.kind==='Поставка')?['Чай']:[]))]))
 const totals=matching.reduce((a,e)=>({cash:a.cash+e.cashDelta,stock:a.stock+e.stockDelta,amount:a.amount+e.amount}),{cash:0,stock:0,amount:0})
 return { rows:matching.slice().reverse().slice((page-1)*pageSize,page*pageSize), count:matching.length, totals }
}
