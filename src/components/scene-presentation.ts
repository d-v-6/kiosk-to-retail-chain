import type { GameState, VisitResult } from '../game-core/game-state'

/** Transient presentation data. Never persisted or reconstructed during loading. */
export interface CommittedSale { id: string; locationId: string }
export interface CommittedVisit { id:string; locationId:string; result:VisitResult }
export type CustomerPhase='approach'|'waiting'|'leave'
export interface CustomerArrival {id:string;purchased:boolean;visit?:CommittedVisit;side:'left'|'right'}
export interface CustomerPresentation extends CustomerArrival {phase:CustomerPhase}

/** Fixed world-space extents include the shadow, so every level can be contained. */
export const sceneBuildingBounds = {
  kiosk:{ x:195, y:145, width:250, height:166 },
  store:{ x:142, y:123, width:356, height:189 },
} as const

/** One uniform world transform keeps the facade centered and scenery attached. */
export function sceneCamera(width:number, height:number, level:'kiosk'|'store') {
  const building = sceneBuildingBounds[level]
  const centerX = building.x + building.width / 2
  const centerY = building.y + building.height / 2
  // The symmetrical vertical room keeps the sun/moon visible above the roof
  // without moving the building off the exact center of the scene.
  const scale = Math.max(.001, Math.min(Math.max(1,width - 24) / (building.width + 40), Math.max(1,height - 24) / (building.height + 96)))
  const viewWidth = width / scale, viewHeight = height / scale
  const left = centerX - viewWidth / 2, top = centerY - viewHeight / 2
  return { left, right:left + viewWidth, top, bottom:top + viewHeight, scale, lightY:building.y - 28, viewBox:`${left} ${top} ${viewWidth} ${viewHeight}` }
}

export interface SceneCelestialBody { kind:'sun'|'moon'; x:number; y:number; progress:number }

/** Decorative solar/lunar time is independent of trading hours and lighting palettes.
 * Coordinates follow the visible camera, including the offscreen rise/set endpoints.
 * Pure time-derived geometry also follows pause, reload and time jumps without timers.
 */
export function sceneCelestialBody(camera:ReturnType<typeof sceneCamera>, level:'kiosk'|'store', hour:number):SceneCelestialBody {
  if(!Number.isFinite(hour)||hour<0||hour>=24)throw new Error('Некорректное время суток')
  const kind=hour>=6&&hour<18?'sun':'moon'
  const progress=kind==='sun'?(hour-6)/12:((hour+6)%24)/12
  // The lunar path extends slightly farther than the sun's radius of 18 units.
  const horizontalInset=24+8/camera.scale, verticalInset=24+2/camera.scale
  const left=camera.left-horizontalInset, right=camera.right+horizontalInset
  const building=sceneBuildingBounds[level]
  // Keep the roof as the anchor and lower both endpoints by one fifth of the
  // visible scene height; the apex stays fixed above the roof during resizing.
  const horizon=building.y+(camera.bottom-camera.top)/5
  const apex=Math.min(horizon,Math.max(camera.top+verticalInset,building.y-28))
  return {kind,progress,x:left+(right-left)*progress,y:horizon-(horizon-apex)*Math.sin(Math.PI*progress)}
}

/** Presentation timing is independent of the economic clock. */
export const customerPhaseDuration = { approach:1500, waiting:1500, leave:1500, manual:700 } as const

/** A single phase timer retains its remainder while a menu pauses the scene. */
export class PausableSceneTimer {
  private timeout:ReturnType<typeof setTimeout>|undefined
  private callback:(()=>void)|undefined
  private deadline=0
  private remaining=0
  private paused=false
  constructor(private readonly now:()=>number=()=>performance.now()) {}

  schedule(milliseconds:number, callback:()=>void):void {
    this.clear()
    this.remaining=Math.max(0,milliseconds)
    this.callback=callback
    this.arm()
  }

  setPaused(paused:boolean):void {
    if(this.paused===paused)return
    this.paused=paused
    if(paused){
      if(this.timeout!==undefined){
        clearTimeout(this.timeout)
        this.timeout=undefined
        this.remaining=Math.max(0,this.deadline-this.now())
      }
    }else this.arm()
  }

  clear():void {
    if(this.timeout!==undefined)clearTimeout(this.timeout)
    this.timeout=undefined
    this.callback=undefined
    this.remaining=0
  }

  private arm():void {
    if(this.paused||!this.callback)return
    this.deadline=this.now()+this.remaining
    this.timeout=setTimeout(()=>{
      this.timeout=undefined
      const callback=this.callback
      this.callback=undefined
      this.remaining=0
      callback?.()
    },this.remaining)
  }
}

/** Starts are spaced independently of each customer's animation lifecycle. */
export class CustomerPresentationQueue {
  private pending:CustomerArrival[]=[]
  private active:CustomerPresentation[]=[]
  private known=new Set<string>()
  private results:{visit:CommittedVisit;ready:boolean}[]=[]
  private timers=new Map<string,PausableSceneTimer>()
  private startTimer:PausableSceneTimer
  private coolingDown=false
  private paused=false
  constructor(
    private readonly publish:(customers:CustomerPresentation[])=>void,
    private readonly result:(visit:CommittedVisit)=>void,
    private readonly startInterval:()=>number=()=>500,
    private readonly reducedMotion:()=>boolean=()=>false,
    private readonly now:()=>number=()=>performance.now(),
  ){this.startTimer=new PausableSceneTimer(now)}

  enqueue(customers:readonly CustomerArrival[]):void {
    for(const customer of customers){
      if(!this.known.has(customer.id)){this.known.add(customer.id);this.pending.push(customer)}
    }
    if(!this.coolingDown&&!this.paused)this.startNext()
  }

  setPaused(paused:boolean):void {
    this.paused=paused
    this.startTimer.setPaused(paused)
    for(const timer of this.timers.values())timer.setPaused(paused)
    if(!paused&&!this.coolingDown)this.startNext()
  }

  clear():void {
    this.startTimer.clear()
    for(const timer of this.timers.values())timer.clear()
    this.timers.clear()
    this.pending=[]
    this.active=[]
    this.known.clear()
    this.results=[]
    this.coolingDown=false
    this.emit()
  }

  private startNext():void {
    if(this.paused)return
    const arrival=this.pending.shift()
    if(!arrival)return
    const customer:CustomerPresentation={...arrival,phase:arrival.visit?'approach':'waiting'}
    const timer=new PausableSceneTimer(this.now)
    timer.setPaused(this.paused)
    this.timers.set(customer.id,timer)
    this.active.push(customer)
    this.emit()
    if(customer.visit){
      this.results.push({visit:customer.visit,ready:false})
      this.schedule(customer,timer,this.reducedMotion()?0:customerPhaseDuration.approach,()=>{
        customer.phase='waiting'
        this.emit()
        this.deliverResult(customer.visit!)
        this.schedule(customer,timer,customerPhaseDuration.waiting,()=>{
          customer.phase='leave'
          this.emit()
          this.schedule(customer,timer,this.reducedMotion()?0:customerPhaseDuration.leave,()=>this.remove(customer.id))
        })
      })
    }else this.schedule(customer,timer,customerPhaseDuration.manual,()=>this.remove(customer.id))
    const configured=this.startInterval()
    const interval=Number.isFinite(configured)&&configured>=0?configured:500
    this.coolingDown=true
    this.startTimer.schedule(interval,()=>{this.coolingDown=false;this.startNext()})
  }

  private schedule(customer:CustomerPresentation,timer:PausableSceneTimer,duration:number,callback:()=>void):void {
    // An event callback may clear the scene; do not resurrect that customer's work.
    if(this.timers.get(customer.id)!==timer)return
    timer.schedule(duration,callback)
  }
  private deliverResult(visit:CommittedVisit):void {
    const pending=this.results.find(item=>item.visit.id===visit.id)
    if(pending)pending.ready=true
    // A reduced-motion preference can change while customers are approaching.
    // Faster later arrivals must not reorder the committed visit announcements.
    while(this.results[0]?.ready){
      const current=this.results.shift()!
      this.result(current.visit)
    }
  }
  private remove(id:string):void {
    this.timers.get(id)?.clear()
    this.timers.delete(id)
    this.known.delete(id)
    this.active=this.active.filter(customer=>customer.id!==id)
    this.emit()
  }
  private emit():void {this.publish(this.active.map(customer=>({...customer})))}
}

/** Completed results are presentation events only when crossing a committed snapshot. */
export function visitsAfterCommit(previous:GameState, next:GameState):CommittedVisit[] {
  const locationId=next.selectedLocationId
  if(!locationId || previous.selectedLocationId!==locationId)return []
  const completed=new Set(previous.visitors?.filter(visit=>visit.status==='completed').map(visit=>visit.id))
  return (next.visitors??[])
    .filter(visit=>visit.locationId===locationId && visit.status==='completed' && visit.result && !completed.has(visit.id))
    .map(visit=>({id:visit.id,locationId:visit.locationId,result:visit.result!}))
}

/** One sign for a committed action, even when simulation creates many sales. */
export function saleAfterCommit(previous: GameState, next: GameState): CommittedSale | null {
  const locationId = next.selectedLocationId
  if (!locationId || previous.selectedLocationId !== locationId) return null
  // Game actions append their ledger records to an immutable previous snapshot.
  const sale = next.entries.slice(previous.entries.length).findLast(entry =>
    entry.kind === 'Продажа' && entry.quantity > 0 && entry.locationId === locationId && !entry.visitId,
  )
  return sale ? { id: sale.id, locationId } : null
}
