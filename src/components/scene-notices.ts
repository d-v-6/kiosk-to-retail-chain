import { PausableSceneTimer } from './scene-presentation'
import type { VisitResult } from '../game-core/game-state'

/** Presentation-only messages. These are never saved or reconstructed from history. */
export interface SceneNoticeInput {
  message:string
  lines?:string[]
  caption?:string
  icon?:string
  color?:string
  textColor?:string
  duration?:number
  announcement?:string
  compact?:boolean
}
export interface SceneNotice extends SceneNoticeInput {
  id:number
  color:string
  textColor:string
  leaving:boolean
}

/** Use the committed quantities; a partly fulfilled wish is not a completed purchase. */
export function visitNoticeContent(result:VisitResult,money:(amount:number)=>string):SceneNoticeInput {
  const bought=result.items.filter(item=>item.sold>0).map(item=>`${item.name} × ${item.sold}`)
  const missing=result.items.filter(item=>item.unfulfilled>0).map(item=>`${item.name} × ${item.unfulfilled}`)
  const message=result.outcome==='purchase'?'Купил':result.outcome==='unavailable'?'Не хватило':'Ушёл без покупки'
  const lines=result.outcome==='purchase'?[...bought,...missing.map(item=>`Не хватило ${item}`)]:result.outcome==='unavailable'?missing:[]
  const caption=result.outcome==='purchase'?money(result.amount):undefined
  return {
    message,lines,...(caption===undefined?{}:{caption}),
    ...(result.outcome==='no-demand'?{compact:true}:{}),
    announcement:[message,...lines,caption].filter(Boolean).join('. '),
    color:result.outcome==='purchase'?'positive':result.outcome==='unavailable'?'amber-8':'blue-8',
    textColor:'white',
    icon:result.outcome==='purchase'?'sym_r_shopping_bag':result.outcome==='unavailable'?'sym_r_inventory_2':'sym_r_directions_walk',
  }
}

export class SceneNoticeQueue {
  private entries:SceneNotice[]=[]
  private timers=new Map<number,PausableSceneTimer>()
  private sequence=0
  private paused=false
  private limit=3
  constructor(
    private readonly publish:(entries:SceneNotice[])=>void,
    private readonly now:()=>number=()=>performance.now(),
    private readonly duration=3000,
    private readonly exitDuration=450,
  ) {}

  show(input:SceneNoticeInput):SceneNotice {
    // At most one outgoing message is retained during a burst, keeping the
    // presentation bounded while letting the oldest visible card fade out.
    for(const entry of this.entries.filter(entry=>entry.leaving))this.remove(entry.id)
    const active=this.entries.filter(entry=>!entry.leaving)
    if(active.length>=this.limit)this.leave(active[0]!.id)
    const entry:SceneNotice={...input,id:++this.sequence,color:input.color??'primary',textColor:input.textColor??'white',leaving:false}
    this.entries.push(entry)
    this.emit()
    const lifetime=typeof input.duration==='number'&&Number.isFinite(input.duration)&&input.duration>=0?input.duration:this.duration
    this.schedule(entry.id,lifetime,()=>this.leave(entry.id))
    return entry
  }

  setLimit(limit:number):void {
    this.limit=Math.max(1,Math.floor(limit))
    while(this.entries.filter(entry=>!entry.leaving).length>this.limit){
      const oldest=this.entries.find(entry=>!entry.leaving)
      if(oldest)this.remove(oldest.id)
    }
  }

  setPaused(paused:boolean):void {
    this.paused=paused
    for(const timer of this.timers.values())timer.setPaused(paused)
  }

  clear():void {
    for(const timer of this.timers.values())timer.clear()
    this.timers.clear()
    this.entries=[]
    this.emit()
  }

  private leave(id:number):void {
    const entry=this.entries.find(entry=>entry.id===id)
    if(!entry||entry.leaving)return
    entry.leaving=true
    this.emit()
    this.schedule(id,this.exitDuration,()=>this.remove(id))
  }

  private remove(id:number):void {
    this.timers.get(id)?.clear()
    this.timers.delete(id)
    this.entries=this.entries.filter(entry=>entry.id!==id)
    this.emit()
  }

  private schedule(id:number,duration:number,callback:()=>void):void {
    this.timers.get(id)?.clear()
    const timer=new PausableSceneTimer(this.now)
    timer.setPaused(this.paused)
    this.timers.set(id,timer)
    timer.schedule(duration,callback)
  }
  private emit():void { this.publish(this.entries.map(entry=>({...entry}))) }
}

/** The newest card stays centred on the anchor, even with variable-height slots. */
export function sceneNoticeOffsets(entries:readonly {id:number}[],heights:Readonly<Record<number,number>>,gap=8):Record<number,number> {
  const offsets:Record<number,number>={}
  let nextTop:number|undefined
  for(let index=entries.length-1;index>=0;index--){
    const entry=entries[index]!,height=heights[entry.id]??64
    const top=nextTop===undefined?-height/2:nextTop-gap-height
    offsets[entry.id]=top
    nextTop=top
  }
  return offsets
}
