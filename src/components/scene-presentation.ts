import type { GameState, VisitResult } from '../game-core/game-state'

/** Transient presentation data. Never persisted or reconstructed during loading. */
export interface CommittedSale { id: string; locationId: string }
export interface CommittedVisit { id:string; locationId:string; result:VisitResult }

/** Completed results are presentation events only when crossing a committed snapshot. */
export function visitsAfterCommit(previous:GameState, next:GameState):CommittedVisit[] {
  const locationId=next.selectedLocationId
  if(!locationId || previous.selectedLocationId!==locationId)return []
  const completed=new Set(previous.visitors?.filter(visit=>visit.status==='completed').map(visit=>visit.id))
  return (next.visitors??[])
    .filter(visit=>visit.locationId===locationId && visit.status==='completed' && visit.result && !completed.has(visit.id))
    .map(visit=>({id:visit.id,locationId:visit.locationId,result:visit.result!}))
}

/** One sign for a committed action, even when simulation creates many sales. */
export function saleAfterCommit(previous: GameState, next: GameState): CommittedSale | null {
  const locationId = next.selectedLocationId
  if (!locationId || previous.selectedLocationId !== locationId) return null
  // Game actions append their ledger records to an immutable previous snapshot.
  const sale = next.entries.slice(previous.entries.length).findLast(entry =>
    entry.kind === 'Продажа' && entry.quantity > 0 && entry.locationId === locationId && !entry.visitId,
  )
  return sale ? { id: sale.id, locationId } : null
}
