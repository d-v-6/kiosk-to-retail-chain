import type { Entry, GameState } from './game-state'
export function record(state: GameState, entry: Omit<Entry, 'id' | 'day'>): void { state.entries.push({ ...entry, locationId: state.location?.id, id: `${String(state.revision + 1).padStart(12, '0')}-${String(state.entries.length).padStart(8, '0')}`, day: state.day }) }
export const positiveInteger = (value: number) => Number.isSafeInteger(value) && value > 0
