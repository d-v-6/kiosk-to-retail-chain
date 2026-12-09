import { applyActionCooperatively, type Action } from '../game-core/actions'
import { demoConfig, type GameConfig } from '../game-core/game-config'
import { newGame, normalizeGame, type GameState } from '../game-core/game-state'
import type { GameRepository } from '../persistence/game-repository'
export class GameService {
  state: GameState | null = null
  constructor(private readonly repository: GameRepository, private readonly config: GameConfig = demoConfig) {}
  async initialize(): Promise<GameState> { let state = await this.repository.load(); if (!state) { state = newGame(this.config.ownerStart); await this.repository.save(state, null) } state = normalizeGame(state); this.state = state; return state }
  async dispatch(action: Action, signal?:AbortSignal): Promise<GameState> { if (!this.state) throw new Error('Игра ещё загружается'); const previous=this.state; const next = await applyActionCooperatively(previous, action, this.config, signal); await this.repository.save(next, previous.revision); this.state = next; return next }
}
