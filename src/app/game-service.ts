import { applyActionCooperatively, type Action } from '../game-core/actions'
import { demoConfig, moneyConfig, type GameConfig } from '../game-core/game-config'
import { newGame, normalizeGame, migrateMoneyState, validateGameState, type GameState } from '../game-core/game-state'
import {nextVisitArrival,nextVisitPreparation,visitFrame,visitMotion,type VisitFrame} from '../game-core/visit-motion'
import type { Visit } from '../game-core/game-state'
import type { GameRepository } from '../persistence/game-repository'
interface ClockFraction { numerator:bigint; denominator:bigint }
interface ClockSegment { milliseconds:number; dayCost:ClockFraction; nightCost:ClockFraction }
const clockFraction=(numerator:bigint,denominator=1n):ClockFraction=>{
  let a=numerator<0n?-numerator:numerator,b=denominator
  while(b){const remainder=a%b;a=b;b=remainder}
  return {numerator:numerator/(a||1n),denominator:denominator/(a||1n)}
}
const clockNumber=(value:number):ClockFraction=>{
  const [mantissa='0',power='0']=String(value).split('e'),[whole='0',decimals='']=mantissa.split('.')
  const exponent=Number(power)-decimals.length,numerator=BigInt(whole+decimals)
  return exponent>=0?clockFraction(numerator*10n**BigInt(exponent)):clockFraction(numerator,10n**BigInt(-exponent))
}
const clockAdd=(a:ClockFraction,b:ClockFraction)=>clockFraction(a.numerator*b.denominator+b.numerator*a.denominator,a.denominator*b.denominator)
const clockSubtract=(a:ClockFraction,b:ClockFraction)=>clockFraction(a.numerator*b.denominator-b.numerator*a.denominator,a.denominator*b.denominator)
const clockMultiply=(a:ClockFraction,b:ClockFraction)=>clockFraction(a.numerator*b.numerator,a.denominator*b.denominator)
const clockDivide=(a:ClockFraction,b:ClockFraction)=>clockFraction(a.numerator*b.denominator,a.denominator*b.numerator)
const clockLess=(a:ClockFraction,b:ClockFraction)=>a.numerator*b.denominator<b.numerator*a.denominator
export class GameService {
  state: GameState | null = null
  pauseState: 'running' | 'pausing' | 'paused' | 'resuming' = 'running'
  private pending: Promise<void> = Promise.resolve()
  private pauseTransition: Promise<void> | null = null
  private pauseRequested = false
  private clockCallbacks: { update:(next:GameState,previous:GameState)=>void; error:(error:unknown)=>void } | null = null
  private clockTimer: ReturnType<typeof setTimeout> | null = null
  private clockGeneration = 0
  private clockAccountingGeneration = 0
  private clockLast = 0
  private clockDeadline = 0
  private clockSegments:ClockSegment[] = []
  private clockMinuteProgress = clockFraction(0n)
  private clockCommitting = false
  private clockHoldMinute:number|undefined
  private visibleCompleted=new Map<string,number>()
  private clockSuspendedMinute:number|undefined
  private clockInFlight:{absolute:number;progress:ClockFraction}|undefined
  private sceneState:GameState|null=null
  private sceneCandidates:Visit[]=[]
  private sceneLocation:string|null|undefined
  private clockQueued = false
  private clockController:AbortController | null = null
  private timeScale:Partial<Record<'day'|'night',number>> = {}
  constructor(private readonly repository: GameRepository, private config: GameConfig = demoConfig) {}
  private validate(state:GameState, config=this.config):void {
    const retail=config.retail
    validateGameState(state,retail?.products,retail?.markup)
  }
  initialize(): Promise<GameState> {
    // Reload must observe every previously accepted commit, including debug and clock work.
    return this.enqueue(()=>this.loadState())
  }
  private async loadState():Promise<GameState> {
    const loaded = await this.repository.load()
    const oldScale=this.config.moneyVersion===3?1:this.config.retail?.minorUnitsPerKrd??1
    const config=moneyConfig(this.config)
    let state:GameState
    if(!loaded){
      const retail=config.retail
      state=newGame(config.ownerStart,retail?{initialMinute:retail.time.initialMinute,randomSeed:retail.randomSeed,startingStockEligible:!!config.startingKiosk}:undefined)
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
    this.haltClock()
    this.state=state
    this.restoreClockCheckpoint()
    this.visibleCompleted.clear();this.sceneState=null;this.sceneLocation=state.selectedLocationId
    if(this.clockCallbacks&&this.pauseState==='running')this.runClock(this.clockCallbacks)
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
      const completedBefore=new Set((previous.visitors??[]).filter(visit=>visit.status==='completed').map(visit=>visit.id))
      this.state = next
      const absolute=next.day*1440+Math.round(next.hour*60),acceptedAt=this.rawSceneMinute()
      for(const visit of next.visitors??[])if(visit.status==='completed'&&!completedBefore.has(visit.id)&&(visit.immediate?Math.floor(visit.day*1440+visit.minute)===absolute:visit.day*1440+visit.minute===absolute))this.visibleCompleted.set(visit.id,acceptedAt)
      return next
  }
  dispatch(action: Action, signal?:AbortSignal, onCommitStart?:()=>void): Promise<GameState> {
    if(this.pauseState!=='running')return Promise.reject(new Error('Игра на паузе'))
    return this.enqueue(async()=>{
      const explicit=action.type==='debug-add-customer'
      if(explicit){
        this.captureClockTime()
        action={type:'debug-add-customer',absoluteMinute:this.sceneMinute()}
        // Debug creation is one atomic engine transaction. Hold the shared
        // clock while it is unaccepted, so storage latency cannot consume the
        // new approach or move its arrival beyond closing. Existing customers
        // and post-arrival phases use this same held clock as well.
        this.clockSuspendedMinute=this.rawSceneMinute()
      }
      let next:GameState
      try{next=await this.commit(action,signal,onCommitStart)}finally{
        if(explicit){this.clockSuspendedMinute=undefined;this.clockLast=Date.now()}
      }
      // A command may move the clock across the day/night rate boundary.
      // Keep its existing serialized accounting, but refresh the next deadline.
      if(this.clockCallbacks)this.scheduleClock(this.clockCallbacks,this.clockGeneration)
      return next
    })
  }
  addCustomer():Promise<GameState> {
    return this.dispatch({type:'debug-add-customer'})
  }

  /** Stop accepting gameplay immediately, then wait for already accepted atomic work. */
  pause():Promise<void> {
    if(this.pauseState==='paused')return Promise.resolve()
    if(this.pauseState==='pausing')return this.pauseTransition!
    this.captureClockTime()
    this.pauseRequested=true
    this.pauseState='pausing'
    this.haltClock(true)
    const operation=this.enqueue(async()=>{if(this.pauseRequested)this.pauseState='paused'})
    this.pauseTransition=operation
    return operation
  }
  resume():Promise<void> {
    if(this.pauseState==='running')return Promise.resolve()
    if(this.pauseState==='resuming')return this.pauseTransition!
    this.pauseRequested=false
    this.pauseState='resuming'
    const operation=this.enqueue(async()=>{
      if(this.pauseRequested){this.pauseState='paused';return}
      const callbacks=this.clockCallbacks
      this.pauseState='running'
      if(callbacks)this.runClock(callbacks)
    })
    this.pauseTransition=operation
    return operation
  }
  reset(signal?:AbortSignal):Promise<GameState> {
    if(this.pauseState!=='paused')return Promise.reject(new Error('Для начала новой игры включите паузу'))
    return this.enqueue(async()=>{
      if(signal?.aborted)throw new DOMException('Сброс отменён','AbortError')
      if(!this.state)throw new Error('Игра ещё загружается')
      if(!this.repository.reset)throw new Error('Хранилище не поддерживает начало новой игры')
      const previous=this.state
      if(!Number.isSafeInteger(previous.revision)||previous.revision>=Number.MAX_SAFE_INTEGER)throw new Error('Ревизия выходит за безопасный диапазон')
      const retail=this.config.retail
      const next=normalizeGame(newGame(this.config.ownerStart,retail?{initialMinute:retail.time.initialMinute,randomSeed:retail.randomSeed,startingStockEligible:!!this.config.startingKiosk}:undefined))
      next.revision=previous.revision+1
      this.validate(next)
      if(signal?.aborted)throw new DOMException('Сброс отменён','AbortError')
      await this.repository.reset(next,previous.revision)
      this.state=next
      this.timeScale={}
      this.haltClock()
      return next
    })
  }

  /** Session-only speed: game seconds per real second; omitted values restore defaults. */
  setTimeScale(value?:unknown,period?:'day'|'night'):void {
    if(period!==undefined&&period!=='day'&&period!=='night')throw new Error('Проверьте период скорости времени')
    if(typeof value==='number'&&(!Number.isFinite(value)||value<=0))throw new Error('Скорость времени должна быть положительным конечным числом')
    // Capture elapsed time with the previous rates before replacing either override.
    this.captureClockTime()
    const periods=period?[period]:['day','night'] as const
    for(const key of periods){
      if(typeof value==='number')this.timeScale[key]=value
      else delete this.timeScale[key]
    }
    if(this.clockCallbacks)this.scheduleClock(this.clockCallbacks,this.clockGeneration)
  }
  private clockCosts():Pick<ClockSegment,'dayCost'|'nightCost'> {
    const time=this.config.retail!.time
    if(!Number.isFinite(time.dayRealSecondsPerHour)||time.dayRealSecondsPerHour<=0||!Number.isFinite(time.nightRealSecondsPerHour)||time.nightRealSecondsPerHour<=0)throw new Error('Некорректная скорость времени')
    return {
      dayCost:this.timeScale.day===undefined?clockMultiply(clockNumber(time.dayRealSecondsPerHour),clockFraction(1000n,60n)):clockDivide(clockFraction(60_000n),clockNumber(this.timeScale.day)),
      nightCost:this.timeScale.night===undefined?clockMultiply(clockNumber(time.nightRealSecondsPerHour),clockFraction(1000n,60n)):clockDivide(clockFraction(60_000n),clockNumber(this.timeScale.night)),
    }
  }
  private captureClockTime():void {
    if(this.clockTimer===null||this.pauseState!=='running'||this.clockSuspendedMinute!==undefined)return
    const now=Date.now(),milliseconds=Math.max(0,now-this.clockLast)
    this.clockLast=now
    if(!milliseconds)return
    const costs=this.clockCosts(),last=this.clockSegments.at(-1)
    if(last&&last.dayCost.numerator===costs.dayCost.numerator&&last.dayCost.denominator===costs.dayCost.denominator&&last.nightCost.numerator===costs.nightCost.numerator&&last.nightCost.denominator===costs.nightCost.denominator)last.milliseconds+=milliseconds
    else this.clockSegments.push({milliseconds,...costs})
  }
  /** Exact fractions avoid rounding a split minute early or late; whole days remain bounded work. */
  private consumeClock(segments:ClockSegment[],nowAbsolute:number,initialProgress=this.clockMinuteProgress):{minutes:number;progress:ClockFraction} {
    const {startMinute:start,endMinute:end}=this.config.retail!.time
    let cursor=nowAbsolute,progress=initialProgress
    const advance=(minutes:bigint):void=>{
      if(minutes<0n||minutes>BigInt(Number.MAX_SAFE_INTEGER-cursor))throw new Error('Игровое время выходит за безопасный диапазон')
      cursor+=Number(minutes)
    }
    for(const segment of segments){
      let remaining=clockNumber(segment.milliseconds)
      while(remaining.numerator>0n){
        const minute=cursor%1440,isDay=minute>=start&&minute<end,cost=isDay?segment.dayCost:segment.nightCost
        if(progress.numerator>0n){
          const needed=clockMultiply(clockSubtract(clockFraction(1n),progress),cost)
          if(clockLess(remaining,needed)){progress=clockAdd(progress,clockDivide(remaining,cost));break}
          remaining=clockSubtract(remaining,needed);progress=clockFraction(0n);advance(1n);continue
        }
        const dailyCost=clockAdd(clockMultiply(clockFraction(BigInt(end-start)),segment.dayCost),clockMultiply(clockFraction(BigInt(1440-end+start)),segment.nightCost))
        if(!clockLess(remaining,dailyCost)){
          const fraction=clockDivide(remaining,dailyCost),days=fraction.numerator/fraction.denominator
          advance(days*1440n);remaining=clockSubtract(remaining,clockMultiply(clockFraction(days),dailyCost));continue
        }
        const span=isDay?end-minute:minute<start?start-minute:1440-minute+start
        const wholeCost=clockMultiply(clockFraction(BigInt(span)),cost)
        if(!clockLess(remaining,wholeCost)){advance(BigInt(span));remaining=clockSubtract(remaining,wholeCost);continue}
        const fraction=clockDivide(remaining,cost),whole=fraction.numerator/fraction.denominator
        advance(whole);progress=clockSubtract(fraction,clockFraction(whole));break
      }
    }
    return {minutes:cursor-nowAbsolute,progress}
  }

  /** Fractional progress is checkpointed with the accepted intention, so loading
   * resumes from that save rather than hiding a visitor for most of a minute. */
  private restoreClockCheckpoint():void {
    this.clockMinuteProgress=clockNumber(this.state?.clockCheckpoint?.fraction??0)
  }
  /** Uncapped shared clock projection. Accepted arrival anchors use it even when
   * storage has held the counter boundary for several economic minutes. */
  private rawSceneMinute():number {
    if(this.clockSuspendedMinute!==undefined)return this.clockSuspendedMinute
    if(!this.state)return 0
    const absolute=this.state.day*1440+Math.round(this.state.hour*60)
    if(!this.config.retail)return absolute
    const segments=this.clockSegments.map(segment=>({...segment}))
    if(this.clockTimer!==null&&this.pauseState==='running'){
      const milliseconds=Math.max(0,Date.now()-this.clockLast)
      if(milliseconds)segments.push({milliseconds,...this.clockCosts()})
    }
    const base=this.clockInFlight??{absolute,progress:this.clockMinuteProgress}
    const projected=this.consumeClock(segments,base.absolute,base.progress)
    return base.absolute+projected.minutes+Number(projected.progress.numerator*1_000_000_000n/projected.progress.denominator)/1_000_000_000
  }
  /** Read-only arrival projection. Only an accepted core snapshot can place an
   * approaching visitor at the counter or give them a purchase package. */
  sceneMinute():number {
    if(!this.state)return 0
    const absolute=this.state.day*1440+Math.round(this.state.hour*60)
    if(this.clockCommitting)return this.clockHoldMinute??absolute+.999
    const projected=this.rawSceneMinute()
    return projected>=absolute+1?absolute+.999:projected
  }

  /** The scene consumes these phases and positions; it owns no visit timer. */
  sceneCustomers():VisitFrame[] {
    const state=this.state
    if(!state)return []
    if(this.sceneState!==state){
      if(this.sceneLocation!==state.selectedLocationId)this.visibleCompleted.clear()
      this.sceneLocation=state.selectedLocationId;this.sceneState=state
      const absolute=state.day*1440+Math.round(state.hour*60)
      this.sceneCandidates=(state.visitors??[]).filter(visit=>{
        if(visit.locationId!==state.selectedLocationId)return false
        const arrival=visit.day*1440+visit.minute
        if(visit.status==='scheduled')return visit.immediate||arrival===absolute+1
        if(!this.visibleCompleted.has(visit.id))return false
        const motion=visitMotion(visit,this.config)
        return this.visibleCompleted.get(visit.id)!+motion.waitingMinutes+motion.leaveMinutes>this.rawSceneMinute()
      })
      const retained=new Set(this.sceneCandidates.map(visit=>visit.id))
      for(const id of this.visibleCompleted.keys())if(!retained.has(id))this.visibleCompleted.delete(id)
    }
    const minute=this.sceneMinute(),rawMinute=this.rawSceneMinute(),frames:VisitFrame[]=[]
    for(const visit of this.sceneCandidates){
      const anchor=this.visibleCompleted.get(visit.id)
      const visualMinute=visit.status==='completed'&&anchor!==undefined?visit.day*1440+visit.minute+Math.max(0,rawMinute-anchor):minute
      const frame=visitFrame(visit,this.config,visualMinute)
      if(frame)frames.push(frame)
    }
    return frames
  }

  /** Begin a live session. Call stopClock on unmount; closed time is never replayed. */
  startClock(onUpdate:(next:GameState,previous:GameState)=>void,onError:(error:unknown)=>void):void {
    if(!this.state)throw new Error('Игра ещё загружается')
    if(!this.config.retail)throw new Error('Симуляция времени не настроена')
    this.haltClock()
    this.restoreClockCheckpoint()
    const callbacks={update:onUpdate,error:onError}
    this.clockCallbacks=callbacks
    if(this.pauseState==='running')this.runClock(callbacks)
  }
  private runClock(callbacks:NonNullable<GameService['clockCallbacks']>):void {
    this.haltClock(true)
    const generation=++this.clockGeneration
    this.clockLast=Date.now()
    this.scheduleClock(callbacks,generation)
  }
  /** One pending deadline/commit at a time. Very fast clocks coalesce minutes
   * into the same cooperative timeline instead of building a backlog of writes.
   */
  private scheduleClock(callbacks:NonNullable<GameService['clockCallbacks']>,generation:number):void {
    if(generation!==this.clockGeneration||this.clockCallbacks!==callbacks||this.pauseState!=='running'||this.clockQueued||!this.state)return
    try{
      this.captureClockTime()
      const absolute=this.state.day*1440+Math.round(this.state.hour*60)
      if(!Number.isSafeInteger(absolute))throw new Error('Игровое время выходит за безопасный диапазон')
      const projected=this.consumeClock(this.clockSegments,absolute)
      let delay=100
      if(!projected.minutes){
        const minute=absolute%1440,{startMinute:start,endMinute:end}=this.config.retail!.time
        const costs=this.clockCosts(),cost=minute>=start&&minute<end?costs.dayCost:costs.nightCost
        const preparation=nextVisitPreparation(this.state,this.config),arrival=nextVisitArrival(this.state!)
        const deadline=Math.min(preparation??Infinity,arrival??Infinity,absolute+1)
        const hasDeadline=deadline<absolute+1
        const boundary=clockNumber(Math.round((deadline-absolute)*1e9)/1e9)
        const remaining=clockMultiply(clockSubtract(boundary,projected.progress),cost)
        const ceiling=(remaining.numerator+remaining.denominator-1n)/remaining.denominator
        // Avoid both unbounded timeout values and a write for every sub-ms minute.
        delay=Number(ceiling>60_000n?60_000n:ceiling<(hasDeadline?1n:100n)?(hasDeadline?1n:100n):ceiling)
      }
      // Repeated commands/rate updates must not keep pushing an already due
      // bounded clock tick into the future. An early tick can safely recheck.
      const deadline=Date.now()+delay
      if(this.clockTimer!==null&&this.clockDeadline>0&&this.clockDeadline<=deadline)return
      if(this.clockTimer!==null)clearTimeout(this.clockTimer)
      this.clockDeadline=deadline
      const service=this
      this.clockTimer=setTimeout(function clockMinuteDeadline(){service.tickClock(callbacks,generation)},delay)
    }catch(error){this.stopClock();callbacks.error(error)}
  }
  private tickClock(callbacks:NonNullable<GameService['clockCallbacks']>,generation:number):void {
      if(generation!==this.clockGeneration||this.pauseState!=='running')return
      this.clockDeadline=0
      try{this.captureClockTime()}catch(error){this.stopClock();callbacks.error(error);return}
      if(this.clockQueued)return
      this.clockQueued=true
      void this.enqueue(async()=>{
        if(generation!==this.clockGeneration||!this.state)return
        const previous=this.state,segments=this.clockSegments,accountingGeneration=this.clockAccountingGeneration
        this.clockSegments=[]
        const absolute=previous.day*1440+Math.round(previous.hour*60)
        if(!Number.isSafeInteger(absolute))throw new Error('Игровое время выходит за безопасный диапазон')
        const consumed=this.consumeClock(segments,absolute)
        const fraction=Number(consumed.progress.numerator*1_000_000_000n/consumed.progress.denominator)/1_000_000_000
        const preparation=nextVisitPreparation(previous,this.config)
        const preparing=!consumed.minutes&&preparation!==undefined&&absolute+fraction+1e-8>=preparation
        const arrival=nextVisitArrival(this.state!),arriving=!consumed.minutes&&arrival!==undefined&&absolute+fraction+1e-8>=arrival
        if(!consumed.minutes&&!preparing&&!arriving){this.clockMinuteProgress=consumed.progress;return}
        const target=absolute+consumed.minutes,controller=new AbortController()
        this.clockController=controller
        const action:Action=arriving?{type:'arrive-visits',absoluteMinute:absolute+fraction}:preparing?{type:'prepare-visits',absoluteMinute:absolute+fraction}:consumed.minutes<=60?{type:'advance-time',minutes:consumed.minutes}:{type:'advance-to',day:Math.floor(target/1440),minute:target%1440}
        let next:GameState
        this.clockHoldMinute=preparing||arriving?absolute+fraction:undefined
        this.clockInFlight={absolute:target,progress:consumed.progress}
        this.clockCommitting=true
        try{next=await this.commit(action,controller.signal)}catch(error){
          // A pause may cancel before save; keep that active time for resume.
          if(accountingGeneration===this.clockAccountingGeneration)this.clockSegments.unshift(...segments)
          throw error
        }finally{this.clockCommitting=false;this.clockHoldMinute=undefined;this.clockInFlight=undefined}
        // A save already in progress may finish after pause invalidates its timer.
        if(accountingGeneration===this.clockAccountingGeneration)this.clockMinuteProgress=consumed.progress
        if(this.clockCallbacks===callbacks)callbacks.update(next,previous)
      }).catch(error=>{
        if(generation===this.clockGeneration){this.stopClock();callbacks.error(error)}
      }).finally(()=>{
        if(generation===this.clockGeneration){
          this.clockQueued=false
          this.scheduleClock(callbacks,generation)
        }
      })
  }
  stopClock():void {
    this.clockCallbacks=null
    this.haltClock()
  }
  private haltClock(preserveElapsed=false):void {
    this.clockGeneration++
    this.clockController?.abort()
    this.clockController=null
    if(this.clockTimer!==null)clearTimeout(this.clockTimer)
    this.clockTimer=null
    this.clockDeadline=0
    this.clockQueued=false
    if(!preserveElapsed){
      this.clockAccountingGeneration++
      this.clockSegments=[]
      this.clockMinuteProgress=clockFraction(0n)
    }
  }
}
