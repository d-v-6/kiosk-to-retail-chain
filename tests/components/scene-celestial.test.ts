import { describe, expect, it } from 'vitest'
import { sceneBuildingBounds, sceneCamera, sceneCelestialBody } from '../../src/components/scene-presentation'

describe('visible scene solar and lunar arcs',()=>{
  it('uses 06:00 and 18:00 boundaries, with the sun highest at noon and moon at midnight',()=>{
    const camera=sceneCamera(900,600,'store')
    const dawn=sceneCelestialBody(camera,'store',6)
    const noon=sceneCelestialBody(camera,'store',12)
    const sunset=sceneCelestialBody(camera,'store',18)
    const midnight=sceneCelestialBody(camera,'store',0)
    expect(dawn).toMatchObject({kind:'sun',progress:0})
    expect(noon).toMatchObject({kind:'sun',progress:.5})
    expect(sunset).toMatchObject({kind:'moon',progress:0})
    expect(midnight).toMatchObject({kind:'moon',progress:.5})
    expect(noon.x).toBeCloseTo((camera.left+camera.right)/2)
    expect(noon.y).toBeLessThan(sceneBuildingBounds.store.y)
    expect(dawn.y).toBe(sceneBuildingBounds.store.y+(camera.bottom-camera.top)/5)
    expect(midnight.x).toBe(noon.x)
    expect(midnight.y).toBe(noon.y)
    expect(sunset.x).toBe(dawn.x)
    expect(sunset.y).toBe(dawn.y)
  })

  it('moves continuously left to right across midnight and switches bodies exactly at each horizon',()=>{
    const camera=sceneCamera(390,760,'kiosk')
    const at=(hour:number)=>sceneCelestialBody(camera,'kiosk',hour)
    expect(at(5+59/60).kind).toBe('moon')
    expect(at(6).kind).toBe('sun')
    expect(at(17+59/60).kind).toBe('sun')
    expect(at(18).kind).toBe('moon')
    expect(at(23+59/60).x).toBeLessThan(at(0).x)
    expect(at(0).x).toBeLessThan(at(1/60).x)
    expect(at(23+59/60).y).toBeCloseTo(at(1/60).y,8)
    expect(at(5+59/60).x).toBeGreaterThan(at(0).x)
    expect(at(17+59/60).x).toBeGreaterThan(at(12).x)
    expect(Math.abs(at(17+59/60).y-at(18).y)).toBeLessThan(2)
  })

  it('starts and ends outside the resized scene one fifth below the roof, with the same visible apex',()=>{
    for(const level of ['kiosk','store'] as const){
      for(const [width,height] of [[320,260],[390,740],[1440,820],[1200,240],[240,1200]]){
        const camera=sceneCamera(width!,height!,level)
        const saved={...camera}
        const dawn=sceneCelestialBody(camera,level,6)
        const lastSun=sceneCelestialBody(camera,level,18-1e-8)
        const moonrise=sceneCelestialBody(camera,level,18)
        const lastMoon=sceneCelestialBody(camera,level,6-1e-8)
        expect(dawn.x+24).toBeLessThan(camera.left)
        expect(lastSun.x-24).toBeGreaterThan(camera.right)
        expect(moonrise.x).toBe(dawn.x)
        expect(lastMoon.x).toBeCloseTo(lastSun.x,6)
        expect(dawn.y).toBe(sceneBuildingBounds[level].y+(camera.bottom-camera.top)/5)
        expect(lastSun.y).toBeCloseTo(dawn.y,5)
        for(const hour of [0,12]){
          const light=sceneCelestialBody(camera,level,hour)
          expect(light.x-24).toBeGreaterThanOrEqual(camera.left)
          expect(light.x+24).toBeLessThanOrEqual(camera.right)
          expect(light.y).toBeCloseTo(Math.max(camera.top+24+2/camera.scale,sceneBuildingBounds[level].y-28))
          expect(light.y-24).toBeGreaterThanOrEqual(camera.top)
          expect(light.y+18).toBeLessThan(sceneBuildingBounds[level].y)
        }
        for(let minute=0;minute<1440;minute++){
          const light=sceneCelestialBody(camera,level,minute/60)
          expect(Number.isFinite(light.x)&&Number.isFinite(light.y)).toBe(true)
          expect(light.x).toBeGreaterThanOrEqual(dawn.x)
          expect(light.x).toBeLessThanOrEqual(lastSun.x+1e-5)
          expect(light.y).toBeLessThanOrEqual(dawn.y)
          expect(light.y-24).toBeGreaterThanOrEqual(camera.top)
          expect(light.y+24).toBeLessThanOrEqual(camera.bottom)
        }
        expect(camera).toEqual(saved)
      }
    }
  })

  it('immediately derives a time jump without advancing animation or mutating camera state',()=>{
    const camera=sceneCamera(733,700,'store')
    const before=sceneCelestialBody(camera,'store',8)
    const after=sceneCelestialBody(camera,'store',16)
    expect(after.x).toBeGreaterThan(before.x)
    expect(after.y).toBeCloseTo(before.y)
    expect(sceneCelestialBody(camera,'store',8)).toEqual(before)
    expect(sceneCelestialBody(camera,'store',0).kind).toBe('moon')
  })

  it('rejects invalid clock values instead of rendering non-finite SVG coordinates',()=>{
    const camera=sceneCamera(900,600,'store')
    for(const hour of [-1,24,NaN,Infinity])expect(()=>sceneCelestialBody(camera,'store',hour)).toThrow('время')
  })
})
