import { defaultCustomerMotion, type GameConfig } from './game-config'
import type { GameState, Visit, VisitMotion, VisitResult } from './game-state'

/** A separate identity hash never advances the economic random generator. */
function visualRandom(id:string,salt:string):number {
 let hash=2166136261
 for(const character of `${id}:${salt}`)hash=Math.imul(hash^character.charCodeAt(0),16777619)>>>0
 hash^=hash>>>16;hash=Math.imul(hash,0x7feb352d);hash^=hash>>>15
 return (hash>>>0)/4294967296
}
/** Choose once, and persist the game-time durations on the visit. Rate overrides
 * then scale every phase together without resampling or changing its geometry. */
export function visitMotion(visit:Pick<Visit,'id'|'motion'>,config:GameConfig):VisitMotion {
 if(visit.motion)return visit.motion
 const values={...defaultCustomerMotion,...config.customerMotion}
 const range=values.randomMultiplier
 if(![values.baseDurationMs,values.waitingDurationMs,values.approachSpeed,values.leaveSpeed,range.min,range.max].every(value=>Number.isFinite(value)&&value>0)||range.max<range.min)throw new Error('Некорректное время движения покупателей')
 // Faster base clocks are acceleration; keep the normal-game motion scale.
 const minuteMs=Math.max(900,config.retail?.time.dayRealSecondsPerHour??900)*1000/60
 const duration=(salt:string,speed:number)=>values.baseDurationMs/speed*(range.min+(range.max-range.min)*visualRandom(visit.id,salt))/minuteMs
 const motion={approachMinutes:duration('approach',values.approachSpeed),waitingMinutes:values.waitingDurationMs/minuteMs,leaveMinutes:duration('leave',values.leaveSpeed)}
 // A preparatory batch must fit between ordinary economic minute events.
 if(motion.approachMinutes>=1)throw new Error('Подход покупателя должен занимать меньше игровой минуты')
 return motion
}
export interface VisitFrame {
 id:string; phase:'approach'|'waiting'|'leave'; progress:number; purchased:boolean
 side:'left'|'right'; lane:number; motion?:VisitMotion; result?:VisitResult
}
/** Authoritative visual phase on the same clock that commits the arrival. The
 * accepted result alone determines the package, including stock competition. */
export function visitFrame(visit:Visit,config:GameConfig,absoluteMinute:number):VisitFrame|null {
 const motion=visitMotion(visit,config),arrival=visit.day*1440+visit.minute
 const elapsed=absoluteMinute-arrival
 let phase:VisitFrame['phase'],progress:number
 if(visit.status==='scheduled'){
  if(!visit.intent||elapsed+1e-8 < -motion.approachMinutes)return null
  phase='approach';progress=Math.max(0,Math.min(.999999,1+elapsed/motion.approachMinutes))
 }else{
  if(!visit.result||elapsed<0||elapsed>=motion.waitingMinutes+motion.leaveMinutes)return null
  phase=elapsed<motion.waitingMinutes?'waiting':'leave'
  progress=phase==='waiting'?0:Math.min(1,(elapsed-motion.waitingMinutes)/motion.leaveMinutes)
 }
 return {id:visit.id,phase,progress,motion,purchased:visit.status==='completed'&&visit.result?.outcome==='purchase',side:visualRandom(visit.id,'side')<.5?'left':'right',lane:[0,-64,64][Math.floor(visualRandom(visit.id,'lane')*3)]!,...(visit.result?{result:visit.result}:{})}
}
/** Earliest approach in the next economic slot. Its whole batch is prepared in
 * the original arrival/id RNG order, even when visual durations differ. */
export function nextVisitPreparation(state:GameState,config:GameConfig):number|undefined {
 const now=state.day*1440+Math.round(state.hour*60)
 let next=Infinity
 for(const visit of state.visitors??[]){
  const arrival=visit.day*1440+visit.minute
  if(visit.immediate||visit.status!=='scheduled'||visit.intent||arrival<=now||arrival>now+1)continue
  next=Math.min(next,arrival-visitMotion(visit,config).approachMinutes)
 }
 return Number.isFinite(next)?next:undefined
}

/** Explicit visitors arrive between ordinary minute events on the same clock. */
export function nextVisitArrival(state:GameState):number|undefined {
 let next=Infinity
 for(const visit of state.visitors??[])if(visit.immediate&&visit.status==='scheduled')next=Math.min(next,visit.day*1440+visit.minute)
 return Number.isFinite(next)?next:undefined
}
