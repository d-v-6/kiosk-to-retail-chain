import type { SceneCelestialBody } from './scene-presentation'

export interface CelestialFrameHost {
  now:()=>number
  request:(frame:()=>void)=>number
  cancel:(id:number)=>void
}

/** Only interpolates confirmed decorative coordinates. It never advances game time. */
export class CelestialMotion {
  private position:SceneCelestialBody|null=null
  private target:SceneCelestialBody|null=null
  private minute=0
  private sampledAt=0
  private resetKey=''
  private frame:number|null=null
  private paused=false
  private pausedAt=0
  private disposed=false
  private animation:{from:SceneCelestialBody;to:SceneCelestialBody;duration:number;started:number;elapsed:number}|null=null

  constructor(private readonly draw:(light:SceneCelestialBody)=>void,private readonly host:CelestialFrameHost){}

  update(light:SceneCelestialBody,minute:number,resetKey:string,snap=false):void {
    if(this.disposed)return
    const now=this.paused?this.pausedAt:this.host.now()
    const delta=minute-this.minute
    const discontinuity=!this.target||snap||resetKey!==this.resetKey||delta<0||light.kind!==this.target.kind||light.progress<this.target.progress
    if(!discontinuity&&delta===0)return
    if(!this.paused)this.sample(now)
    this.cancelFrame()
    const duration=delta>1?100:Math.max(1,now-this.sampledAt)
    this.target={...light}
    this.minute=minute
    this.sampledAt=now
    this.resetKey=resetKey
    if(discontinuity||!this.position){
      this.animation=null
      this.position={...light}
      this.draw(this.position)
      return
    }
    this.animation={from:{...this.position},to:{...light},duration,started:now,elapsed:0}
    this.requestFrame()
  }

  setPaused(paused:boolean):void {
    if(this.disposed||paused===this.paused)return
    const now=this.host.now()
    if(paused){
      this.sample(now)
      if(this.animation)this.animation.elapsed+=Math.max(0,now-this.animation.started)
      this.pausedAt=now
      this.paused=true
      this.cancelFrame()
    }else{
      this.sampledAt+=Math.max(0,now-this.pausedAt)
      this.paused=false
      if(this.animation)this.animation.started=now
      this.requestFrame()
    }
  }

  dispose():void {
    this.disposed=true
    this.cancelFrame()
    this.animation=null
  }

  private sample(now:number):void {
    const animation=this.animation
    if(!animation)return
    const progress=Math.min(1,(animation.elapsed+Math.max(0,now-animation.started))/animation.duration)
    const mix=(from:number,to:number)=>from+(to-from)*progress
    this.position={kind:animation.to.kind,x:mix(animation.from.x,animation.to.x),y:mix(animation.from.y,animation.to.y),progress:mix(animation.from.progress,animation.to.progress)}
    this.draw(this.position)
    if(progress===1)this.animation=null
  }

  private requestFrame():void {
    if(this.disposed||this.paused||!this.animation||this.frame!==null)return
    this.frame=this.host.request(()=>{
      this.frame=null
      if(this.disposed||this.paused)return
      this.sample(this.host.now())
      this.requestFrame()
    })
  }

  private cancelFrame():void {
    if(this.frame!==null)this.host.cancel(this.frame)
    this.frame=null
  }
}
