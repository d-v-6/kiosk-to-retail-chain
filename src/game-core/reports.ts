import type { Entry } from './game-state'
import { periodSummary } from './period-summary'

/** Use stable product identifiers so identically named goods remain separate. */
export function productPeriodSummary(entries:Entry[], locationId:string, productId:string, from?:number, to?:number) {
  return periodSummary(entries.filter(entry=>entry.productId===productId),locationId,from,to)
}
