import { afterEach, describe, expect, it, vi } from 'vitest'
import { customerPhaseDuration, CustomerPresentationQueue, PausableSceneTimer, saleAfterCommit, visitsAfterCommit, type CustomerPresentation } from '../../src/components/scene-presentation'
import { newGame, type Entry, type GameState, type Visit, type VisitResult } from '../../src/game-core/game-state'
const entry = (id: string, locationId = 'location-1', quantity = 1): Entry => ({ id, locationId, kind: 'Продажа', quantity, amount: 20, cashDelta: 20, stockDelta: -quantity, detail: '', day: 1 })
const state = (entries: Entry[]): GameState => ({ ...newGame(1000), selectedLocationId: 'location-1', entries })
const scheduled = (id:string, locationId = 'location-1', minute = 600):Visit => ({ id, locationId, day:1, minute, status:'scheduled' })
function completed(id:string, outcome:VisitResult['outcome'] = 'purchase', locationId = 'location-1', minute = 600):Visit {
  return {
    ...scheduled(id, locationId, minute), status:'completed',
    result:{
      outcome, amount:outcome === 'purchase' ? 20 : 0,
      entryIds:outcome === 'purchase' ? [`sale-${id}`] : [],
      items:outcome === 'no-demand' ? [] : [{ productId:'water', name:'Вода', requested:1, sold:outcome === 'purchase' ? 1 : 0, unfulfilled:outcome === 'unavailable' ? 1 : 0, unitPrice:20, amount:outcome === 'purchase' ? 20 : 0 }],
    },
  }
}
const linkedSale = (visit:Visit):Entry => ({ ...entry(`sale-${visit.id}`, visit.locationId), day:visit.day, hour:visit.minute / 60, productId:'water', product:'Вода', visitId:visit.id })

describe('parallel customer presentation',()=>{
  afterEach(()=>{vi.clearAllTimers();vi.useRealTimers()})
  function setup(interval=500,reduced=false){
    vi.useFakeTimers();vi.setSystemTime(0)
    let active:CustomerPresentation[]=[]
    let reduceMotion=reduced
    const results:string[]=[]
    const queue=new CustomerPresentationQueue(next=>{active=next},visit=>results.push(visit.id),()=>interval,()=>reduceMotion,()=>Date.now())
    const arrivals=(ids:string[])=>ids.map(id=>({id,purchased:true,side:'left' as const,visit:{id,locationId:'location-1',result:completed(id).result!}}))
    return {queue,results,arrivals,setReducedMotion(value:boolean){reduceMotion=value},get active(){return active}}
  }

  it('starts each following buyer after 500 ms while previous buyers are still approaching',()=>{
    const state=setup()
    state.queue.enqueue(state.arrivals(['a','b','c']))
    expect(state.active.map(item=>item.id)).toEqual(['a'])
    vi.advanceTimersByTime(499)
    expect(state.active.map(item=>item.id)).toEqual(['a'])
    vi.advanceTimersByTime(1)
    expect(state.active.map(item=>[item.id,item.phase])).toEqual([['a','approach'],['b','approach']])
    vi.advanceTimersByTime(500)
    expect(state.active.map(item=>item.id)).toEqual(['a','b','c'])
    vi.advanceTimersByTime(500)
    expect(state.results).toEqual(['a'])
    expect(state.active.map(item=>item.phase)).toEqual(['waiting','approach','approach'])
    vi.advanceTimersByTime(1000)
    expect(state.results).toEqual(['a','b','c'])
    vi.advanceTimersByTime(3000)
    expect(state.active).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('pauses both upcoming starts and independent phase timers with their exact remainder',()=>{
    const state=setup()
    state.queue.enqueue(state.arrivals(['a','b']))
    vi.advanceTimersByTime(200)
    state.queue.setPaused(true)
    vi.advanceTimersByTime(60_000)
    expect(state.active.map(item=>item.id)).toEqual(['a'])
    expect(state.results).toEqual([])
    state.queue.setPaused(false)
    vi.advanceTimersByTime(299)
    expect(state.active).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(state.active).toHaveLength(2)
    vi.advanceTimersByTime(1000)
    expect(state.results).toEqual(['a'])
    vi.advanceTimersByTime(500)
    expect(state.results).toEqual(['a','b'])
  })

  it('uses the configured interval, including arrivals added during the cooldown',()=>{
    const state=setup(800)
    state.queue.enqueue(state.arrivals(['a']))
    vi.advanceTimersByTime(300)
    state.queue.enqueue(state.arrivals(['b']))
    vi.advanceTimersByTime(499)
    expect(state.active.map(item=>item.id)).toEqual(['a'])
    vi.advanceTimersByTime(1)
    expect(state.active.map(item=>item.id)).toEqual(['a','b'])
  })

  it('clears active and pending buyers on location changes without firing stale results',()=>{
    const state=setup()
    state.queue.enqueue(state.arrivals(['a','b','c']))
    vi.advanceTimersByTime(600)
    state.queue.setPaused(true)
    state.queue.clear()
    state.queue.setPaused(false)
    vi.advanceTimersByTime(60_000)
    expect(state.active).toEqual([])
    expect(state.results).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
    state.queue.enqueue(state.arrivals(['d']))
    vi.advanceTimersByTime(1500)
    expect(state.results).toEqual(['d'])
  })

  it('keeps reduced-motion results once and in start order without a movement delay',()=>{
    const state=setup(500,true)
    state.queue.enqueue(state.arrivals(['a','b']))
    vi.advanceTimersByTime(0)
    expect(state.results).toEqual(['a'])
    vi.advanceTimersByTime(501)
    expect(state.results).toEqual(['a','b'])
    expect(state.active.map(item=>item.phase)).toEqual(['waiting','waiting'])
    vi.advanceTimersByTime(60_000)
    expect(state.results).toEqual(['a','b'])
    expect(state.active).toEqual([])
  })

  it('does not reorder results when reduced motion changes between overlapping starts',()=>{
    const state=setup()
    state.queue.enqueue(state.arrivals(['a','b']))
    vi.advanceTimersByTime(100)
    state.setReducedMotion(true)
    vi.advanceTimersByTime(401)
    expect(state.active.map(item=>item.phase)).toEqual(['approach','waiting'])
    expect(state.results).toEqual([])
    vi.advanceTimersByTime(999)
    expect(state.results).toEqual(['a','b'])
    vi.advanceTimersByTime(60_000)
    expect(state.results).toEqual(['a','b'])
  })
})

describe('pausable scene phase timer',()=>{
  afterEach(()=>{vi.clearAllTimers();vi.useRealTimers()})
  function timer(){vi.useFakeTimers();vi.setSystemTime(0);return new PausableSceneTimer(()=>Date.now())}

  it('retains the exact remaining phase duration while paused instead of catching up',()=>{
    const phaseTimer=timer(),completed=vi.fn()
    phaseTimer.schedule(customerPhaseDuration.approach,completed)
    vi.advanceTimersByTime(600)
    phaseTimer.setPaused(true)
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(60_000)
    expect(completed).not.toHaveBeenCalled()
    phaseTimer.setPaused(false)
    vi.advanceTimersByTime(899)
    expect(completed).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(completed).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(60_000)
    expect(completed).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not rebase the remainder or duplicate callbacks on repeated pause and resume',()=>{
    const phaseTimer=timer(),completed=vi.fn()
    phaseTimer.schedule(1000,completed)
    vi.advanceTimersByTime(250)
    phaseTimer.setPaused(true)
    vi.advanceTimersByTime(10_000)
    phaseTimer.setPaused(true)
    phaseTimer.setPaused(false)
    phaseTimer.setPaused(false)
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(100)
    phaseTimer.setPaused(true)
    vi.advanceTimersByTime(10_000)
    phaseTimer.setPaused(false)
    vi.advanceTimersByTime(649)
    expect(completed).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(completed).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps scheduled work dormant when a new phase is prepared during pause',()=>{
    const phaseTimer=timer(),oldPhase=vi.fn(),newPhase=vi.fn()
    phaseTimer.schedule(1000,oldPhase)
    vi.advanceTimersByTime(200)
    phaseTimer.setPaused(true)
    phaseTimer.schedule(500,newPhase)
    vi.advanceTimersByTime(60_000)
    expect(oldPhase).not.toHaveBeenCalled()
    expect(newPhase).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    phaseTimer.setPaused(false)
    vi.advanceTimersByTime(499)
    expect(newPhase).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(newPhase).toHaveBeenCalledTimes(1)
    expect(oldPhase).not.toHaveBeenCalled()
  })

  it('preserves ordered phase callbacks, including callbacks that schedule their successor',()=>{
    const phaseTimer=timer(),events:string[]=[],queue=['first','second']
    let active:string|undefined,phase:'approach'|'waiting'|'leave'|undefined
    const next=()=>{
      active=queue.shift()
      if(!active){phase=undefined;return}
      const current=active
      phase='approach';events.push(`${current}:approach`)
      phaseTimer.schedule(customerPhaseDuration.approach,()=>{
        phase='waiting';events.push(`${current}:waiting`)
        phaseTimer.schedule(customerPhaseDuration.waiting,()=>{
          phase='leave';events.push(`${current}:leave`)
          phaseTimer.schedule(customerPhaseDuration.leave,next)
        })
      })
    }
    next()
    vi.advanceTimersByTime(600)
    phaseTimer.setPaused(true)
    vi.advanceTimersByTime(60_000)
    expect({active,phase,queue,events}).toEqual({active:'first',phase:'approach',queue:['second'],events:['first:approach']})
    phaseTimer.setPaused(false)
    vi.advanceTimersByTime(900)
    expect(phase).toBe('waiting')
    vi.advanceTimersByTime(400)
    phaseTimer.setPaused(true)
    vi.advanceTimersByTime(60_000)
    expect({active,phase,queue,events}).toEqual({active:'first',phase:'waiting',queue:['second'],events:['first:approach','first:waiting']})
    phaseTimer.setPaused(false)
    vi.advanceTimersByTime(1099)
    expect(phase).toBe('waiting')
    vi.advanceTimersByTime(1)
    expect(phase).toBe('leave')
    vi.advanceTimersByTime(1500)
    expect({active,phase,queue}).toEqual({active:'second',phase:'approach',queue:[]})
    vi.advanceTimersByTime(4500)
    expect(events).toEqual(['first:approach','first:waiting','first:leave','second:approach','second:waiting','second:leave'])
    expect(active).toBeUndefined()
    expect(phase).toBeUndefined()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('clear cancels a paused callback and remains safe after repeated cleanup',()=>{
    const phaseTimer=timer(),stale=vi.fn(),fresh=vi.fn()
    phaseTimer.schedule(1000,stale)
    vi.advanceTimersByTime(200)
    phaseTimer.setPaused(true)
    phaseTimer.clear();phaseTimer.clear()
    phaseTimer.setPaused(false)
    vi.advanceTimersByTime(60_000)
    expect(stale).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    phaseTimer.schedule(100,fresh)
    vi.advanceTimersByTime(100)
    expect(fresh).toHaveBeenCalledTimes(1)
    expect(stale).not.toHaveBeenCalled()
  })

  it('clear cancels an active callback and schedule replaces old work exactly once',()=>{
    const phaseTimer=timer(),stale=vi.fn(),replaced=vi.fn(),current=vi.fn()
    phaseTimer.schedule(1000,stale)
    phaseTimer.clear()
    vi.advanceTimersByTime(1000)
    expect(stale).not.toHaveBeenCalled()
    phaseTimer.schedule(500,replaced)
    vi.advanceTimersByTime(100)
    phaseTimer.schedule(200,current)
    vi.advanceTimersByTime(199)
    expect(current).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    vi.advanceTimersByTime(1000)
    expect(current).toHaveBeenCalledTimes(1)
    expect(replaced).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('zero-duration reduced-motion work still waits for resume and fires only once',()=>{
    const phaseTimer=timer(),completed=vi.fn()
    phaseTimer.setPaused(true)
    phaseTimer.schedule(0,completed)
    vi.advanceTimersByTime(1000)
    expect(completed).not.toHaveBeenCalled()
    phaseTimer.setPaused(false)
    vi.advanceTimersByTime(0)
    expect(completed).toHaveBeenCalledTimes(1)
    phaseTimer.setPaused(true);phaseTimer.setPaused(false)
    vi.advanceTimersByTime(1000)
    expect(completed).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('completed visits after a committed action', () => {
  it('returns every new selected result in persisted order, including simultaneous visits and all three outcomes', () => {
    const purchase = completed('purchase'), unavailable = completed('unavailable','unavailable'), quiet = completed('quiet','no-demand','location-1',601)
    const other = completed('other','purchase','location-2')
    const old = completed('old'), legacy:Visit = { ...scheduled('legacy'), status:'completed' }
    const previous:GameState = { ...state([linkedSale(old)]), visitors:[old,legacy,scheduled('purchase'),scheduled('other','location-2'),scheduled('unavailable'),scheduled('quiet','location-1',601),scheduled('future','location-1',602)] }
    const next:GameState = { ...state([linkedSale(old),linkedSale(purchase),linkedSale(other)]), revision:1, visitors:[old,legacy,purchase,other,unavailable,quiet,scheduled('future','location-1',602)] }
    const before = structuredClone({ previous, next })
    expect(visitsAfterCommit(previous,next)).toEqual([
      { id:purchase.id, locationId:'location-1', result:purchase.result },
      { id:unavailable.id, locationId:'location-1', result:unavailable.result },
      { id:quiet.id, locationId:'location-1', result:quiet.result },
    ])
    expect({ previous, next }).toEqual(before)
  })

  it('accepts a newly appended completed ID as one event without coalescing it with another visit', () => {
    const first = completed('first'), second = completed('second','unavailable')
    const previous = { ...state([]), visitors:[] }
    const next = { ...state([linkedSale(first)]), visitors:[second,first] }
    expect(visitsAfterCommit(previous,next).map(visit => visit.id)).toEqual(['second','first'])
  })

  it('does not present scheduled visitors or completed legacy visitors without a result', () => {
    const next = { ...state([]), visitors:[scheduled('pending'),{ ...scheduled('legacy'), status:'completed' as const }] }
    expect(visitsAfterCommit(state([]),next)).toEqual([])
  })

  it('does not reconstruct a loaded history or replay a completed result on a later commit', () => {
    const visit = completed('historical')
    const loaded = { ...state([linkedSale(visit)]), visitors:[visit] }
    expect(visitsAfterCommit(newGame(1000),loaded)).toEqual([])
    expect(visitsAfterCommit(loaded,structuredClone(loaded))).toEqual([])
    expect(visitsAfterCommit(loaded,{ ...structuredClone(loaded), revision:loaded.revision + 1 })).toEqual([])
  })

  it('does not replay a legacy completed ID merely because a result later becomes available', () => {
    const legacy:Visit = { ...scheduled('legacy'), status:'completed' }
    const previous = { ...state([]), visitors:[legacy] }
    const next = { ...state([]), visitors:[completed('legacy','no-demand')] }
    expect(visitsAfterCommit(previous,next)).toEqual([])
  })

  it('ignores a location switch, an absent selection and new results only for an unselected point', () => {
    const visit = completed('other','purchase','location-2')
    const previous = { ...state([]), visitors:[scheduled('other','location-2')] }
    const next = { ...state([linkedSale(visit)]), visitors:[visit] }
    expect(visitsAfterCommit(previous,next)).toEqual([])
    expect(visitsAfterCommit(previous,{ ...next, selectedLocationId:'location-2' })).toEqual([])
    expect(visitsAfterCommit(previous,{ ...next, selectedLocationId:null })).toEqual([])
  })
})
describe('transient scene sale after a committed action', () => {
  it('uses only a new sale for the selected location', () => {
    expect(saleAfterCommit(state([entry('old')]), state([entry('old'), entry('new')]))).toEqual({id:'new',locationId:'location-1'})
  })
  it('does not reconstruct a sale from history on loading or a non-sale action', () => {
    const historical = state([entry('old')])
    expect(saleAfterCommit(historical, {...historical, revision: 2})).toBeNull()
    expect(saleAfterCommit(historical, state([...historical.entries, {...entry('delivery'),kind:'Поставка'}]))).toBeNull()
  })
  it('never signals an unselected location or a location switch', () => {
    expect(saleAfterCommit(state([]), state([entry('other','location-2')]))).toBeNull()
    expect(saleAfterCommit(state([]), {...state([entry('other','location-2')]),selectedLocationId:'location-2'})).toBeNull()
  })
  it('coalesces a batch into a single latest sign without modifying the game', () => {
    const previous = state([entry('old')]), next = state([entry('old'),entry('1'),entry('2'),entry('3','location-2')])
    const snapshot = structuredClone(next)
    expect(saleAfterCommit(previous,next)).toEqual({id:'2',locationId:'location-1'})
    expect(next).toEqual(snapshot)
  })
  it('requires a positive completed sale', () => {
    expect(saleAfterCommit(state([]),state([entry('empty','location-1',0)]))).toBeNull()
  })
  it('never duplicates a visit-linked sale through the manual-sale fallback', () => {
    const visit = completed('visit')
    const previous = { ...state([]), visitors:[scheduled(visit.id)] }
    const next = { ...state([linkedSale(visit)]), visitors:[visit] }
    expect(visitsAfterCommit(previous,next)).toEqual([{ id:visit.id, locationId:visit.locationId, result:visit.result }])
    expect(saleAfterCommit(previous,next)).toBeNull()
  })
  it('keeps the latest selected manual fallback even when the last ledger row belongs to a visit', () => {
    const visit = completed('visit')
    const previous = { ...state([entry('old-manual')]), visitors:[scheduled(visit.id)] }
    const next = { ...state([...previous.entries,entry('manual-first'),entry('manual-last'),linkedSale(visit)]), visitors:[visit] }
    const before = structuredClone(next)
    expect(saleAfterCommit(previous,next)).toEqual({ id:'manual-last', locationId:'location-1' })
    expect(visitsAfterCommit(previous,next).map(item => item.id)).toEqual([visit.id])
    expect(next).toEqual(before)
  })
})
