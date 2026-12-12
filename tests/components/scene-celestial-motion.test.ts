import { describe, expect, it } from 'vitest'
import { CelestialMotion } from '../../src/components/scene-celestial-motion'
import type { SceneCelestialBody } from '../../src/components/scene-presentation'

const light=(x:number,progress=.2,kind:'sun'|'moon'='sun'):SceneCelestialBody=>({kind,x,y:100-x/2,progress})
function setup(){
  let now=0,id=0,rendered:SceneCelestialBody|null=null
  const frames=new Map<number,()=>void>(),draws:SceneCelestialBody[]=[]
  const motion=new CelestialMotion(value=>{rendered=value;draws.push({...value})},{
    now:()=>now,
    request:frame=>{frames.set(++id,frame);return id},
    cancel:id=>{frames.delete(id)},
  })
  return {motion,frames,draws,get rendered(){return rendered!},advance(milliseconds:number){
    now+=milliseconds
    const pending=[...frames.values()]
    frames.clear()
    pending.forEach(frame=>frame())
  }}
}

describe('decorative celestial interpolation',()=>{
  it('draws between confirmed coordinates over the observed minute interval without predicting past the target',()=>{
    const scene=setup(),first=light(0,.1),next=light(100,.2)
    scene.motion.update(first,600,'camera/point')
    expect(scene.frames.size).toBe(0)
    scene.advance(500)
    scene.motion.update(next,601,'camera/point')
    expect(scene.rendered).toEqual(first)
    scene.advance(250)
    expect(scene.rendered.x).toBe(50)
    expect(scene.rendered.y).toBe(75)
    scene.advance(250)
    expect(scene.rendered).toEqual(next)
    expect(scene.frames.size).toBe(0)
    scene.advance(60_000)
    expect(scene.rendered).toEqual(next)
    expect(first).toEqual(light(0,.1))
    expect(next).toEqual(light(100,.2))
  })

  it('freezes during pause and resumes the remainder without counting the paused wall time',()=>{
    const scene=setup()
    scene.motion.update(light(0,.1),600,'camera/point')
    scene.advance(1000)
    scene.motion.update(light(100,.2),601,'camera/point')
    scene.advance(400)
    scene.motion.setPaused(true)
    expect(scene.rendered.x).toBe(40)
    expect(scene.frames.size).toBe(0)
    scene.advance(60_000)
    expect(scene.rendered.x).toBe(40)
    scene.motion.setPaused(false)
    scene.advance(599)
    expect(scene.rendered.x).toBeCloseTo(99.9)
    scene.advance(1)
    expect(scene.rendered.x).toBe(100)
    expect(scene.frames.size).toBe(0)
    scene.motion.update(light(200,.3),602,'camera/point')
    scene.advance(500)
    expect(scene.rendered.x).toBe(150)
  })

  it('snaps manual jumps, resize, point changes, backwards time and reduced motion without stale frames',()=>{
    for(const mode of ['manual','resize','point','backwards','reduced'] as const){
      const scene=setup()
      scene.motion.update(light(0,.1),600,'camera/point')
      scene.advance(1000)
      scene.motion.update(light(100,.2),601,'camera/point')
      scene.advance(200)
      const target=light(200,.3)
      scene.motion.update(target,mode==='backwards'?599:602,mode==='resize'?'new-camera/point':mode==='point'?'camera/new-point':'camera/point',mode==='manual'||mode==='reduced')
      expect(scene.rendered).toEqual(target)
      expect(scene.frames.size).toBe(0)
      scene.advance(5000)
      expect(scene.rendered).toEqual(target)
    }
  })

  it('switches sun and moon at the edge without flying across the screen, but interpolates midnight normally',()=>{
    const scene=setup()
    scene.motion.update(light(500,.999),1079,'camera/point')
    scene.advance(1000)
    scene.motion.update(light(-100,0,'moon'),1080,'camera/point')
    expect(scene.rendered).toEqual(light(-100,0,'moon'))
    expect(scene.frames.size).toBe(0)
    scene.advance(1000)
    scene.motion.update(light(200,.499,'moon'),1439,'camera/point',true)
    scene.advance(1000)
    scene.motion.update(light(210,.5,'moon'),1440,'camera/point')
    scene.advance(500)
    expect(scene.rendered.x).toBe(205)
    expect(scene.rendered.kind).toBe('moon')
    scene.advance(500)
    expect(scene.rendered.x).toBe(210)
  })

  it('catches coalesced or late snapshots up quickly and adapts to a new observed clock rate',()=>{
    const scene=setup()
    scene.motion.update(light(0,.1),600,'camera/point')
    scene.advance(60_000)
    scene.motion.update(light(100,.3),720,'camera/point')
    scene.advance(50)
    expect(scene.rendered.x).toBe(50)
    scene.advance(50)
    expect(scene.rendered.x).toBe(100)
    scene.motion.update(light(200,.4),721,'camera/point')
    scene.advance(50)
    expect(scene.rendered.x).toBe(150)
    scene.advance(50)
    expect(scene.rendered.x).toBe(200)
  })

  it('does not restart interpolation for non-clock snapshots and cancels all work on unmount',()=>{
    const scene=setup()
    scene.motion.update(light(0,.1),600,'camera/point')
    scene.advance(500)
    scene.motion.update(light(100,.2),601,'camera/point')
    scene.advance(250)
    scene.motion.update({...light(100,.2)},601,'camera/point')
    expect(scene.rendered.x).toBe(50)
    const stale=[...scene.frames.values()]
    scene.motion.dispose()
    expect(scene.frames.size).toBe(0)
    const count=scene.draws.length
    stale.forEach(frame=>frame())
    scene.motion.update(light(300,.4),602,'camera/point')
    scene.advance(60_000)
    expect(scene.draws).toHaveLength(count)
  })

  it('holds a final accepted snapshot received during pause until rendering resumes',()=>{
    const scene=setup()
    scene.motion.update(light(0,.1),600,'camera/point')
    scene.advance(1000)
    scene.motion.setPaused(true)
    scene.motion.update(light(100,.2),601,'camera/point')
    scene.advance(60_000)
    expect(scene.rendered.x).toBe(0)
    expect(scene.frames.size).toBe(0)
    scene.motion.setPaused(false)
    scene.advance(500)
    expect(scene.rendered.x).toBe(50)
    scene.advance(500)
    expect(scene.rendered.x).toBe(100)
  })
})
