import { afterEach, describe, expect, it, vi } from 'vitest'
import { GameService } from '../../src/app/game-service'
import { applyAction } from '../../src/game-core/actions'
import { type GameConfig } from '../../src/game-core/game-config'
import { contractRetailConfig as preliminaryRetailConfig } from '../fixtures/retail-contract-config'
import { newGame, validateGameState, type GameState, type Visit } from '../../src/game-core/game-state'
import type { GameRepository } from '../../src/persistence/game-repository'
import { testConfig } from './test-config'

/** These public session methods are the runtime contract from feature 004.
 * Keep the tests typecheckable while their implementation is deliberately red. */
type DebugService = GameService & {
  setTimeScale(value?:unknown, period?:'day'|'night'):void
  addCustomer():Promise<GameState>
  pause():Promise<void>
  resume():Promise<void>
  pauseState:'running'|'pausing'|'paused'|'resuming'
}

function settings():GameConfig {
  const retail = structuredClone(preliminaryRetailConfig)
  retail.time.dayRealSecondsPerHour = 120
  retail.time.nightRealSecondsPerHour = 60
  retail.customersPerDay = { kiosk:0, store:0 }
  retail.visitorVariation = 0
  retail.products.forEach(product => { product.demand = 1; product.priceSensitivity = 0 })
  return { ...testConfig, retail, tradeStart:9, tradeEnd:18, expenses:{ kiosk:[], store:[] } }
}
function prepared(config:GameConfig, minute=600):GameState {
  let state = applyAction(newGame(1000, { initialMinute:510, randomSeed:31 }), { type:'open' }, config)
  state = applyAction(state, { type:'transfer', direction:'in', amount:100 }, config)
  state.hour = minute / 60
  state.minute = minute
  state.location!.products!.forEach(product => { product.lots = [{ quantity:5, price:config.retail!.products.find(item => item.id === product.productId)!.basePrice }] })
  state.visitors = [{ id:'already-planned', locationId:state.location!.id!, day:state.day, minute:900, status:'scheduled' }]
  validateGameState(state, config.retail!.products, config.retail!.markup)
  return state
}
async function opened(config=settings(), initial=prepared(config)) {
  let persisted = structuredClone(initial)
  const save = vi.fn(async (next:GameState, expected:number|null) => {
    expect(expected).toBe(persisted.revision)
    persisted = structuredClone(next)
  })
  const repository:GameRepository = { load:async () => structuredClone(persisted), save }
  const service = new GameService(repository, config) as DebugService
  await service.initialize()
  return { service, save, persisted:() => structuredClone(persisted) }
}

/** Drive the adaptive clock deadline directly; no wall-clock waits, browser,
 * or private service fields. Other timeout tasks remain available to prove
 * that a large clock update yields before its atomic publication. */
function clock(service:GameService) {
  let now = 0, tick:()=>void = () => { throw new Error('Clock deadline not registered') }
  const nativeTimeout=globalThis.setTimeout,nativeClearTimeout=globalThis.clearTimeout
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((handler:TimerHandler,delay?:number,...args:unknown[]) => {
    if(typeof handler==='function'&&handler.name==='clockMinuteDeadline'){
      tick=handler as ()=>void
      return 17
    }
    return nativeTimeout(handler,delay,...args)
  }) as typeof setTimeout)
  vi.spyOn(globalThis, 'clearTimeout').mockImplementation(handle=>{
    if((handle as unknown)!==17)nativeClearTimeout(handle)
  })
  const updates = vi.fn(), errors = vi.fn()
  service.startClock(updates, errors)
  return {
    updates, errors,
    tick(milliseconds:number) { now += milliseconds; tick() },
  }
}
const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0))
const absoluteMinute = (state:GameState) => state.day * 1440 + Math.round(state.hour * 60)
afterEach(() => { vi.restoreAllMocks() })

describe('read-only scene clock projection',()=>{
  it('holds just before arrival until its atomic save accepts the completed snapshot',async()=>{
    const config=settings(),initial=prepared(config)
    let persisted=structuredClone(initial),release!:()=>void,enter!:()=>void,hold=false
    const gate=new Promise<void>(resolve=>{release=resolve}),entered=new Promise<void>(resolve=>{enter=resolve})
    const service=new GameService({load:async()=>structuredClone(persisted),save:async next=>{
      if(hold){enter();await gate}
      persisted=structuredClone(next)
    }},config)
    await service.initialize()
    const pending=await service.addCustomer()
    service.setTimeScale(60)
    const session=clock(service)
    hold=true;session.tick(1000)
    await entered
    expect(service.sceneMinute()).toBe(600.999)
    expect(service.state).toEqual(pending);expect(persisted).toEqual(pending)
    release();await settle()
    expect(service.state!.minute).toBe(601)
    expect(service.sceneMinute()).toBe(601)
    expect(session.updates).toHaveBeenCalledTimes(1)
    service.stopClock()
  })

  it('shares fractional time, pause and speed without changing saved economics',async()=>{
    const {service,save,persisted}=await opened(),before=structuredClone(service.state!)
    let now=0
    vi.spyOn(Date,'now').mockImplementation(()=>now)
    service.startClock(()=>{},()=>{})
    expect(service.sceneMinute()).toBe(600)
    now=500
    expect(service.sceneMinute()).toBe(600.25)
    expect(service.state).toEqual(before);expect(persisted()).toEqual(before);expect(save).not.toHaveBeenCalled()
    await service.pause()
    now=60000
    expect(service.sceneMinute()).toBe(600.25)
    service.setTimeScale(60)
    expect(service.sceneMinute()).toBe(600.25)
    await service.resume()
    now+=500
    expect(service.sceneMinute()).toBe(600.75)
    expect(service.state).toEqual(before);expect(save).not.toHaveBeenCalled()
    service.stopClock()
  })
})

describe('отладочная скорость — сессионный множитель игрового времени', () => {
  it.each([{ period:'day' as const, minute:600 }, { period:'night' as const, minute:1200 }])('1 означает реальное время для $period, 1.5 — игровой час за сорок минут', async ({ period, minute }) => {
    const config = settings(), { service, save } = await opened(config, prepared(config, minute))
    const before = structuredClone(service.state)
    service.setTimeScale(1, period)
    expect(service.state).toEqual(before)
    expect(save).not.toHaveBeenCalled()
    const session = clock(service)
    session.tick(60_000)
    await settle()
    expect(absoluteMinute(service.state!)).toBe(minute + 1)
    service.setTimeScale(1.5, period)
    session.tick(40_000)
    await settle()
    expect(absoluteMinute(service.state!)).toBe(minute + 2)
    expect(session.errors).not.toHaveBeenCalled()
    expect(session.updates).toHaveBeenCalledTimes(2)
    service.stopClock()
  })

  it.each([undefined, null, '60', {}, false])('нечисловое %j восстанавливает только выбранный дневной период', async value => {
    const config = settings(), day = await opened(config, prepared(config, 600))
    day.service.setTimeScale(60)
    day.service.setTimeScale(value, 'day')
    const dayClock = clock(day.service)
    dayClock.tick(1000)
    await settle()
    expect(absoluteMinute(day.service.state!)).toBe(600)
    dayClock.tick(1000)
    await settle()
    expect(absoluteMinute(day.service.state!)).toBe(601)
    day.service.stopClock()
    vi.restoreAllMocks()

    const night = await opened(config, prepared(config, 1200))
    night.service.setTimeScale(60)
    night.service.setTimeScale(value, 'day')
    const nightClock = clock(night.service)
    nightClock.tick(1000)
    await settle()
    expect(absoluteMinute(night.service.state!)).toBe(1201)
    night.service.stopClock()
  })

  it('без периода изменяет обе скорости; без обоих аргументов возвращает разные исходные скорости', async () => {
    for (const [minute, defaultMilliseconds] of [[600, 2000], [1200, 1000]]) {
      const config = settings(), { service, save } = await opened(config, prepared(config, minute!))
      const before = structuredClone(service.state)
      service.setTimeScale(60)
      service.setTimeScale()
      expect(service.state).toEqual(before)
      expect(save).not.toHaveBeenCalled()
      const session = clock(service)
      session.tick(defaultMilliseconds!)
      await settle()
      expect(absoluteMinute(service.state!)).toBe(minute! + 1)
      service.stopClock()
      vi.restoreAllMocks()
    }
  })

  it('ночной override не меняет дневной и не переписывает исходную конфигурацию', async () => {
    const config = settings(), configBefore = structuredClone(config)
    const { service } = await opened(config)
    service.setTimeScale(1.5, 'night')
    const session = clock(service)
    session.tick(2000)
    await settle()
    expect(absoluteMinute(service.state!)).toBe(601)
    expect(config).toEqual(configBefore)
    service.stopClock()
  })

  it('граница дня и ночи использует независимые множители в одном обновлении часов', async () => {
    const config = settings(), { service } = await opened(config, prepared(config, 1079))
    service.setTimeScale(60, 'day')
    service.setTimeScale(120, 'night')
    const session = clock(service)
    session.tick(2000)
    await settle()
    expect(absoluteMinute(service.state!)).toBe(1082)
    expect(session.errors).not.toHaveBeenCalled()
    expect(session.updates).toHaveBeenCalledTimes(1)
    service.stopClock()
  })

  it.each([0, -1, NaN, Infinity, -Infinity])('ошибочное число %s не меняет уже установленную скорость, состояние и хранилище', async value => {
    const { service, save } = await opened()
    service.setTimeScale(60)
    const before = structuredClone(service.state)
    expect(() => service.setTimeScale(value)).toThrow()
    expect(service.state).toEqual(before)
    expect(save).not.toHaveBeenCalled()
    const session = clock(service)
    session.tick(1000)
    await settle()
    expect(absoluteMinute(service.state!)).toBe(601)
    service.stopClock()
  })

  it('недопустимый период отклоняется без изменения скоростей', async () => {
    const { service, save } = await opened()
    service.setTimeScale(60)
    expect(() => service.setTimeScale(1.5, 'dawn' as 'day')).toThrow()
    expect(save).not.toHaveBeenCalled()
    const session = clock(service)
    session.tick(1000)
    await settle()
    expect(absoluteMinute(service.state!)).toBe(601)
    service.stopClock()
  })

  it('смена скорости не переоценивает уже прошедшее реальное время по новому множителю', async () => {
    const { service } = await opened()
    service.setTimeScale(1)
    const session = clock(service)
    session.tick(30_000)
    await settle()
    expect(absoluteMinute(service.state!)).toBe(600)
    service.setTimeScale(2)
    session.tick(15_000)
    await settle()
    expect(absoluteMinute(service.state!)).toBe(601)
    expect(session.errors).not.toHaveBeenCalled()
    service.stopClock()
  })

  it('установки скоростей не возобновляют паузу и не догоняют время паузы', async () => {
    const { service, save } = await opened()
    const session = clock(service)
    await service.pause()
    const before = structuredClone(service.state)
    service.setTimeScale(60)
    service.setTimeScale(undefined, 'night')
    session.tick(3_600_000)
    await settle()
    expect(service.pauseState).toBe('paused')
    expect(service.state).toEqual(before)
    expect(save).not.toHaveBeenCalled()
    await service.resume()
    session.tick(1000)
    await settle()
    expect(absoluteMinute(service.state!)).toBe(601)
    service.stopClock()
  })

  it.each([
    { label:'59 секунд + 1 секунда', chunks:[59_000, 1000] },
    { label:'59999 миллисекунд + 1 миллисекунда', chunks:[59_999, 1] },
    { label:'отдельные секундные ticks и последняя миллисекунда', chunks:[...Array<number>(59).fill(1000), 999, 1] },
  ])('после pause/resume точная минута не наступает раньше и не теряется: $label', async ({ chunks }) => {
    const { service, save, persisted } = await opened()
    service.setTimeScale(1)
    const session = clock(service)
    await service.pause()
    session.tick(3_600_000)
    await service.resume()
    expect(absoluteMinute(service.state!)).toBe(600)
    expect(save).not.toHaveBeenCalled()
    try {
      for (let completed = 0; completed < 3; completed++) {
        for (const milliseconds of chunks.slice(0, -1)) {
          session.tick(milliseconds)
          await settle()
          expect(absoluteMinute(service.state!)).toBe(600 + completed)
          expect(session.updates).toHaveBeenCalledTimes(completed)
          expect(save).toHaveBeenCalledTimes(completed)
          expect(persisted()).toEqual(service.state)
        }
        session.tick(chunks.at(-1)!)
        await settle()
        expect(absoluteMinute(service.state!)).toBe(601 + completed)
        expect(session.updates).toHaveBeenCalledTimes(completed + 1)
        expect(save).toHaveBeenCalledTimes(completed + 1)
        expect(persisted()).toEqual(service.state)
      }
      expect(session.errors).not.toHaveBeenCalled()
    } finally {
      service.stopClock()
    }
  })

  it('скорость не сохраняется в прогрессе и после reload используются конфигурационные значения', async () => {
    const config = settings(), first = await opened(config)
    first.service.setTimeScale(60)
    await first.service.dispatch({ type:'transfer', direction:'in', amount:1 })
    const next = await opened(config, JSON.parse(JSON.stringify(first.persisted())) as GameState)
    const session = clock(next.service)
    session.tick(1000)
    await settle()
    expect(absoluteMinute(next.service.state!)).toBe(600)
    session.tick(1000)
    await settle()
    expect(absoluteMinute(next.service.state!)).toBe(601)
    next.service.stopClock()
  })

  it('высокий множитель уступает event loop и проводит полный timeline без потери событий', async () => {
    const config = settings(), initial = prepared(config)
    config.expenses = { kiosk:[{ name:'Содержание', description:'', periodDays:1, amount:2 }], store:[] }
    const { service, persisted } = await opened(config, initial)
    service.setTimeScale(86_400)
    const session = clock(service), order:string[] = []
    const timer = new Promise<void>(resolve => setTimeout(() => { order.push('timer'); resolve() }, 0))
    const published = new Promise<void>((resolve, reject) => {
      session.updates.mockImplementation(() => { order.push('published'); resolve() })
      session.errors.mockImplementation(reject)
    })
    session.tick(1000)
    let deadline:ReturnType<typeof setTimeout>|undefined
    try {
      await Promise.race([published, new Promise<never>((_, reject) => { deadline = setTimeout(() => reject(new Error('Clock не завершил ограниченный timeline')), 3000) })])
      await timer
      const expected = applyAction(initial, { type:'advance-time', minutes:1440 }, config)
      expect(service.state).toEqual(expected)
      expect(persisted()).toEqual(expected)
      expect(order.indexOf('timer')).toBeLessThan(order.indexOf('published'))
      expect(session.updates).toHaveBeenCalledTimes(1)
    } finally {
      clearTimeout(deadline)
      service.stopClock()
    }
  })

  it('пауза во время длинного cooperative clock отменяет вычисление до первой записи', async () => {
    const config = settings(), initial = prepared(config), { service, save, persisted } = await opened(config, initial)
    const before = structuredClone(service.state)
    service.setTimeScale(86_400 * 30)
    const session = clock(service)
    let pauseEntered = false, deadline:ReturnType<typeof setTimeout>|undefined
    const paused = new Promise<void>((resolve, reject) => {
      setTimeout(() => {
        pauseEntered = true
        void service.pause().then(resolve, reject)
      }, 0)
    })
    session.tick(1000)
    try {
      await Promise.race([paused, new Promise<never>((_, reject) => { deadline = setTimeout(() => reject(new Error('Пауза не получила управление во время clock')), 3000) })])
      expect(pauseEntered).toBe(true)
      expect(service.pauseState).toBe('paused')
      expect(save).not.toHaveBeenCalled()
      expect(service.state).toEqual(before)
      expect(persisted()).toEqual(initial)
      expect(session.updates).not.toHaveBeenCalled()
      expect(session.errors).not.toHaveBeenCalled()
    } finally {
      clearTimeout(deadline)
      service.stopClock()
    }
  })

  it('ошибка reset сохраняет обе скорости, а успешный reset возвращает независимые defaults', async () => {
    const config = settings(), initial = prepared(config)
    let persisted = structuredClone(initial), rejectReset = true
    const save = vi.fn(async (next:GameState, expected:number|null) => {
      expect(expected).toBe(persisted.revision)
      persisted = structuredClone(next)
    })
    const reset = vi.fn(async (next:GameState, expected:number) => {
      expect(expected).toBe(persisted.revision)
      if (rejectReset) throw new Error('Сброс не записан')
      persisted = structuredClone(next)
    })
    const service = new GameService({ load:async () => structuredClone(persisted), save, reset }, config) as DebugService
    await service.initialize()
    service.setTimeScale(60, 'day')
    service.setTimeScale(120, 'night')
    const session = clock(service)
    await service.pause()
    const before = structuredClone(service.state)
    await expect(service.reset()).rejects.toThrow('Сброс не записан')
    expect(service.pauseState).toBe('paused')
    expect(service.state).toEqual(before)
    expect(persisted).toEqual(initial)
    expect(save).not.toHaveBeenCalled()

    await service.resume()
    session.tick(1000)
    await settle()
    expect(absoluteMinute(service.state!)).toBe(601)
    await service.dispatch({ type:'advance-to', day:0, minute:1200 })
    session.tick(1000)
    await settle()
    expect(absoluteMinute(service.state!)).toBe(1202)

    await service.pause()
    rejectReset = false
    const restarted = await service.reset()
    expect(service.pauseState).toBe('paused')
    expect(restarted.entries).toEqual([])
    expect(absoluteMinute(restarted)).toBe(config.retail!.time.initialMinute)
    expect(persisted).toEqual(restarted)
    await service.resume()
    session.tick(1000)
    await settle()
    // Initial 08:30 is night: default 60 real seconds/hour = one minute/second.
    expect(absoluteMinute(service.state!)).toBe(511)
    await service.dispatch({ type:'advance-to', day:0, minute:600 })
    session.tick(2000)
    await settle()
    // Day default 120 real seconds/hour is slower than the discarded override.
    expect(absoluteMinute(service.state!)).toBe(601)
    expect(session.errors).not.toHaveBeenCalled()
    expect(reset).toHaveBeenCalledTimes(2)
    service.stopClock()
  })

  it('максимальный конечный множитель быстро отвергает непредставимый срок и оставляет clock управляемым', async () => {
    const { service, save, persisted } = await opened(), before = structuredClone(service.state!)
    service.setTimeScale(Number.MAX_VALUE)
    const session = clock(service)
    const heartbeat = new Promise<void>(resolve => setTimeout(resolve, 0))
    const rejected = new Promise<unknown>(resolve => { session.errors.mockImplementation(resolve) })
    let deadline:ReturnType<typeof setTimeout>|undefined
    session.tick(1000)
    try {
      const error = await Promise.race([rejected, new Promise<never>((_, reject) => { deadline = setTimeout(() => reject(new Error('Расчёт огромного множителя не уступил управление')), 3000) })])
      await heartbeat
      expect(error).toBeInstanceOf(Error)
      expect(String(error)).toMatch(/безопасн|диапазон/i)
      expect(session.errors).toHaveBeenCalledTimes(1)
      expect(session.updates).not.toHaveBeenCalled()
      expect(save).not.toHaveBeenCalled()
      expect(service.state).toEqual(before)
      expect(persisted()).toEqual(before)

      service.setTimeScale(60)
      service.startClock(session.updates, session.errors)
      session.tick(1000)
      await settle()
      expect(absoluteMinute(service.state!)).toBe(absoluteMinute(before) + 1)
      expect(session.updates).toHaveBeenCalledTimes(1)
      expect(session.errors).toHaveBeenCalledTimes(1)
      expect(save).toHaveBeenCalledTimes(1)
      expect(persisted()).toEqual(service.state)
    } finally {
      clearTimeout(deadline)
      service.stopClock()
    }
  })
})

function addedVisits(before:GameState, after:GameState):Visit[] {
  const ids = new Set(before.visitors!.map(visit => visit.id))
  return after.visitors!.filter(visit => !ids.has(visit.id))
}
function ordinaryVisit(initial:GameState, config:GameConfig) {
  const previous = structuredClone(initial), minute = Math.round(initial.hour * 60)+1
  previous.visitors!.push({ id:'ordinary-comparison', locationId:previous.location!.id!, day:previous.day, minute, status:'scheduled' })
  return applyAction(previous, { type:'advance-time', minutes:1 }, config)
}

describe('случайный отладочный покупатель — обычный визит в текущую минуту', () => {
  it('до загрузки игры отклоняет вызов без записи', async () => {
    const save = vi.fn(async () => undefined)
    const service = new GameService({ load:async () => null, save }, settings()) as DebugService
    await expect(service.addCustomer()).rejects.toThrow()
    expect(service.state).toBeNull()
    expect(save).not.toHaveBeenCalled()
  })

  it('сохраняет намерение и немедленный подход без изменения кассы, остатков и журнала; закрывает по прибытию', async () => {
    const config=settings(),initial=prepared(config),{service,persisted}=await opened(config,initial)
    const before=structuredClone(service.state!),next=await service.addCustomer(),visits=addedVisits(before,next)
    expect(visits).toHaveLength(1)
    expect(visits[0]).toMatchObject({locationId:before.selectedLocationId,day:before.day,immediate:true,status:'scheduled'})
    expect(visits[0]!.result).toBeUndefined()
    expect(next.randomState).toBe(ordinaryVisit(before,config).randomState)
    expect(next.location).toEqual(before.location)
    expect(next.entries).toEqual(before.entries)
    expect(persisted()).toEqual(next)
    expect([next.day,next.hour,next.minute]).toEqual([before.day,before.hour,before.minute])
    const arrived=await service.dispatch({type:'advance-time',minutes:1}),expected=ordinaryVisit(before,config)
    const visit=arrived.visitors!.find(v=>v.id===visits[0]!.id)!
    expect(visit.result!.items).toEqual(expected.visitors!.find(v=>v.id==='ordinary-comparison')!.result!.items)
    expect(arrived.location).toEqual(expected.location)
    expect(arrived.randomState).toBe(expected.randomState)
    expect(visit.result!.entryIds).toEqual(arrived.entries.filter(entry=>entry.visitId===visit.id).map(entry=>entry.id))
    expect(initial).toEqual(before)
  })

  it('два подходящих покупателя после reload делят последние остатки только один раз', async () => {
    const config=settings(),initial=prepared(config)
    initial.location!.products!.forEach(product=>{product.lots=[{quantity:1,price:5}]})
    const {service,persisted}=await opened(config,initial),before=structuredClone(service.state!)
    const [first,second]=await Promise.all([service.addCustomer(),service.addCustomer()])
    const visits=addedVisits(before,second)
    expect(visits).toHaveLength(2)
    expect(visits.every(v=>v.status==='scheduled')).toBe(true)
    expect(new Set(visits.map(v=>v.id)).size).toBe(2)
    expect(second.location).toEqual(before.location)
    expect(first.revision).toBe(before.revision+1)
    const reload=await opened(config,JSON.parse(JSON.stringify(persisted())))
    const arrived=await reload.service.dispatch({type:'advance-time',minutes:1})
    const results=arrived.visitors!.filter(v=>visits.some(p=>p.id===v.id))
    expect(results.map(v=>v.result!.outcome)).toEqual(['purchase','unavailable'])
    expect(arrived.location!.products!.every(p=>p.lots.reduce((sum,lot)=>sum+lot.quantity,0)===0)).toBe(true)
    expect(results[0]!.result!.entryIds).toHaveLength(2)
    const replay=await reload.service.dispatch({type:'advance-time',minutes:1})
    expect(replay.entries).toEqual(arrived.entries)
    expect(replay.location).toEqual(arrived.location)
  })

  it('отказ сохранения прибытия сохраняет подход; повтор закрывает продажу один раз',async()=>{
    const config=settings(),initial=prepared(config)
    let persisted=structuredClone(initial),fail=false
    const service=new GameService({load:async()=>structuredClone(persisted),save:async next=>{
      if(fail)throw new Error('arrival save failed')
      persisted=structuredClone(next)
    }},config)
    await service.initialize()
    const pending=await service.addCustomer(),id=addedVisits(initial,pending)[0]!.id
    fail=true
    await expect(service.dispatch({type:'advance-time',minutes:1})).rejects.toThrow('arrival save failed')
    expect(service.state).toEqual(pending);expect(persisted).toEqual(pending)
    fail=false
    const arrived=await service.dispatch({type:'advance-time',minutes:1})
    expect(arrived.visitors!.find(v=>v.id===id)!.result!.entryIds).toHaveLength(2)
    const replay=await service.dispatch({type:'advance-time',minutes:1})
    expect(replay.entries).toEqual(arrived.entries)
    expect(persisted).toEqual(replay)
  })

  it('смена точки и следующего дня закрывает сохранённый подход в исходной точке без повтора',async()=>{
    const config=settings(),{service}=await opened(config),pending=await service.addCustomer()
    const id=addedVisits(prepared(config),pending)[0]!.id,locationId=pending.selectedLocationId
    const switched=await service.dispatch({type:'open',name:'Другая точка'})
    const arrived=await service.dispatch({type:'next-day'})
    expect(arrived.selectedLocationId).toBe(switched.selectedLocationId)
    expect(arrived.visitors!.find(v=>v.id===id)).toMatchObject({status:'completed',result:{outcome:'purchase'}})
    const sales=arrived.entries.filter(entry=>entry.visitId===id)
    expect(sales).toHaveLength(2)
    expect(sales.every(entry=>entry.locationId===locationId&&entry.day===pending.day&&Math.abs(entry.hour!*60-pending.visitors!.find(v=>v.id===id)!.minute)<1e-8)).toBe(true)
    const next=await service.dispatch({type:'next-day'})
    expect(next.entries.filter(entry=>entry.visitId===id)).toEqual(sales)
  })

  it.each(['unavailable','no-demand'] as const)('результат %s определяется при прибытии без преждевременной продажи', async outcome=>{
    const config=settings(),initial=prepared(config)
    if(outcome==='unavailable')initial.location!.products!.forEach(p=>{p.lots=[]})
    else config.retail!.products.forEach(p=>{p.demand=0})
    const {service,persisted}=await opened(config,initial),before=structuredClone(service.state!)
    const approaching=await service.addCustomer(),id=addedVisits(before,approaching)[0]!.id
    expect(approaching.randomState).toBe(ordinaryVisit(before,config).randomState)
    const next=await service.dispatch({type:'advance-time',minutes:1})
    expect(next.visitors!.find(v=>v.id===id)).toMatchObject({status:'completed',result:{outcome,amount:0,entryIds:[]}})
    expect(next.entries).toEqual(before.entries)
    expect(next.randomState).not.toBe(before.randomState)
    expect(persisted()).toEqual(next)
  })

  it.each([{ name:'до открытия', minute:539 }, { name:'ровно при закрытии', minute:1080 }, { name:'ночью', minute:1200 }])('$name отклоняет визит до изменения RNG, журнала и хранилища', async ({ minute }) => {
    const config = settings(), { service, save, persisted } = await opened(config, prepared(config, minute))
    const before = structuredClone(service.state!)
    await expect(service.addCustomer()).rejects.toThrow()
    expect(service.state).toEqual(before)
    expect(persisted()).toEqual(before)
    expect(save).not.toHaveBeenCalled()
  })

  it('без выбранной точки отклоняет вызов до изменения RNG и состояния', async () => {
    const config = settings(), { service, save } = await opened(config, newGame(1000, { initialMinute:600, randomSeed:31 }))
    const before = structuredClone(service.state)
    await expect(service.addCustomer()).rejects.toThrow()
    expect(service.state).toEqual(before)
    expect(save).not.toHaveBeenCalled()
  })

  it('в паузе отклоняет вызов без изменения RNG, данных и состояния паузы', async () => {
    const { service, save } = await opened()
    await service.pause()
    const before = structuredClone(service.state)
    await expect(service.addCustomer()).rejects.toThrow()
    expect(service.pauseState).toBe('paused')
    expect(service.state).toEqual(before)
    expect(save).not.toHaveBeenCalled()
  })

  it('не публикует результат до atomic save; ошибка записи сохраняет RNG и допускает обычный retry', async () => {
    const config = settings(), initial = prepared(config)
    let persisted = structuredClone(initial), finish!:()=>void, enter!:()=>void, fail = true
    const entered = new Promise<void>(resolve => { enter = resolve })
    const gate = new Promise<void>(resolve => { finish = resolve })
    const save = vi.fn(async (next:GameState, expected:number|null) => {
      expect(expected).toBe(persisted.revision)
      if (fail) { enter(); await gate; throw new Error('Запись отклонена') }
      persisted = structuredClone(next)
    })
    const service = new GameService({ load:async () => structuredClone(persisted), save }, config) as DebugService
    const before = structuredClone(await service.initialize())
    const operation = service.addCustomer()
    const rejection = expect(operation).rejects.toThrow('Запись отклонена')
    await entered
    expect(service.state).toEqual(before)
    expect(persisted).toEqual(before)
    finish()
    await rejection
    expect(service.state).toEqual(before)
    expect(persisted).toEqual(before)
    fail = false
    const next = await service.addCustomer(), expected = ordinaryVisit(before, config)
    expect(addedVisits(before, next)).toHaveLength(1)
    expect(next.randomState).toBe(ordinaryVisit(before,config).randomState)
    expect(addedVisits(before,next)[0]!.status).toBe('scheduled')
    const arrived=await service.dispatch({type:'advance-time',minutes:1})
    expect(arrived.randomState).toBe(expected.randomState)
    expect(persisted).toEqual(arrived)
  })

  it.each([
    { label:'успешная запись визита', failCustomer:false },
    { label:'отказ записи визита', failCustomer:true },
  ])('восстановление после clock error ждёт принятую запись debug-визита: $label', async ({ failCustomer }) => {
    const config = settings(), initial = prepared(config)
    let persisted = structuredClone(initial), saveCount = 0
    let enterSave!:()=>void, finishSave!:()=>void
    const entered = new Promise<void>(resolve => { enterSave = resolve })
    const gate = new Promise<void>(resolve => { finishSave = resolve })
    const events:string[] = []
    const clockError = new Error('Ошибка записи игровых часов'), customerError = new Error('Ошибка записи покупателя')
    const load = vi.fn(async () => { events.push('load'); return structuredClone(persisted) })
    const save = vi.fn(async (next:GameState, expected:number|null) => {
      expect(expected).toBe(persisted.revision)
      saveCount++
      if (saveCount === 1) { events.push('clock:failed'); throw clockError }
      if (saveCount === 2) {
        events.push('customer:pending')
        enterSave()
        await gate
        if (failCustomer) { events.push('customer:failed'); throw customerError }
      }
      persisted = structuredClone(next)
      events.push('customer:saved')
    })
    const service = new GameService({ load, save }, config) as DebugService
    const before = structuredClone(await service.initialize())
    let published = before
    service.setTimeScale(60)
    const session = clock(service)
    session.tick(1000)
    await settle()
    expect(session.errors).toHaveBeenCalledExactlyOnceWith(clockError)
    expect(session.updates).not.toHaveBeenCalled()
    expect(service.state).toEqual(before)
    expect(persisted).toEqual(before)

    const onCustomerCommit = vi.fn((next:GameState) => { published = next })
    const customer = service.addCustomer().then(next => { onCustomerCommit(next); return next })
    // Handle a possible failure immediately, while retaining the exact error.
    const customerOutcome = customer.then(next => ({ next, error:null }), (error:unknown) => ({ next:null, error }))
    await entered
    let recoveryFinished = false
    const recovery = service.initialize().then(next => { recoveryFinished = true; published = next; return next })
    await settle()
    expect(load).toHaveBeenCalledTimes(1)
    expect(recoveryFinished).toBe(false)
    expect(service.state).toEqual(before)
    expect(published).toEqual(before)
    expect(persisted).toEqual(before)
    expect(onCustomerCommit).not.toHaveBeenCalled()

    finishSave()
    const [outcome, recovered] = await Promise.all([customerOutcome, recovery])
    expect(load).toHaveBeenCalledTimes(2)
    expect(service.state).toBe(recovered)
    expect(recovered).toEqual(persisted)
    expect(published).toBe(recovered)
    if (failCustomer) {
      expect(outcome).toEqual({ next:null, error:customerError })
      expect(onCustomerCommit).not.toHaveBeenCalled()
      expect(recovered).toEqual(before)
      expect(events.indexOf('customer:failed')).toBeLessThan(events.lastIndexOf('load'))
      // Rejected work must release the queue. The next accepted visit still
      // starts from the original RNG and is the only one persisted/published.
      const retried = await service.addCustomer()
      onCustomerCommit(retried)
      expect(addedVisits(before, retried)).toHaveLength(1)
      expect(retried.randomState).toBe(ordinaryVisit(before,config).randomState)
      expect(retried.revision).toBe(before.revision + 1)
      expect(published).toBe(retried)
      expect(persisted).toEqual(retried)
    } else {
      expect(outcome.error).toBeNull()
      expect(outcome.next).toEqual(recovered)
      expect(onCustomerCommit).toHaveBeenCalledExactlyOnceWith(outcome.next)
      expect(addedVisits(before, recovered)).toHaveLength(1)
      expect(recovered.revision).toBe(before.revision + 1)
      expect(recovered.randomState).toBe(ordinaryVisit(before,config).randomState)
      expect(events.indexOf('customer:saved')).toBeLessThan(events.lastIndexOf('load'))
    }
    expect(initial).toEqual(before)
    service.stopClock()
  })
})
