import type { GameState } from '../game-core/game-state'
export interface GameRepository {
  load(): Promise<GameState | null>
  save(state: GameState, expectedRevision: number | null): Promise<void>
  /** Optional for existing adapters; callers must reject reset when unsupported. */
  reset?(initialState: GameState, expectedRevision: number): Promise<void>
}
