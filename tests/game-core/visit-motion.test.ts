import { afterEach, describe, expect, it, vi } from 'vitest'
import { GameService } from '../../src/app/game-service'
import { applyAction } from '../../src/game-core/actions'
import { type GameConfig } from '../../src/game-core/game-config'
import { newGame, validateGameState, type GameState, type Visit } from '../../src/game-core/game-state'
import { nextVisitPreparation, visitFrame, visitMotion } from '../../src/game-core/visit-motion'
import { contractRetailConfig } from '../fixtures/retail-contract-config'
import { testConfig } from './test-config'

function settings():GameConfig {
 const retail=structuredClone(contractRetailConfig)
 retail.time.dayRealSecondsPerHour=900
 retail.customersPerDay={kiosk:0,store:0}
 retail.products=[{...retail.products[0]!,demand:1,priceSensitivity:0}]
 return {...testConfig,retail,expenses:{kiosk:[],store:[]},customerMotion:{randomMultiplier:{min:1,max:1}}}
}
function fixture(config=settings(),stock=2):GameState {
 let state=applyAction(newGame(1000,{initialMinute:600,randomSeed:1}),{type:'open'},config)
 state=applyAction(state,{type:'transfer',direction:'in',amount:100},config)
 state.location!.products![0]!.lots=[{quantity:stock,price:5}]
 state.visitors=['normal-a','normal-b'].map(id=>({id,locationId:state.selectedLocationId!,day:0,minute:601,status:'scheduled'}))
 return state
}
const economy=(state:GameState)=>({owner:state.owner,locations:state.locations,entries:state.entries})
const prepare=(state:GameState,config:GameConfig)=>applyAction(state,{type:'prepare-visits',absoluteMinute:nextVisitPreparation(state,config)!},config)
async function session(initial=fixture(),config=settings(),save?:(state:GameState)=>Promise<void>){
 let persisted=structuredClone(initial)
 const service=new GameService({load:async()=>structuredClone(persisted),save:async next=>{await save?.(next);persisted=structuredClone(next)},reset:async next=>{persisted=structuredClone(next)}},config)
 await service.initialize()
 const updates=vi.fn(),errors=vi.fn()
 return {service,updates,errors,persisted:()=>structuredClone(persisted),start:()=>service.startClock(updates,errors)}
}
afterEach(()=>{vi.clearAllTimers();vi.useRealTimers()})

describe('engine-owned customer motion and intentions',()=>{
 it('selects separate stable approach/leave factors in the configured range without touching demand RNG',()=>{
  const config=settings();delete config.customerMotion
  const state=fixture(config),before=structuredClone(state)
  const profiles=Array.from({length:60},(_,i)=>visitMotion({id:`person-${i}`},config))
  for(const motion of profiles){
   expect(motion.approachMinutes*15000).toBeGreaterThanOrEqual(1350)
   expect(motion.approachMinutes*15000).toBeLessThanOrEqual(1650)
   expect(motion.leaveMinutes*15000).toBeGreaterThanOrEqual(1350)
   expect(motion.leaveMinutes*15000).toBeLessThanOrEqual(1650)
  }
  expect(new Set(profiles.map(profile=>profile.approachMinutes)).size).toBeGreaterThan(50)
  expect(profiles.some(profile=>profile.approachMinutes!==profile.leaveMinutes)).toBe(true)
  const visit={id:'saved',motion:profiles[0]!}
  config.customerMotion={approachSpeed:3,leaveSpeed:.5,randomMultiplier:{min:1,max:1}}
  expect(visitMotion(JSON.parse(JSON.stringify(visit)),config)).toEqual(profiles[0])
  const adjusted=visitMotion({id:'new'},config)
  expect(adjusted.approachMinutes*15000).toBeCloseTo(500)
  expect(adjusted.leaveMinutes*15000).toBeCloseTo(3000)
  expect(state).toEqual(before)
 })

 it('freezes the requested basket before appearance, commits only at arrival, and resolves the last item once',()=>{
  const config=settings(),initial=fixture(config,1),prepared=prepare(initial,config)
  expect(economy(prepared)).toEqual(economy(initial))
  expect(prepared.visitors!.every(visit=>visit.intent?.[0]?.requested===1)).toBe(true)
  expect(visitFrame(prepared.visitors![0]!,config,600.95)).toMatchObject({phase:'approach',purchased:false,progress:expect.closeTo(.5)})
  const arrived=applyAction(prepared,{type:'advance-time',minutes:1},config)
  expect(arrived.visitors!.map(visit=>visit.result?.outcome)).toEqual(['purchase','unavailable'])
  expect(arrived.location!.products![0]!.lots.reduce((sum,lot)=>sum+lot.quantity,0)).toBe(0)
  expect(arrived.entries.filter(entry=>entry.kind==='Продажа')).toHaveLength(1)
  expect(visitFrame(arrived.visitors![0]!,config,601)).toMatchObject({phase:'waiting',purchased:true})
  expect(visitFrame(arrived.visitors![1]!,config,601)).toMatchObject({phase:'waiting',purchased:false})
  expect(applyAction(arrived,{type:'advance-time',minutes:1},config).entries).toEqual(arrived.entries)
 })

 it('preserves ordinary demand/expense RNG, cash, baskets and inventory across a full day with prepared slots',()=>{
  const config=settings()
  config.retail!.products[0]!.demand=.4
  config.retail!.maxUnitsPerProduct=3
  config.expenses={kiosk:[{name:'Расход',description:'',periodDays:1,min:1,max:5}],store:[]}
  const initial=fixture(config,100)
  initial.visitors=Array.from({length:30},(_,i)=>({id:`normal-${i}`,locationId:initial.selectedLocationId!,day:0,minute:601+i%6,status:'scheduled' as const}))
  const baseline=applyAction(initial,{type:'advance-time',minutes:480},config)
  let streamed=initial
  for(let minute=600;minute<1080;minute++){
   if(nextVisitPreparation(streamed,config)!==undefined)streamed=prepare(streamed,config)
   streamed=applyAction(streamed,{type:'advance-time',minutes:1},config)
  }
  expect(streamed.randomState).toBe(baseline.randomState)
  const locations=(state:GameState)=>state.locations!.map(location=>({...location,accruals:location.accruals?.map(({id,...accrual})=>accrual)}))
  expect(locations(streamed)).toEqual(locations(baseline))
  expect(streamed.visitors!.map(visit=>visit.result?.items)).toEqual(baseline.visitors!.map(visit=>visit.result?.items))
  const amounts=(state:GameState)=>state.entries.map(({id,...entry})=>({...entry,detail:entry.detail.replace(/expense-\d+-/g,'expense-REVISION-')}))
  expect(amounts(streamed)).toEqual(amounts(baseline))
 })

 it('starts a late debug visitor immediately without changing the prepared normal intention',()=>{
  const config=settings();config.retail!.products[0]!.demand=.3
  const initial=fixture(config)
  initial.visitors=[{id:'z-normal',locationId:initial.selectedLocationId!,day:0,minute:601,status:'scheduled'}]
  const prepared=prepare(initial,config),normal=structuredClone(prepared.visitors![0]!)
  const late=applyAction(prepared,{type:'debug-add-customer'},config)
  const debug=late.visitors!.find(visit=>visit.id!==normal.id)!
  expect(debug.minute).toBe(601)
  expect(debug).toMatchObject({immediate:true,status:'scheduled',intent:expect.any(Array)})
  expect(visitFrame(debug,config,600.9)).toMatchObject({phase:'approach',purchased:false,progress:expect.closeTo(0)})
  expect(late.visitors!.find(visit=>visit.id===normal.id)).toEqual(normal)
  const arrived=applyAction(late,{type:'advance-time',minutes:1},config)
  expect(arrived.visitors!.find(visit=>visit.id===normal.id)?.result?.outcome).toBe('purchase')
  expect(arrived.randomState).toBe(late.randomState)
  const last=fixture(config);last.hour=1079/60;last.minute=1079
  expect(applyAction(last,{type:'debug-add-customer',absoluteMinute:1079.8},config).visitors!.at(-1)?.minute).toBeCloseTo(1079.9)
  expect(()=>applyAction(last,{type:'debug-add-customer',absoluteMinute:1079.95},config)).toThrow('до закрытия')
 })

 it.each([0,5000,14500])('starts explicit visitors at the current clock (%sms into the minute) and commits only at their arrival',async offset=>{
  vi.useFakeTimers();vi.setSystemTime(0)
  const config=settings(),initial=fixture(config);initial.visitors=[]
  const {service,start,errors}=await session(initial,config)
  start();await vi.advanceTimersByTimeAsync(offset)
  const before=structuredClone(service.state!),pending=await service.addCustomer(),visit=pending.visitors![0]!
  expect(visit.minute).toBeCloseTo(600+offset/15000+.1)
  expect(visit).toMatchObject({immediate:true,status:'scheduled',intent:[{requested:1}]})
  expect(service.sceneCustomers()[0]).toMatchObject({phase:'approach',purchased:false,progress:expect.closeTo(0)})
  expect(economy(pending)).toEqual(economy(before))
  await vi.advanceTimersByTimeAsync(1499)
  expect(service.state!.visitors![0]!.status).toBe('scheduled')
  expect(economy(service.state!)).toEqual(economy(before))
  await vi.advanceTimersByTimeAsync(1)
  expect(service.sceneCustomers()[0]).toMatchObject({phase:'waiting',purchased:true,progress:0})
  expect(service.state!.visitors![0]!.status).toBe('completed')
  expect(service.state!.entries.filter(entry=>entry.visitId===visit.id)).toHaveLength(1)
  validateGameState(service.state!,config.retail!.products,config.retail!.markup)
  await vi.advanceTimersByTimeAsync(20000)
  expect(service.state!.entries.filter(entry=>entry.visitId===visit.id)).toHaveLength(1)
  expect(errors).not.toHaveBeenCalled();service.stopClock()
 })

 it('serializes repeated explicit visitors, restores their checkpoint, and shares the final stock after pause/speed changes',async()=>{
  vi.useFakeTimers();vi.setSystemTime(0)
  const config=settings(),initial=fixture(config,1);initial.visitors=[]
  const {service,start,persisted}=await session(initial,config)
  start();await vi.advanceTimersByTimeAsync(5000)
  await Promise.all([service.addCustomer(),service.addCustomer()])
  expect(service.sceneCustomers()).toHaveLength(2)
  expect(new Set(service.state!.visitors!.map(visit=>visit.id)).size).toBe(2)
  service.stopClock()
  const loaded=await session(JSON.parse(JSON.stringify(persisted())),config)
  loaded.start()
  expect(loaded.service.sceneCustomers().every(frame=>frame.phase==='approach'&&!frame.purchased)).toBe(true)
  await vi.advanceTimersByTimeAsync(750)
  const frames=loaded.service.sceneCustomers()
  await loaded.service.pause();await vi.advanceTimersByTimeAsync(10000)
  expect(loaded.service.sceneCustomers()).toEqual(frames)
  loaded.service.setTimeScale(8);await loaded.service.resume()
  await vi.advanceTimersByTimeAsync(375)
  expect(loaded.service.state!.visitors!.map(visit=>visit.result?.outcome).sort()).toEqual(['purchase','unavailable'])
  expect(loaded.service.sceneCustomers().filter(frame=>frame.purchased)).toHaveLength(1)
  expect(loaded.service.state!.entries.filter(entry=>entry.kind==='Продажа')).toHaveLength(1)
  loaded.service.stopClock()
 })

 it('keeps the normal economic slot while an immediate approach crosses its minute boundary',async()=>{
  vi.useFakeTimers();vi.setSystemTime(0)
  const config=settings(),initial=fixture(config,1);initial.visitors=initial.visitors!.slice(0,1)
  const {service,start}=await session(initial,config)
  start();await vi.advanceTimersByTimeAsync(14250)
  const normal=structuredClone(service.state!.visitors![0]!)
  const pending=await service.addCustomer(),debug=pending.visitors!.find(visit=>visit.immediate)!
  expect(debug.minute).toBeCloseTo(601.05)
  expect(pending.visitors![0]).toEqual(normal)
  await vi.advanceTimersByTimeAsync(750)
  expect(service.state!.visitors![0]).toMatchObject({minute:601,status:'completed',result:{outcome:'purchase'}})
  expect(service.state!.visitors!.find(visit=>visit.id===debug.id)!.status).toBe('scheduled')
  expect(service.sceneCustomers().find(frame=>frame.id===debug.id)).toMatchObject({phase:'approach',progress:expect.closeTo(.5),purchased:false})
  await vi.advanceTimersByTimeAsync(750)
  expect(service.state!.visitors!.find(visit=>visit.id===debug.id)).toMatchObject({status:'completed',result:{outcome:'unavailable'}})
  expect(service.sceneCustomers().find(frame=>frame.id===debug.id)).toMatchObject({phase:'waiting',purchased:false})
  service.stopClock()
 })

 it.each([2300,20000])('starts the full immediate approach after a %sms creation save, preserving pause, reload and a single economic result',async delay=>{
  vi.useFakeTimers();vi.setSystemTime(0)
  const config=settings(),initial=fixture(config);initial.visitors=[]
  let release!:()=>void,first=true
  const gate=new Promise<void>(resolve=>{release=resolve})
  const {service,start,persisted}=await session(initial,config,async()=>{if(first){first=false;await gate}})
  start();await vi.advanceTimersByTimeAsync(5000)
  const pending=service.addCustomer()
  await vi.advanceTimersByTimeAsync(delay)
  expect(service.sceneCustomers()).toEqual([])
  release();await pending
  expect(service.sceneCustomers()[0]).toMatchObject({phase:'approach',purchased:false,progress:expect.closeTo(0)})
  await vi.advanceTimersByTimeAsync(750)
  expect(service.sceneCustomers()[0]!.progress).toBeCloseTo(.5)
  const frames=service.sceneCustomers()
  await service.pause();await vi.advanceTimersByTimeAsync(10000)
  expect(service.sceneCustomers()).toEqual(frames)
  await service.resume();await vi.advanceTimersByTimeAsync(750)
  expect(service.sceneCustomers()[0]).toMatchObject({phase:'waiting',purchased:true,progress:0})
  expect(service.state!.entries.filter(entry=>entry.kind==='Продажа')).toHaveLength(1)
  service.stopClock()
  const reloaded=await session(persisted(),config)
  expect(reloaded.service.sceneCustomers()).toEqual([])
  reloaded.start();await vi.advanceTimersByTimeAsync(20000)
  expect(reloaded.service.state!.entries.filter(entry=>entry.kind==='Продажа')).toHaveLength(1)
  reloaded.service.stopClock()
 })

 it('holds the shared clock through a creation save crossing real closing time, then performs the full valid approach',async()=>{
  vi.useFakeTimers();vi.setSystemTime(0)
  const config=settings(),initial=fixture(config);initial.visitors=[];initial.hour=1079/60;initial.minute=1079
  let release!:()=>void,first=true
  const gate=new Promise<void>(resolve=>{release=resolve})
  const {service,start,errors}=await session(initial,config,async()=>{if(first){first=false;await gate}})
  start();await vi.advanceTimersByTimeAsync(12000)
  const adding=service.addCustomer();await vi.advanceTimersByTimeAsync(5000)
  release();await adding
  expect(service.sceneCustomers()[0]).toMatchObject({phase:'approach',purchased:false,progress:expect.closeTo(0)})
  await vi.advanceTimersByTimeAsync(1499)
  expect(service.state!.visitors![0]!.status).toBe('scheduled')
  await vi.advanceTimersByTimeAsync(1)
  expect(errors).not.toHaveBeenCalled()
  expect(service.state!.visitors![0]!.status).toBe('completed')
  expect(service.state!.entries.filter(entry=>entry.kind==='Продажа')).toHaveLength(1)
  validateGameState(service.state!,config.retail!.products,config.retail!.markup)
  service.stopClock()
 })

 it('rejects a slow explicit transaction without publishing a visitor and retains pause/rate changes made while it was pending',async()=>{
  vi.useFakeTimers();vi.setSystemTime(0)
  const config=settings(),initial=fixture(config);initial.visitors=[]
  let release!:()=>void,fail=true
  const gate=new Promise<void>(resolve=>{release=resolve})
  const {service,start,persisted}=await session(initial,config,async()=>{if(fail){await gate;throw new Error('disk full')}})
  start();await vi.advanceTimersByTimeAsync(5000)
  const before=structuredClone(service.state!),adding=service.addCustomer()
  const rejected=expect(adding).rejects.toThrow('disk full')
  await vi.advanceTimersByTimeAsync(20000)
  const pausing=service.pause();service.setTimeScale(8)
  release();await rejected;await pausing
  expect(service.state).toEqual(before);expect(persisted()).toEqual(before)
  expect(service.sceneCustomers()).toEqual([])
  expect(service.pauseState).toBe('paused')
  fail=false;await service.resume();await service.addCustomer()
  expect(service.sceneCustomers()[0]).toMatchObject({phase:'approach',purchased:false,progress:expect.closeTo(0)})
  await vi.advanceTimersByTimeAsync(749)
  expect(service.state!.visitors![0]!.status).toBe('scheduled')
  await vi.advanceTimersByTimeAsync(1)
  expect(service.state!.visitors![0]!.status).toBe('completed')
  service.stopClock()
 })

 it('validates persisted profiles and intention records',()=>{
  const config=settings(),state=prepare(fixture(config),config)
  validateGameState(state,config.retail!.products,config.retail!.markup)
  state.visitors![0]!.motion!.leaveMinutes=NaN
  expect(()=>validateGameState(state)).toThrow('движение')
 })

 it('keeps every phase on one paused and accelerated clock, including leaving',async()=>{
  vi.useFakeTimers();vi.setSystemTime(0)
  const {service,start,updates,errors,persisted}=await session(),before=structuredClone(service.state!)
  start();expect(service.sceneCustomers()).toEqual([])
  await vi.advanceTimersByTimeAsync(13499)
  expect(service.sceneCustomers()).toEqual([]);expect(persisted()).toEqual(before)
  await vi.advanceTimersByTimeAsync(1)
  expect(service.sceneCustomers()).toHaveLength(2)
  expect(service.sceneCustomers()[0]).toMatchObject({phase:'approach',purchased:false,progress:expect.closeTo(0)})
  expect(economy(service.state!)).toEqual(economy(before))
  await vi.advanceTimersByTimeAsync(750)
  expect(service.sceneCustomers()[0]!.progress).toBeCloseTo(.5)
  const paused=service.sceneCustomers()
  await service.pause();await vi.advanceTimersByTimeAsync(50000)
  expect(service.sceneCustomers()).toEqual(paused)
  service.setTimeScale(8);await service.resume()
  await vi.advanceTimersByTimeAsync(374)
  expect(service.state!.entries.filter(entry=>entry.kind==='Продажа')).toHaveLength(0)
  await vi.advanceTimersByTimeAsync(1)
  expect(service.sceneCustomers()[0]).toMatchObject({phase:'waiting',purchased:true,progress:0})
  expect(service.state!.entries.filter(entry=>entry.kind==='Продажа')).toHaveLength(2)
  await vi.advanceTimersByTimeAsync(750)
  expect(service.sceneCustomers()[0]).toMatchObject({phase:'leave',progress:expect.closeTo(0)})
  await vi.advanceTimersByTimeAsync(375)
  expect(service.sceneCustomers()[0]!.progress).toBeCloseTo(.5)
  service.setTimeScale(4)
  await vi.advanceTimersByTimeAsync(750)
  expect(service.sceneCustomers()).toEqual([])
  expect(updates).toHaveBeenCalledTimes(2);expect(errors).not.toHaveBeenCalled()
  service.stopClock()
 })

 it('reloads a prepared pending intention without drawing demand again or replaying a completed result',async()=>{
  vi.useFakeTimers();vi.setSystemTime(0)
  const config=settings(),pending=prepare(fixture(config),config),random=pending.randomState
  const {service,start}=await session(JSON.parse(JSON.stringify(pending)),config)
  start()
  expect(service.sceneCustomers()[0]).toMatchObject({phase:'approach',purchased:false,progress:expect.closeTo(0)})
  expect(service.sceneMinute()).toBeCloseTo(600.9)
  await vi.advanceTimersByTimeAsync(1499)
  expect(service.state!.visitors!.every(visit=>visit.status==='scheduled')).toBe(true)
  await vi.advanceTimersByTimeAsync(1)
  expect(service.state!.randomState).toBe(random)
  expect(service.state!.visitors!.every(visit=>visit.status==='completed')).toBe(true)
  const completed=structuredClone(service.state!)
  service.stopClock()
  const reloaded=await session(completed,config)
  expect(reloaded.service.sceneCustomers()).toEqual([])
 })

 it('binds a restored checkpoint to its minute and clears it on advance/reset while accepting old saves',async()=>{
  vi.useFakeTimers();vi.setSystemTime(0)
  const config=settings(),pending=prepare(fixture(config),config)
  const advanced=applyAction(pending,{type:'advance-time',minutes:1},config)
  expect(advanced.clockCheckpoint).toBeUndefined()
  const {service,start}=await session(pending,config)
  start();await vi.advanceTimersByTimeAsync(500)
  await service.initialize()
  expect(service.sceneMinute()).toBeCloseTo(600.9)
  expect(service.sceneCustomers()[0]).toMatchObject({phase:'approach',progress:expect.closeTo(0)})
  await service.pause()
  await service.reset()
  expect(service.state!.clockCheckpoint).toBeUndefined()
  expect(service.sceneMinute()).toBe(config.retail!.time.initialMinute)
  service.stopClock()
  const old=fixture(config)
  expect(old.clockCheckpoint).toBeUndefined()
  const loaded=await session(old,config)
  loaded.start()
  expect(loaded.service.sceneMinute()).toBe(600)
  loaded.service.stopClock()
 })

 it('does not publish an intention or consume live demand RNG when the preparation save fails',async()=>{
  vi.useFakeTimers();vi.setSystemTime(0)
  const initial=fixture(),{service,start,errors,persisted}=await session(initial,settings(),async()=>{throw new Error('disk full')})
  start();await vi.advanceTimersByTimeAsync(13500)
  expect(errors).toHaveBeenCalledOnce()
  expect(service.state).toEqual(initial);expect(persisted()).toEqual(initial)
  expect(service.sceneCustomers()).toEqual([])
  service.stopClock()
 })

 it('anchors waiting to an accepted arrival even after a save held several minutes, then follows pause/speed',async()=>{
  vi.useFakeTimers();vi.setSystemTime(0)
  const config=settings(),pending=prepare(fixture(config),config)
  let release!:()=>void
  const gate=new Promise<void>(resolve=>{release=resolve})
  const {service,start}=await session(pending,config,async()=>gate)
  start();service.sceneCustomers()
  await vi.advanceTimersByTimeAsync(1500)
  await vi.advanceTimersByTimeAsync(90000)
  expect(service.state).toEqual(pending)
  expect(service.sceneCustomers()[0]).toMatchObject({phase:'approach',purchased:false})
  expect(service.sceneCustomers()[0]!.progress).toBeLessThan(1)
  release();await vi.advanceTimersByTimeAsync(0)
  expect(service.sceneCustomers()[0]).toMatchObject({phase:'waiting',purchased:true,progress:0})
  await service.pause()
  await vi.advanceTimersByTimeAsync(30000)
  expect(service.sceneCustomers()[0]).toMatchObject({phase:'waiting',purchased:true,progress:0})
  service.setTimeScale(8);await service.resume()
  await vi.advanceTimersByTimeAsync(750)
  expect(service.sceneCustomers()[0]).toMatchObject({phase:'leave',progress:expect.closeTo(0)})
  await vi.advanceTimersByTimeAsync(750)
  expect(service.sceneCustomers()).toEqual([])
  expect(service.state!.entries.filter(entry=>entry.kind==='Продажа')).toHaveLength(2)
  service.stopClock()
 })
})
