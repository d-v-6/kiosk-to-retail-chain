import type { GameState } from '../game-core/game-state'
export interface GameRepository { load(): Promise<GameState | null>; save(state: GameState, expectedRevision: number | null): Promise<void> }
