import { applyActionCooperatively, type Action } from '../game-core/actions'
import { demoConfig, type GameConfig } from '../game-core/game-config'
import { newGame, normalizeGame, validateGameState, type GameState } from '../game-core/game-state'
import type { GameRepository } from '../persistence/game-repository'
export class GameService {
  state: GameState | null = null
  private pending: Promise<void> = Promise.resolve()
  private clockTimer: ReturnType<typeof setInterval> | null = null
  private clockGeneration = 0
  private clockLast = 0
  private clockElapsed = 0
  private clockQueued = false
  constructor(private readonly repository: GameRepository, private readonly config: GameConfig = demoConfig) {}
  private validate(state:GameState):void {
    const retail=this.config.retail
    validateGameState(state,retail?.products,retail?.markup)
  }
  async initialize(): Promise<GameState> {
    let state = await this.repository.load()
    if (!state) {
      const retail=this.config.retail
      state = newGame(this.config.ownerStart, retail ? {initialMinute:retail.time.initialMinute,randomSeed:retail.randomSeed} : undefined)
      this.validate(state)
      await this.repository.save(state, null)
    }
    // Keep even repositories that return a shared object untouched on validation failure.
    state = normalizeGame(structuredClone(state))
    this.validate(state)
    this.state = state
    return state
  }
  private enqueue<T>(work:()=>Promise<T>):Promise<T> {
    const operation=this.pending.then(work)
    this.pending=operation.then(()=>undefined,()=>undefined)
    return operation
  }
  private async commit(action:Action,signal?:AbortSignal):Promise<GameState> {
      if (!this.state) throw new Error('Игра ещё загружается')
      const previous = this.state
      const next = await applyActionCooperatively(previous, action, this.config, signal)
      this.validate(next)
      await this.repository.save(next, previous.revision)
      this.state = next
      return next
  }
  dispatch(action: Action, signal?:AbortSignal): Promise<GameState> {
    return this.enqueue(()=>this.commit(action,signal))
  }

  /** Begin a live session. Call stopClock on unmount; closed time is never replayed. */
  startClock(onUpdate:(next:GameState,previous:GameState)=>void,onError:(error:unknown)=>void):void {
    if(!this.state)throw new Error('Игра ещё загружается')
    if(!this.config.retail)throw new Error('Симуляция времени не настроена')
    this.stopClock()
    const generation=++this.clockGeneration
    this.clockLast=Date.now()
    this.clockElapsed=0
    this.clockTimer=setInterval(()=>{
      const now=Date.now()
      this.clockElapsed+=Math.max(0,now-this.clockLast)
      this.clockLast=now
      if(this.clockQueued)return
      this.clockQueued=true
      void this.enqueue(async()=>{
        if(generation!==this.clockGeneration||!this.state)return
        const time=this.config.retail!.time
        if(!Number.isFinite(time.dayRealSecondsPerHour)||time.dayRealSecondsPerHour<=0||!Number.isFinite(time.nightRealSecondsPerHour)||time.nightRealSecondsPerHour<=0)throw new Error('Некорректная скорость времени')
        let minute=Math.round(this.state.hour*60),remaining=this.clockElapsed,minutes=0
        while(true){
          const seconds=minute>=time.startMinute&&minute<time.endMinute?time.dayRealSecondsPerHour:time.nightRealSecondsPerHour
          const cost=seconds*1000/60
          if(remaining<cost)break
          remaining-=cost;minutes++;minute=(minute+1)%1440
          if(!Number.isSafeInteger(minutes))throw new Error('Игровое время выходит за безопасный диапазон')
        }
        if(!minutes)return
        const consumed=this.clockElapsed-remaining,previous=this.state
        const next=await this.commit({type:'advance-time',minutes})
        if(generation!==this.clockGeneration)return
        this.clockElapsed=Math.max(0,this.clockElapsed-consumed)
        onUpdate(next,previous)
      }).catch(error=>{
        if(generation===this.clockGeneration){this.stopClock();onError(error)}
      }).finally(()=>{if(generation===this.clockGeneration)this.clockQueued=false})
    },1000)
  }
  stopClock():void {
    this.clockGeneration++
    if(this.clockTimer!==null)clearInterval(this.clockTimer)
    this.clockTimer=null
    this.clockQueued=false
    this.clockElapsed=0
  }
}
