import { describe, expect, it } from 'vitest'
import { GameService } from '../../src/app/game-service'
import { applyAction, applyActionCooperatively, type Action } from '../../src/game-core/actions'
import { type GameConfig } from '../../src/game-core/game-config'
import { contractRetailConfig as preliminaryRetailConfig } from '../fixtures/retail-contract-config'
import { newGame, type GameState } from '../../src/game-core/game-state'
import { testConfig } from './test-config'

function settings(): GameConfig {
  return {
    ...testConfig,
    retail: structuredClone(preliminaryRetailConfig),
    expenses: { kiosk: [{ name: 'Содержание', description: '', periodDays: 1, min: 2, max: 4 }], store: [] },
  }
}
function minute(state: GameState, count: number, config: GameConfig): GameState {
  return applyAction(state, { type: 'advance-time', minutes: count }, config)
}
function days(state: GameState, count: number, config: GameConfig): GameState {
  return applyAction(state, { type: 'advance-days', days: count }, config)
}
function absoluteAction(day:number, minute:number):Action {
  return { type:'advance-to', day, minute } as unknown as Action
}
const clockMinute = (state:GameState) => (state as GameState & { minute?:number }).minute
interface VisitResult {
  outcome:'purchase'|'unavailable'|'no-demand'
  items:{ productId:string|null; name:string; requested:number; sold:number; unfulfilled:number; unitPrice:number; amount:number }[]
  amount:number
  entryIds:string[]
}
function visitResult(state:GameState, id:string):VisitResult {
  const visit = state.visitors!.find(item => item.id === id) as NonNullable<GameState['visitors']>[number] & { result?:VisitResult }
  expect(visit, `визит ${id}`).toBeDefined()
  expect(visit.result, `зафиксированный результат ${id}`).toBeDefined()
  return visit.result!
}
function prepared(config: GameConfig): GameState {
  let state = newGame(10000, { initialMinute: 510, randomSeed: 98765 })
  for (let index = 0; index < 2; index++) {
    state = applyAction(state, { type: 'open' }, config)
    state = applyAction(state, { type: 'transfer', direction: 'in', amount: 1000 }, config)
    state.location!.lots = [{ quantity: 50, price: 5 }]
    state.location!.products!.forEach(product => { product.lots = [{ quantity: 30, price: 5 }]; product.futureMarkup = index ? 40 : 20 })
    state = applyAction(state, { type: 'order-products', lines: [{ productId: 'water', quantity: 2 }, { productId: 'juice', quantity: 3 }], arrivalDay: 1 }, config)
    state = applyAction(state, { type: 'configure-auto', enabled: true, hour: 9, minimum: 55 }, config)
  }
  return state
}

/** Command revisions and generated bookkeeping IDs differ with the number of commits;
 * keep every economic field and resolve only those identities and their references. */
function economicSnapshot(state: GameState): unknown {
  const result = structuredClone(state)
  const identities = new Map<string, string>()
  result.entries.forEach((entry,index) => identities.set(entry.id, `entry:${index}`))
  for (const location of result.locations ?? []) {
    location.orders.forEach((order, index) => identities.set(order.id, `order:${location.id}:${index}`))
    location.accruals?.forEach((expense, index) => identities.set(expense.id, `expense:${location.id}:${index}`))
  }
  const json = JSON.stringify(result, (key, value: unknown) => {
    if (key === 'revision') return undefined
    if (typeof value === 'string' && identities.has(value)) return identities.get(value)
    if (key === 'id' && typeof value === 'string') {
      if (identities.has(value)) return identities.get(value)
      if (/^\d{12}-\d{8}$/.test(value)) return undefined
    }
    if (key === 'detail' && typeof value === 'string') {
      let detail = value
      for (const [id, identity] of identities) detail = detail.replace(id, identity)
      return detail
    }
    return value
  })
  return JSON.parse(json) as unknown
}

/** Commits may change ledger ID prefixes; validate real cross-links before
 * replacing only result.entryIds with their position in this state's journal. */
function visitorsWithLedgerReferences(state:GameState) {
  const entries = new Map(state.entries.map((entry,index) => [entry.id, { entry, index }]))
  expect(entries.size).toBe(state.entries.length)
  return state.visitors?.map(visit => {
    const copy = structuredClone(visit)
    if (!copy.result) return copy
    expect(copy.result.entryIds).toEqual(state.entries.filter(entry => entry.visitId === visit.id).map(entry => entry.id))
    copy.result.entryIds = copy.result.entryIds.map(id => {
      const linked = entries.get(id)
      expect(linked, `существующая запись ${id} визита ${visit.id}`).toBeDefined()
      expect(linked!.entry).toMatchObject({ kind:'Продажа', visitId:visit.id, locationId:visit.locationId, day:visit.day })
      expect(linked!.entry.hour).toBe(visit.minute / 60)
      return `entry:${linked!.index}`
    })
    return copy
  })
}

describe('единая временная шкала', () => {
  it('commit hook вызывается один раз непосредственно перед save, публикация ждёт save и не отменяется после его начала', async () => {
    const config = settings()
    let persisted = prepared(config)
    const events:string[] = []
    let enterSave!:()=>void, finishSave!:()=>void
    const entered = new Promise<void>(resolve => { enterSave = resolve })
    const gate = new Promise<void>(resolve => { finishSave = resolve })
    const service = new GameService({
      load:async () => structuredClone(persisted),
      save:async (next, expected) => {
        events.push('save:start')
        expect(expected).toBe(persisted.revision)
        enterSave()
        await gate
        persisted = structuredClone(next)
        events.push('save:resolved')
      },
    }, config)
    const before = structuredClone(await service.initialize())
    const storedBefore = structuredClone(persisted)
    const controller = new AbortController()
    let hooks = 0
    const operation = service.dispatch(absoluteAction(2, 870), controller.signal, () => {
      hooks++
      events.push('hook')
      void Promise.resolve().then(() => { events.push('hook:microtask') })
    })
    await entered
    expect(hooks).toBe(1)
    expect(events.slice(0, 3)).toEqual(['hook','save:start','hook:microtask'])
    expect(service.state).toEqual(before)
    expect(persisted).toEqual(storedBefore)
    controller.abort()
    finishSave()
    const result = await operation
    expect(hooks).toBe(1)
    expect(events).toEqual(['hook','save:start','hook:microtask','save:resolved'])
    expect(result).toEqual(applyAction(before, absoluteAction(2, 870), config))
    expect(service.state).toEqual(result)
    expect(persisted).toEqual(result)
  })

  it.each(['pre-abort','result-validation'] as const)('commit hook и save не вызываются при %s', async failure => {
    const config = settings()
    let persisted = prepared(config), writes = 0, hooks = 0
    const service = new GameService({
      load:async () => structuredClone(persisted),
      save:async next => { writes++; persisted = structuredClone(next) },
    }, config)
    await service.initialize()
    const storedBefore = structuredClone(persisted)
    const controller = new AbortController()
    if (failure === 'pre-abort') controller.abort()
    else {
      // Corrupt only the in-memory input so the service's post-action state
      // validator fails; the repository still contains its valid snapshot.
      service.state!.owner = NaN
    }
    const before = structuredClone(service.state)
    await expect(service.dispatch(absoluteAction(0, 511), controller.signal, () => { hooks++ })).rejects.toThrow()
    expect(hooks).toBe(0)
    expect(writes).toBe(0)
    expect(service.state).toEqual(before)
    expect(persisted).toEqual(storedBefore)
  })

  it('ошибка save после commit hook не публикует результат; повтор использует прежнюю ревизию и вызывает hook один раз', async () => {
    const config = settings()
    let persisted = prepared(config), attempts = 0, hooks = 0
    const service = new GameService({
      load:async () => structuredClone(persisted),
      save:async (next, expected) => {
        attempts++
        expect(expected).toBe(persisted.revision)
        if (attempts === 1) throw new Error('Не удалось сохранить игру')
        persisted = structuredClone(next)
      },
    }, config)
    const before = structuredClone(await service.initialize()), storedBefore = structuredClone(persisted)
    const hook = () => { hooks++ }
    await expect(service.dispatch(absoluteAction(0, 511), undefined, hook)).rejects.toThrow('Не удалось сохранить игру')
    expect([hooks, attempts]).toEqual([1,1])
    expect(service.state).toEqual(before)
    expect(persisted).toEqual(storedBefore)
    const recovered = await service.dispatch(absoluteAction(0, 511), undefined, hook)
    expect([hooks, attempts]).toEqual([2,2])
    expect(recovered.revision).toBe(before.revision + 1)
    expect(clockMinute(recovered)).toBe(511)
    expect(service.state).toEqual(recovered)
    expect(persisted).toEqual(recovered)
  })

  it.each(['throw','abort'] as const)('commit hook %s перед началом save сохраняет прежнее состояние и не вызывает repository.save', async failure => {
    const config = settings()
    let persisted = prepared(config), hooks = 0, writes = 0
    const service = new GameService({
      load:async () => structuredClone(persisted),
      save:async next => { writes++; persisted = structuredClone(next) },
    }, config)
    const before = structuredClone(await service.initialize()), storedBefore = structuredClone(persisted)
    const controller = new AbortController()
    const operation = service.dispatch(absoluteAction(0, 511), controller.signal, () => {
      hooks++
      if (failure === 'throw') throw new Error('Ошибка callback')
      controller.abort()
    })
    if (failure === 'abort') await expect(operation).rejects.toMatchObject({ name:'AbortError' })
    else await expect(operation).rejects.toThrow('Ошибка callback')
    expect([hooks, writes]).toEqual([1,0])
    expect(service.state).toEqual(before)
    expect(persisted).toEqual(storedBefore)
  })

  it('абсолютная цель выбирает произвольный будущий момент, включая день0 и переход суток', () => {
    const config = settings(), initial = prepared(config), before = structuredClone(initial)
    expect(clockMinute(initial)).toBe(510)
    const today = applyAction(initial, absoluteAction(0, 541), config)
    expect([today.day, clockMinute(today), today.hour]).toEqual([0, 541, 541 / 60])
    expect(economicSnapshot(today)).toEqual(economicSnapshot(minute(initial, 31, config)))
    const future = applyAction(initial, absoluteAction(2, 870), config)
    expect([future.day, clockMinute(future), future.hour]).toEqual([2, 870, 14.5])
    expect(economicSnapshot(future)).toEqual(economicSnapshot(minute(initial, 3240, config)))
    expect(initial).toEqual(before)
    const midnight = applyAction(newGame(1000, { initialMinute:1439, randomSeed:1 }), absoluteAction(1, 0), config)
    expect([midnight.day, clockMinute(midnight), midnight.hour, midnight.eventCursor]).toEqual([1, 0, 0, 1440])
  })

  it.each([
    { day:0, minute:510 }, { day:0, minute:509 }, { day:-1, minute:600 },
    { day:0.5, minute:600 }, { day:NaN, minute:600 }, { day:1, minute:-1 },
    { day:1, minute:1440 }, { day:1, minute:540.5 }, { day:1, minute:Infinity },
    { day:Number.MAX_SAFE_INTEGER, minute:0 },
  ])('абсолютная неверная/небудущая цель $day:$minute отклоняется без ревизии и частичных событий', target => {
    const config = settings(), initial = prepared(config), before = structuredClone(initial)
    expect(() => applyAction(initial, absoluteAction(target.day, target.minute), config)).toThrow()
    expect(initial).toEqual(before)
  })

  it('одноминутные визиты разных точек сохраняют purchase/unavailable и точную связь с продажами', () => {
    const config = settings()
    config.expenses = { kiosk:[], store:[] }
    config.retail!.customersPerDay = { kiosk:0, store:0 }
    config.retail!.products.forEach((product,index) => { product.demand = index === 0 ? 1 : 0; product.priceSensitivity = 0 })
    let initial = newGame(1000, { initialMinute:510, randomSeed:1 })
    for (let index = 0; index < 2; index++) {
      initial = applyAction(initial, { type:'open' }, config)
      initial = applyAction(initial, { type:'transfer', direction:'in', amount:100 }, config)
      initial.location!.products![0]!.lots = [{ quantity:1, price:5 }]
      initial.location!.products![0]!.futureMarkup = 0
    }
    initial = minute(initial, 30, config)
    initial = applyAction(initial, { type:'select-location', id:'location-1' }, config)
    initial.visitors = [
      { id:'b', locationId:'location-1', day:0, minute:541, status:'scheduled' },
      { id:'c', locationId:'location-2', day:0, minute:541, status:'scheduled' },
      { id:'a', locationId:'location-1', day:0, minute:541, status:'scheduled' },
      { id:'future', locationId:'location-1', day:0, minute:542, status:'scheduled' },
    ]
    const before = structuredClone(initial)
    const completed = minute(initial, 1, config)
    expect(initial).toEqual(before)
    expect(completed.selectedLocationId).toBe('location-1')
    for (const id of ['a','b','c']) expect(completed.visitors!.find(visit => visit.id === id)).toMatchObject({ day:0, minute:541, status:'completed' })
    expect(visitResult(completed, 'a')).toMatchObject({ outcome:'purchase', amount:5, items:[{ productId:'water', name:'Вода', requested:1, sold:1, unfulfilled:0, unitPrice:5, amount:5 }] })
    expect(visitResult(completed, 'b')).toEqual({ outcome:'unavailable', amount:0, entryIds:[], items:[{ productId:'water', name:'Вода', requested:1, sold:0, unfulfilled:1, unitPrice:5, amount:0 }] })
    expect(visitResult(completed, 'c')).toMatchObject({ outcome:'purchase', amount:5 })
    expect(completed.locations!.map(location => location.cash)).toEqual([105,105])
    expect(completed.locations![0]!.products![0]!.demand).toContainEqual({ day:0, sold:1, unfulfilled:1 })
    expect(completed.locations!.map(location => location.popularity)).toEqual(before.locations!.map(location => location.popularity))
    const sales = completed.entries.slice(initial.entries.length)
    expect(sales).toHaveLength(2)
    for (const id of ['a','c']) {
      const entries = sales.filter(entry => (entry as typeof entry & { visitId?:string }).visitId === id)
      expect(entries).toHaveLength(1)
      expect(visitResult(completed, id).entryIds).toEqual(entries.map(entry => entry.id))
      expect(entries[0]!.locationId).toBe(id === 'a' ? 'location-1' : 'location-2')
    }
    expect((completed.visitors!.find(visit => visit.id === 'future') as { result?:VisitResult }).result).toBeUndefined()
    const reloaded = minute(JSON.parse(JSON.stringify(completed)) as GameState, 0, config)
    expect(reloaded.entries).toEqual(completed.entries)
    expect(reloaded.visitors).toEqual(completed.visitors)
    expect(clockMinute(reloaded)).toBe(541)
  })

  it('частичная покупка остаётся purchase, no-demand не придумывает товары, legacy completed не replay', () => {
    const config = settings()
    config.retail!.customersPerDay = { kiosk:0, store:0 }
    config.retail!.maxUnitsPerProduct = 3
    config.retail!.products.forEach((product,index) => { product.demand = index === 0 ? 1 : 0; product.priceSensitivity = 0 })
    let initial = applyAction(newGame(1000, { initialMinute:510, randomSeed:1 }), { type:'open' }, config)
    initial.location!.products![0]!.lots = [{ quantity:1, price:5 }]
    initial.location!.products![0]!.futureMarkup = 0
    initial = minute(initial, 30, config)
    initial.randomState = 1
    initial.visitors = [{ id:'partial', locationId:initial.location!.id!, day:0, minute:541, status:'scheduled' }]
    const partial = minute(initial, 1, config)
    expect(visitResult(partial, 'partial')).toMatchObject({ outcome:'purchase', amount:5, items:[{ requested:2, sold:1, unfulfilled:1, amount:5 }] })
    const quiet = structuredClone(initial)
    config.retail!.products.forEach(product => { product.demand = 0 })
    quiet.visitors = [{ id:'quiet', locationId:quiet.location!.id!, day:0, minute:541, status:'scheduled' }, { id:'legacy-completed', locationId:quiet.location!.id!, day:0, minute:540, status:'completed' }]
    const beforeEntries = structuredClone(quiet.entries)
    const noDemand = minute(quiet, 1, config)
    expect(visitResult(noDemand, 'quiet')).toEqual({ outcome:'no-demand', items:[], amount:0, entryIds:[] })
    expect(noDemand.entries).toEqual(beforeEntries)
    expect((noDemand.visitors!.find(visit => visit.id === 'legacy-completed') as { result?:VisitResult }).result).toBeUndefined()
  })

  it('абсолютная кооперативная перемотка уступает event loop, совпадает с sync и отменяется до публикации', async () => {
    const config = settings(), initial = prepared(config), before = structuredClone(initial)
    const action = absoluteAction(2, 870), events:string[] = []
    const timer = new Promise<void>(resolve => setTimeout(() => { events.push('timer'); resolve() }, 0))
    const result = await applyActionCooperatively(initial, action, config)
    events.push('complete'); await timer
    expect(events).toEqual(['timer','complete'])
    expect(result).toEqual(applyAction(initial, action, config))
    expect(initial).toEqual(before)
    const controller = new AbortController()
    const abort = setTimeout(() => controller.abort(), 0)
    try { await expect(applyActionCooperatively(initial, absoluteAction(30, 510), config, controller.signal)).rejects.toMatchObject({ name:'AbortError' }) }
    finally { clearTimeout(abort) }
    expect(initial).toEqual(before)
  })

  it('даёт одинаковую экономику и журнал при минутных тиках и двухдневной перемотке', () => {
    const config = settings(), initial = prepared(config)
    let ticking = structuredClone(initial)
    for (let index = 0; index < 2880; index++) ticking = minute(ticking, 1, config)
    const skipped = days(initial, 2, config)
    expect([skipped.day, skipped.hour]).toEqual([2, 8.5])
    expect(economicSnapshot(skipped)).toEqual(economicSnapshot(ticking))
    expect(skipped.selectedLocationId).toBe(initial.selectedLocationId)
    expect(skipped.location?.id).toBe(initial.location?.id)
    expect(skipped.entries.filter(entry => entry.kind === 'Продажа').length).toBeGreaterThan(0)
    expect(skipped.entries.filter(entry => entry.kind === 'Начисление')).toHaveLength(4)
    expect(skipped.locations!.every(location => location.cash >= location.reserved && location.products!.every(product => product.lots.every(lot => lot.quantity >= 0)))).toBe(true)
  })

  it('сохраняет RNG, визиты, курсор и учёт после JSON-восстановления в середине дня', () => {
    const config = settings(), initial = prepared(config)
    const uninterrupted = minute(initial, 2880, config)
    const halfway = minute(initial, 257, config)
    const restored = JSON.parse(JSON.stringify(halfway)) as GameState
    let resumed = restored
    for (const step of [1, 13, 61, 509, 997, 1042]) resumed = minute(resumed, step, config)
    expect([resumed.day, resumed.hour]).toEqual([2, 8.5])
    expect(economicSnapshot(resumed)).toEqual(economicSnapshot(uninterrupted))
    expect(resumed.visitors!.map(visit => visit.id)).toEqual(uninterrupted.visitors!.map(visit => visit.id))
    expect(visitorsWithLedgerReferences(resumed)).toEqual(visitorsWithLedgerReferences(uninterrupted))
    expect(resumed.randomState).toBe(uninterrupted.randomState)
    expect(resumed.eventCursor).toBe(uninterrupted.eventCursor)
  })

  it('применяет будущую наценку и принимает поставку ровно на ближайшем открытии', () => {
    const config = settings()
    let state = applyAction(newGame(1000, { initialMinute: 510, randomSeed: 11 }), { type: 'open' }, config)
    state = applyAction(state, { type: 'transfer', direction: 'in', amount: 100 }, config)
    state = applyAction(state, { type: 'order-products', lines: [{ productId: 'water', quantity: 3 }], arrivalDay: 1 }, config)
    state = applyAction(state, { type: 'set-markup', productId: 'water', markup: 80 }, config)
    const beforeFirstOpening = minute(state, 29, config)
    expect(beforeFirstOpening.location!.products![0]).toMatchObject({ currentMarkup: 30, futureMarkup: 80 })
    const firstOpening = minute(beforeFirstOpening, 1, config)
    expect(firstOpening.location!.products![0]).toMatchObject({ currentMarkup: 80, futureMarkup: 80 })
    state = applyAction(firstOpening, { type: 'set-markup', productId: 'water', markup: 20 }, config)
    const beforeDelivery = minute(state, 1439, config)
    expect([beforeDelivery.day, beforeDelivery.hour]).toEqual([1, 539 / 60])
    expect(beforeDelivery.location!.products![0]!.currentMarkup).toBe(80)
    expect(beforeDelivery.location!.orders[0]!.status).toBe('planned')
    expect(beforeDelivery.location!.reserved).toBe(15)
    const opening = minute(beforeDelivery, 1, config)
    expect(opening.location!.products![0]).toMatchObject({ currentMarkup: 20, futureMarkup: 20 })
    expect(opening.location!.orders[0]!.status).toBe('delivered')
    expect(opening.location!.reserved).toBe(0)
    const delivery = opening.entries.filter(entry => entry.kind === 'Поставка')
    expect(delivery).toMatchObject([{ day: 1, hour: 9, productId: 'water', quantity: 3, cashDelta: -15 }])
    const reloaded = minute(JSON.parse(JSON.stringify(opening)) as GameState, 1, config)
    expect(reloaded.entries.filter(entry => entry.kind === 'Поставка')).toEqual(delivery)
    expect(reloaded.location!.reserved).toBe(0)
  })

  it('обрабатывает закрытие ровно один раз после восстановления на границе', () => {
    const config = settings(), initial = prepared(config)
    const before = minute(initial, 569, config)
    expect(before.entries.filter(entry => entry.kind === 'Начисление')).toEqual([])
    const closed = minute(before, 1, config)
    expect(closed.entries.filter(entry => entry.kind === 'Начисление')).toHaveLength(2)
    const after = minute(JSON.parse(JSON.stringify(closed)) as GameState, 1, config)
    expect(after.entries).toEqual(closed.entries)
    expect(after.locations!.map(location => location.popularity)).toEqual(closed.locations!.map(location => location.popularity))
    expect(after.visitors!.every(visit => visit.status === 'completed')).toBe(true)
  })

  it('из дневного времени завершает перемотку в 08:30 нужной даты', () => {
    const config = settings(), initial = prepared(config)
    const midday = minute(initial, 210, config)
    expect(midday.hour).toBe(12)
    const skipped = days(midday, 1, config)
    expect([skipped.day, skipped.hour]).toEqual([1, 8.5])
    expect(economicSnapshot(skipped)).toEqual(economicSnapshot(minute(midday, 1230, config)))
  })

  it('нулевой тик не повторяет события, неверные дни отклоняются атомарно', () => {
    const config = settings(), initial = prepared(config), before = structuredClone(initial)
    expect(economicSnapshot(minute(initial, 0, config))).toEqual(economicSnapshot(initial))
    for (const count of [0, -1, 0.5, Number.NaN]) expect(() => days(initial, count, config)).toThrow()
    expect(initial).toEqual(before)
  })

  it('команда next-day сохраняет автоматическое расписание, закрытие и следующее открытие', () => {
    const config = settings(), initial = prepared(config)
    const result = applyAction(initial, { type: 'next-day' }, config)
    expect([result.day, result.hour]).toEqual([1, 9])
    expect(economicSnapshot(result)).toEqual(economicSnapshot(minute(initial, 1470, config)))
    expect(result.visitors!.filter(visit => visit.day === 0).length).toBeGreaterThan(0)
    expect(result.visitors!.filter(visit => visit.day === 0).every(visit => visit.status === 'completed')).toBe(true)
    expect(result.visitors!.filter(visit => visit.day === 1 && visit.status === 'scheduled').length).toBeGreaterThan(0)
    expect(result.entries.filter(entry => entry.kind === 'Продажа').length).toBeGreaterThan(0)
    expect(result.entries.filter(entry => entry.kind === 'Начисление')).toHaveLength(2)
    expect(result.locations!.map(location => location.popularity)).toEqual([101, 99])
  })

  it('управляемый нулевой поток исключает визиты и продажи, сохраняя события и обычный следующий день', () => {
    const config = settings()
    config.retail!.visitorVariation = 0
    const initial = prepared(config)
    const result = applyAction(initial, { type: 'simulate', days: 1, customers: 0 }, config)
    expect([result.day, result.hour]).toEqual([1, 9])
    expect(result.visitors!.filter(visit => visit.day === 0)).toEqual([])
    expect(result.entries.filter(entry => entry.kind === 'Продажа' && entry.day === 0)).toEqual([])
    expect(result.entries.filter(entry => entry.kind === 'Начисление' && entry.day === 0)).toHaveLength(2)
    expect(result.locations!.map(location => location.popularity)).toEqual([101, 99])
    const manualOrderIds = initial.locations!.flatMap(location => location.orders.filter(order => order.source === 'manual').map(order => order.id))
    const manualDeliveries = result.entries.filter(entry => entry.kind === 'Поставка' && entry.day === 1 && manualOrderIds.includes(entry.detail))
    expect(manualDeliveries).toHaveLength(4)
    expect(manualDeliveries.reduce((sum, entry) => sum + entry.quantity, 0)).toBe(10)
    expect(manualDeliveries.reduce((sum, entry) => sum + entry.cashDelta, 0)).toBe(-68)
    for (const location of result.locations!) {
      expect(location.orders.filter(order => order.lines !== undefined).every(order => order.status === 'delivered')).toBe(true)
      const scheduled = result.visitors!.filter(visit => visit.day === 1 && visit.locationId === location.id)
      expect(scheduled).toHaveLength(10)
      expect(scheduled.every(visit => visit.status === 'scheduled')).toBe(true)
    }
  })

  it('сохраняет управляемое число покупателей и одинаковый sync/cooperative результат в retail-режиме', async () => {
    const config = settings()
    config.retail!.visitorVariation = 0
    config.retail!.products.forEach(product => { product.demand = 1; product.priceSensitivity = 0 })
    const initial = prepared(config), before = structuredClone(initial)
    const action = { type: 'simulate', days: 2, customers: 3 } as const
    const synchronous = applyAction(initial, action, config)
    const cooperative = await applyActionCooperatively(initial, action, config)
    expect(cooperative).toEqual(synchronous)
    const controlledSales = cooperative.entries.filter(entry => entry.kind === 'Продажа' && entry.productId === undefined)
    expect(controlledSales).toHaveLength(12)
    expect(controlledSales.reduce((sum, entry) => sum + entry.quantity, 0)).toBe(12)
    for (const day of [0, 1]) for (const location of cooperative.locations!) {
      const visits = cooperative.visitors!.filter(visit => visit.day === day && visit.locationId === location.id)
      expect(visits).toHaveLength(3)
      expect(visits.every(visit => visit.status === 'completed')).toBe(true)
      const sales = cooperative.entries.filter(entry => entry.kind === 'Продажа' && entry.day === day && entry.locationId === location.id)
      expect(sales).toHaveLength(9)
      for (const productId of [undefined, 'water', 'juice']) {
        const productSales = sales.filter(entry => entry.productId === productId)
        expect(productSales.reduce((sum, entry) => sum + entry.quantity, 0)).toBe(3)
        for (const sale of productSales) expect(visits.some(visit => visit.minute === Math.round(sale.hour! * 60))).toBe(true)
        for (const at of new Set(visits.map(visit => visit.minute))) {
          expect(productSales.filter(sale => Math.round(sale.hour! * 60) === at).reduce((sum, sale) => sum + sale.quantity, 0)).toBe(visits.filter(visit => visit.minute === at).length)
        }
      }
    }
    for (const location of cooperative.locations!) {
      const nextDayVisits = cooperative.visitors!.filter(visit => visit.day === 2 && visit.locationId === location.id)
      expect(nextDayVisits).toHaveLength(10)
      expect(nextDayVisits.every(visit => visit.status === 'scheduled')).toBe(true)
    }
    expect(cooperative.entries.filter(entry => entry.kind === 'Начисление')).toHaveLength(4)
    expect(initial).toEqual(before)
  })

  it('кооперативная перемотка уступает event loop и совпадает с синхронной', async () => {
    const config = settings(), initial = prepared(config), before = structuredClone(initial)
    const action = { type: 'advance-days', days: 2 } as const, events: string[] = []
    const timer = new Promise<void>(resolve => setTimeout(() => { events.push('timer'); resolve() }, 0))
    const result = await applyActionCooperatively(initial, action, config)
    events.push('complete')
    await timer
    expect(events).toEqual(['timer', 'complete'])
    expect(result).toEqual(applyAction(initial, action, config))
    expect(initial).toEqual(before)
  })

  it('проводит три управляемых визита в 17:59, сохраняя запрет продаж с 18:00', async () => {
    const config = settings()
    config.retail!.customersPerDay = { kiosk: 0, store: 0 }
    config.retail!.products.forEach(product => { product.demand = 1; product.priceSensitivity = 0 })
    const initial = minute(prepared(config), 569, config)
    expect(initial.hour).toBe(1079 / 60)
    expect(initial.visitors).toEqual([])
    const action = { type: 'simulate', days: 1, customers: 3 } as const
    const result = applyAction(initial, action, config)
    expect(await applyActionCooperatively(initial, action, config)).toEqual(result)
    for (const location of result.locations!) {
      const visits = result.visitors!.filter(visit => visit.day === 0 && visit.locationId === location.id)
      expect(visits).toHaveLength(3)
      expect(visits.every(visit => visit.minute === 1079 && visit.status === 'completed')).toBe(true)
      const sales = result.entries.filter(entry => entry.kind === 'Продажа' && entry.day === 0 && entry.locationId === location.id)
      expect(sales).toHaveLength(9)
      expect(sales.every(sale => sale.hour === 1079 / 60)).toBe(true)
    }
    expect(result.entries.filter(entry => entry.kind === 'Продажа' && entry.hour! >= 18)).toEqual([])
    expect(result.entries.filter(entry => entry.kind === 'Начисление' && entry.day === 0)).toHaveLength(2)
  })

  it.each([false, true])('автозаказ в текущие 10:00 учитывает прежнюю ручную продажу: %s', async manualSale => {
    const config = settings()
    config.retail!.products.forEach(product => { product.demand = 1; product.priceSensitivity = 0 })
    const initial = prepared(config)
    initial.hour = 10
    for (const location of initial.locations!) {
      location.automation = { enabled: true, hour: 10, minimum: 55, lastCheckedDay: null }
      location.lastManualSale = manualSale ? { day: 0, hour: 10 } : null
    }
    const action = { type: 'simulate', days: 1, customers: 3 } as const
    const result = applyAction(initial, action, config)
    expect(await applyActionCooperatively(initial, action, config)).toEqual(result)
    for (const location of result.locations!) {
      const autoOrders = location.orders.filter(order => order.source === 'auto' && order.createdDay === 0)
      expect(autoOrders).toHaveLength(manualSale ? 0 : 3)
      expect(location.automation!.lastCheckedDay).toBe(manualSale ? null : 0)
      if (!manualSale) for (const order of autoOrders) {
        expect(order.createdHour).toBe(10)
        expect(order.forecast!.stock).toBe(order.lines ? 30 : 50)
        expect(order.status).toBe('delivered')
      }
      const newEntries = result.entries.slice(initial.entries.length).filter(entry => entry.locationId === location.id)
      const sales = newEntries.filter(entry => entry.kind === 'Продажа')
      expect(sales).toHaveLength(9)
      expect(location.cash).toBe(initial.locations!.find(previous => previous.id === location.id)!.cash + newEntries.reduce((sum, entry) => sum + entry.cashDelta, 0))
      expect(location.reserved).toBe(location.orders.filter(order => order.status === 'planned').reduce((sum, order) => sum + order.amount, 0))
      for (const order of location.orders.filter(order => order.status === 'delivered')) {
        const deliveries = newEntries.filter(entry => entry.kind === 'Поставка' && entry.detail === order.id)
        expect(deliveries).toHaveLength(order.lines?.length ?? 1)
        expect(deliveries.reduce((sum, entry) => sum + entry.cashDelta, 0)).toBe(-order.amount)
      }
    }
    const restored = minute(JSON.parse(JSON.stringify(result)) as GameState, 0, config)
    expect(restored.entries).toEqual(result.entries)
    expect(restored.locations!.map(location => location.orders)).toEqual(result.locations!.map(location => location.orders))
    expect(restored.locations!.map(location => location.reserved)).toEqual(result.locations!.map(location => location.reserved))
  })

  it.each([510, 600])('свежая retail-игра в минуту %s не создаёт скрытый спрос или автозаказ чая', async initialMinute => {
    const config = settings()
    let initial = applyAction(newGame(1000, { initialMinute, randomSeed: 12345 }), { type: 'open' }, config)
    initial = applyAction(initial, { type: 'transfer', direction: 'in', amount: 400 }, config)
    initial = applyAction(initial, { type: 'configure-auto', enabled: true, hour: 9, minimum: 0 }, config)
    const action = { type: 'simulate', days: 1, customers: 3 } as const
    const result = applyAction(initial, action, config)
    expect(await applyActionCooperatively(initial, action, config)).toEqual(result)
    expect(result.location!.demand ?? []).toEqual([])
    expect(result.location!.lots).toEqual([])
    expect(result.location!.orders.length).toBeGreaterThan(0)
    expect(result.location!.orders.every(order => order.lines !== undefined)).toBe(true)
    expect(result.entries.filter(entry => entry.kind === 'Продажа' && entry.productId === undefined)).toEqual([])
    expect(result.visitors!.filter(visit => visit.day === 0)).toHaveLength(3)
  })

  it.each(['lot', 'order', 'history'] as const)('старое сохранение с legacy %s сохраняет чай и неудовлетворённый спрос', async evidence => {
    const config = settings()
    let initial = applyAction(newGame(1000, { initialMinute: 510, randomSeed: 12345 }), { type: 'open' }, testConfig)
    initial = applyAction(initial, { type: 'transfer', direction: 'in', amount: 400 }, testConfig)
    initial.day = 1
    initial.version = 1
    delete initial.visitors
    delete initial.randomState
    delete initial.eventCursor
    const location = initial.location!
    if (evidence === 'lot') location.lots = [{ quantity: 1, price: 5 }]
    if (evidence === 'order') {
      location.orders.push({ id: 'legacy-tea-order', quantity: 1, amount: 5, arrivalDay: 2, status: 'planned', source: 'manual' })
      location.reserved = 5
    }
    if (evidence === 'history') location.demand = [{ day: 0, sold: 2, unfulfilled: 1 }]
    location.automation = { enabled: true, hour: 9, minimum: 0, lastCheckedDay: null }
    const loaded = JSON.parse(JSON.stringify(initial)) as GameState
    const action = { type: 'simulate', days: 1, customers: 3 } as const
    const result = applyAction(loaded, action, config)
    expect(await applyActionCooperatively(loaded, action, config)).toEqual(result)
    expect(result.location!.demand!.find(day => day.day === 1)).toMatchObject({ sold: evidence === 'lot' ? 1 : 0, unfulfilled: evidence === 'lot' ? 2 : 3 })
    const teaSales = result.entries.filter(entry => entry.kind === 'Продажа' && entry.productId === undefined)
    expect(teaSales.reduce((sum, entry) => sum + entry.quantity, 0)).toBe(evidence === 'lot' ? 1 : 0)
    expect(result.location!.orders.some(order => order.source === 'auto' && order.lines === undefined)).toBe(true)
    if (evidence === 'order') expect(result.location!.orders.find(order => order.id === 'legacy-tea-order')!.status).toBe('delivered')
    if (evidence === 'history') expect(result.location!.demand!.find(day => day.day === 0)).toEqual({ day: 0, sold: 2, unfulfilled: 1 })
  })

  it('отмена кооперативной перемотки между порциями не раскрывает частичное состояние', async () => {
    const config = settings(), initial = prepared(config), before = structuredClone(initial), controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 0)
    try {
      await expect(applyActionCooperatively(initial, { type: 'advance-days', days: 30 }, config, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    } finally { clearTimeout(timer) }
    expect(initial).toEqual(before)
    const alreadyAborted = new AbortController()
    alreadyAborted.abort()
    await expect(applyActionCooperatively(initial, { type: 'advance-days', days: 1 }, config, alreadyAborted.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(initial).toEqual(before)
  })
})
