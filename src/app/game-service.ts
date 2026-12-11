import { applyActionCooperatively, type Action } from '../game-core/actions'
import { demoConfig, moneyConfig, type GameConfig } from '../game-core/game-config'
import { newGame, normalizeGame, migrateMoneyState, validateGameState, type GameState } from '../game-core/game-state'
import type { GameRepository } from '../persistence/game-repository'
export class GameService {
  state: GameState | null = null
  private pending: Promise<void> = Promise.resolve()
  private clockTimer: ReturnType<typeof setInterval> | null = null
  private clockGeneration = 0
  private clockLast = 0
  private clockElapsed = 0
  private clockQueued = false
  constructor(private readonly repository: GameRepository, private config: GameConfig = demoConfig) {}
  private validate(state:GameState, config=this.config):void {
    const retail=config.retail
    validateGameState(state,retail?.products,retail?.markup)
  }
  async initialize(): Promise<GameState> {
    const loaded = await this.repository.load()
    const oldScale=this.config.moneyVersion===3?1:this.config.retail?.minorUnitsPerKrd??1
    const config=moneyConfig(this.config)
    let state:GameState
    if(!loaded){
      const retail=config.retail
      state=newGame(config.ownerStart,retail?{initialMinute:retail.time.initialMinute,randomSeed:retail.randomSeed}:undefined)
      this.validate(state,config)
      await this.repository.save(state,null)
      state=normalizeGame(state)
    }else if(loaded.version<4){
      state=migrateMoneyState(loaded,oldScale)
      this.validate(state,config)
      await this.repository.save(state,loaded.revision)
    }else{
      state=normalizeGame(structuredClone(loaded))
      this.validate(state,config)
    }
    this.config=config
    this.state=state
    return state
  }
  private enqueue<T>(work:()=>Promise<T>):Promise<T> {
    const operation=this.pending.then(work)
    this.pending=operation.then(()=>undefined,()=>undefined)
    return operation
  }
  private async commit(action:Action,signal?:AbortSignal,onCommitStart?:()=>void):Promise<GameState> {
      if (!this.state) throw new Error('Игра ещё загружается')
      const previous = this.state
      const next = await applyActionCooperatively(previous, action, this.config, signal)
      if(signal?.aborted)throw new DOMException('Моделирование отменено','AbortError')
      this.validate(next)
      onCommitStart?.()
      // A synchronous hook may itself cancel; after this check there is no await before save.
      if(signal?.aborted)throw new DOMException('Моделирование отменено','AbortError')
      await this.repository.save(next, previous.revision)
      this.state = next
      return next
  }
  dispatch(action: Action, signal?:AbortSignal, onCommitStart?:()=>void): Promise<GameState> {
    return this.enqueue(()=>this.commit(action,signal,onCommitStart))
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
