import type { GameState } from '../game-core/game-state'

/** Transient presentation data. Never persisted or reconstructed during loading. */
export interface CommittedSale { id: string; locationId: string }

/** One sign for a committed action, even when simulation creates many sales. */
export function saleAfterCommit(previous: GameState, next: GameState): CommittedSale | null {
  const locationId = next.selectedLocationId
  if (!locationId || previous.selectedLocationId !== locationId) return null
  // Game actions append their ledger records to an immutable previous snapshot.
  const sale = next.entries.slice(previous.entries.length).findLast(entry =>
    entry.kind === 'Продажа' && entry.quantity > 0 && entry.locationId === locationId,
  )
  return sale ? { id: sale.id, locationId } : null
}
