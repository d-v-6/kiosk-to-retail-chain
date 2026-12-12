import { validateGameState, type GameState, type Entry } from '../game-core/game-state'
import type { GameRepository } from './game-repository'
export class IndexedDbRepository implements GameRepository {
  constructor(private readonly name = 'retail-game') {}
  private open(): Promise<IDBDatabase> { return new Promise((resolve, reject) => { const r = indexedDB.open(this.name, 1); r.onupgradeneeded = () => { r.result.createObjectStore('state'); r.result.createObjectStore('entries', { keyPath: 'id' }) }; r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) }) }
  async load(): Promise<GameState | null> { const db = await this.open(); try { return await new Promise((resolve, reject) => { const tx = db.transaction(['state', 'entries'], 'readonly'); const a = tx.objectStore('state').get('current'); const b = tx.objectStore('entries').getAll(); tx.oncomplete = () => resolve(a.result ? { ...a.result, entries: b.result as Entry[] } : null); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error) }) } finally { db.close() } }
  async save(state: GameState, expectedRevision: number | null): Promise<void> { const db = await this.open(); try { await new Promise<void>((resolve, reject) => { const tx = db.transaction(['state', 'entries'], 'readwrite'); const store = tx.objectStore('state'); const read = store.get('current'); let conflict = false; read.onsuccess = () => { if ((read.result?.revision ?? null) !== expectedRevision) { conflict = true; tx.abort(); return }; try { const { entries, ...snapshot } = state; store.put(snapshot, 'current'); const journal = tx.objectStore('entries'); const migrating = read.result && read.result.version !== state.version; for (const entry of entries) if (migrating || expectedRevision === null || Number.parseInt(entry.id.split('-')[0] ?? '0', 10) > expectedRevision) journal.put(entry) } catch { tx.abort() } }; tx.oncomplete = () => resolve(); tx.onabort = () => reject(new Error(conflict ? 'Игра изменена в другой вкладке. Обновите страницу.' : 'Не удалось сохранить игру')); tx.onerror = () => {} }) } finally { db.close() } }
  async reset(initialState: GameState, expectedRevision: number): Promise<void> {
    // Capture once before awaiting the database; a caller cannot change the validated reset later.
    const fresh = structuredClone(initialState)
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || !Number.isSafeInteger(expectedRevision + 1) || fresh.revision !== expectedRevision + 1) {
      throw new Error('Некорректная ревизия сброса игры')
    }
    validateGameState(fresh)
    if (fresh.entries.length !== 0 || fresh.day !== 0 || fresh.location !== null || (fresh.locations?.length ?? 0) !== 0 || fresh.selectedLocationId != null || (fresh.visitors?.length ?? 0) !== 0 || fresh.lastManualSale != null || (fresh.eventCursor ?? 0) !== 0) {
      throw new Error('Для сброса требуется начальное состояние без прогресса и истории')
    }
    const db = await this.open()
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(['state', 'entries'], 'readwrite')
        const store = tx.objectStore('state')
        const read = store.get('current')
        let conflict = false
        read.onsuccess = () => {
          if ((read.result?.revision ?? null) !== expectedRevision) {
            conflict = true
            tx.abort()
            return
          }
          try {
            const { entries: _, ...snapshot } = fresh
            // Both writes belong to one transaction; a clone/write failure rolls back the clear.
            tx.objectStore('entries').clear()
            store.put(snapshot, 'current')
          } catch {
            tx.abort()
          }
        }
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(new Error(conflict ? 'Игра изменена в другой вкладке. Обновите страницу.' : 'Не удалось сбросить игру'))
        tx.onerror = () => {}
      })
    } finally { db.close() }
  }
}
