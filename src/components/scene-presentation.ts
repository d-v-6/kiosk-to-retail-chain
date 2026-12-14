import type { GameState, VisitResult } from '../game-core/game-state'

/** Transient presentation data. Never persisted or reconstructed during loading. */
export interface CommittedSale { id: string; locationId: string }
export interface CommittedVisit { id:string; locationId:string; result:VisitResult }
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
