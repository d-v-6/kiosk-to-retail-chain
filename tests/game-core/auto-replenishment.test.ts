import { describe, expect, it, vi } from 'vitest'
import { GameService } from '../../src/app/game-service'
import { applyAction, type Action } from '../../src/game-core/actions'
import { type GameConfig } from '../../src/game-core/game-config'
import { contractDemoConfig as demoConfig } from '../fixtures/retail-contract-config'
import { available, newGame, normalizeGame, validateGameState, type GameState, type Location } from '../../src/game-core/game-state'
import { orderExplanation } from '../../src/game-core/forecast-evidence'
import { testConfig } from './test-config'

interface Rule {
  id:string; locationId:string; productId:string; hour:number; minimum:number; quantity:number; active:boolean; lastCheckedDay:number|null
}
const config:GameConfig = {
  ...demoConfig, expenses:{ kiosk:[], store:[] },
  retail:{ ...demoConfig.retail!, customersPerDay:{ kiosk:0, store:0 } },
}
const rules = (location:Location):Rule[] => (location as Location & { replenishmentRules?:Rule[] }).replenishmentRules ?? []
function action(value:unknown):Action { return value as Action }
function opened(cash = 400) {
  let state = applyAction(newGame(1000, { initialMinute:510, randomSeed:1 }), { type:'open' }, config)
  return cash === 0 ? state : applyAction(state, { type:'transfer', direction:'in', amount:cash }, config)
}
function create(state:GameState, overrides:Partial<Omit<Rule,'id'|'lastCheckedDay'>> = {}) {
  return applyAction(state, action({ type:'create-replenishment-rule', locationId:state.location!.id, productId:'water', hour:10, minimum:10, quantity:7, active:true, ...overrides }), config)
}
function advance(state:GameState, day:number, minute:number) {
  return applyAction(state, { type:'advance-to', day, minute }, config)
}
function toggle(state:GameState, id:string, active:boolean) {
  return applyAction(state, action({ type:'set-replenishment-rule-active', id, active }), config)
}
function remove(state:GameState, id:string) {
  return applyAction(state, action({ type:'delete-replenishment-rule', id }), config)
}

describe('отдельные правила автопополнения', () => {
  it('создание хранит стабильные уникальные ID и параметры, не резервирует и не меняет исходный снимок', () => {
    const source = opened()
    const before = structuredClone(source)
    const first = create(source, { hour:10.25, minimum:12, quantity:7 })
    expect(source).toEqual(before)
    expect(rules(first.location!)).toHaveLength(1)
    const rule = rules(first.location!)[0]!
    expect(rule).toEqual({ id:expect.any(String), locationId:'location-1', productId:'water', hour:10.25, minimum:12, quantity:7, active:true, lastCheckedDay:null })
    expect(rule.id.length).toBeGreaterThan(0)
    const second = create(first, { productId:'juice', quantity:4, active:false })
    expect(new Set(rules(second.location!).map(row => row.id)).size).toBe(2)
    expect(rules(second.location!)[0]).toEqual(rule)
    expect(second.location!.orders).toEqual(before.location!.orders)
    expect(second.location!.reserved).toBe(0)
    expect(second.entries).toEqual(before.entries)
    const reloaded = normalizeGame(JSON.parse(JSON.stringify(second)))
    expect(rules(reloaded.location!)).toEqual(rules(second.location!))
    expect(normalizeGame(structuredClone(reloaded))).toEqual(reloaded)
  })

  it.each([
    { locationId:'missing' }, { productId:'missing' }, { hour:-1 }, { hour:24 }, { hour:Infinity }, { hour:10 + 1/120 },
    { minimum:-1 }, { minimum:0.5 }, { minimum:Number.MAX_SAFE_INTEGER + 1 },
    { quantity:0 }, { quantity:1.5 }, { quantity:Number.MAX_SAFE_INTEGER + 1 }, { active:'true' },
  ])('невалидное создание %j отклоняется атомарно', invalid => {
    const state = opened()
    const before = structuredClone(state)
    expect(() => create(state, invalid as Partial<Rule>)).toThrow()
    expect(state).toEqual(before)
  })

  it('create отклоняет почти24 часа, округляющиеся до1440, без изменения исходного снимка', () => {
    const invalidHour = 23.9999999999
    expect(Math.round(invalidHour * 60)).toBe(1440)
    const source = opened()
    const before = structuredClone(source)
    expect(() => create(source, { hour:invalidHour })).toThrow()
    expect(source).toEqual(before)
  })

  it('23:59 допустимо, но saved rule с округлёнными1440 минут отвергается до записи/публикации', async () => {
    const invalidHour = 23.9999999999
    const source = opened()
    const valid = create(source, { hour:23 + 59 / 60 })
    expect(rules(valid.location!)[0]!.hour).toBe(23 + 59 / 60)
    expect(() => validateGameState(valid, config.retail!.products, config.retail!.markup)).not.toThrow()

    const saved = structuredClone(valid)
    rules(saved.location!)[0]!.hour = invalidHour
    const original = structuredClone(saved)
    expect(() => validateGameState(saved, config.retail!.products, config.retail!.markup)).toThrow()
    const save = vi.fn(async () => {})
    const service = new GameService({ load:async () => saved, save }, config)
    await expect(service.initialize()).rejects.toThrow()
    expect(service.state).toBeNull()
    expect(save).not.toHaveBeenCalled()
    expect(saved).toEqual(original)
  })

  it('проверяет ровно заданную минуту, заказывает fixed quantity при projected<minimum и не списывает кассу до поставки', () => {
    const start = create(opened(), { hour:10.25, minimum:12, quantity:7 })
    const before = advance(start, 0, 614)
    expect(before.location!.orders).toEqual([])
    expect(rules(before.location!)[0]!.lastCheckedDay).toBeNull()
    const checked = advance(before, 0, 615)
    const rule = rules(checked.location!)[0]!
    expect(rule.lastCheckedDay).toBe(0)
    expect(checked.location!.orders).toHaveLength(1)
    expect(checked.location!.orders[0]).toMatchObject({ source:'auto', ruleId:rule.id, quantity:7, amount:35, arrivalDay:1, status:'planned', createdDay:0, createdHour:10.25, lines:[{ productId:'water', quantity:7, unitPrice:5 }], forecast:{ ruleId:rule.id, quantityMode:'fixed', quantity:7, minimum:12, stock:0, inbound:0, projected:0, unitPrice:5 } })
    expect(checked.location!.cash).toBe(400)
    expect(checked.location!.reserved).toBe(35)
    expect(available(checked)).toBe(365)
    expect(checked.entries).toEqual(start.entries)
    const delivered = advance(checked, 1, 540)
    expect(delivered.location!.cash).toBe(365)
    expect(delivered.location!.reserved).toBe(0)
    expect(delivered.location!.orders[0]!.status).toBe('delivered')
    expect(delivered.location!.products!.find(product => product.productId === 'water')!.lots).toEqual([{ quantity:7, price:5 }])
    expect(delivered.entries.filter(entry => entry.kind === 'Поставка')).toHaveLength(1)
  })

  it('порог равенства, отключённое правило и правила другого товара независимы', () => {
    let state = opened()
    state.location!.products!.find(product => product.productId === 'water')!.lots = [{ quantity:10, price:5 }]
    state = create(state, { minimum:10 })
    state = create(state, { productId:'juice', minimum:8, quantity:4, active:false })
    const checked = advance(state, 0, 600)
    expect(checked.location!.orders).toEqual([])
    expect(rules(checked.location!).map(rule => rule.lastCheckedDay)).toEqual([0,null])
    const active = toggle(checked, rules(checked.location!)[1]!.id, true)
    expect(rules(active.location!)[0]!.lastCheckedDay).toBe(0)
    const next = advance(active, 1, 600)
    expect(next.location!.orders).toHaveLength(1)
    expect(next.location!.orders[0]).toMatchObject({ lines:[{ productId:'juice', quantity:4, unitPrice:8 }], quantity:4, amount:32 })
  })

  it('правила принадлежат точке, targeted toggle/delete не переключают выбранную точку и сохраняют историю', () => {
    let state = create(opened())
    const firstId = state.location!.id!
    const ruleId = rules(state.location!)[0]!.id
    state = applyAction(state, { type:'open' }, config)
    state = applyAction(state, { type:'transfer', direction:'in', amount:100 }, config)
    state = create(state, { productId:'juice', quantity:2 })
    const selected = state.selectedLocationId
    const second = structuredClone(state.location)
    state = toggle(state, ruleId, false)
    expect(state.selectedLocationId).toBe(selected)
    expect(state.location).toEqual(second)
    expect(rules(state.locations!.find(location => location.id === firstId)!)[0]!.active).toBe(false)
    state = toggle(state, ruleId, true)
    state = advance(state, 0, 600)
    expect(state.locations!.map(location => location.orders.map(order => order.quantity))).toEqual([[7],[2]])
    const prior = structuredClone(state)
    state = remove(state, ruleId)
    expect(state.selectedLocationId).toBe(selected)
    expect(rules(state.locations![0]!)).toEqual([])
    for (let index = 0; index < 2; index++) {
      expect(state.locations![index]!.orders).toEqual(prior.locations![index]!.orders)
      expect(state.locations![index]!.reserved).toBe(prior.locations![index]!.reserved)
    }
    expect(state.entries).toEqual(prior.entries)
    const snapshot = structuredClone(state)
    expect(() => toggle(state, 'missing', true)).toThrow()
    expect(() => remove(state, 'missing')).toThrow()
    expect(state).toEqual(snapshot)
  })

  it.each(['planned','failed'] as const)('первый actual attempt %s одного товара/дня не дублируется другим правилом, toggle или reload', status => {
    let state = create(opened(status === 'failed' ? 0 : 400), { hour:10, quantity:3 })
    state = create(state, { hour:11, quantity:9 })
    state = advance(state, 0, 600)
    const first = structuredClone(state.location!.orders)
    expect(first).toHaveLength(1)
    expect(first[0]).toMatchObject({ status, quantity:3, amount:15 })
    if (status === 'failed') expect(first[0]!.reason).toBe('Недостаточно средств')
    const checkedId = rules(state.location!)[0]!.id
    state = toggle(toggle(state, checkedId, false), checkedId, true)
    expect(rules(state.location!)[0]!.lastCheckedDay).toBe(0)
    state = normalizeGame(JSON.parse(JSON.stringify(state)))
    state = advance(state, 0, 660)
    expect(state.location!.orders).toEqual(first)
    expect(rules(state.location!).map(rule => rule.lastCheckedDay)).toEqual([0,0])
    expect(state.location!.reserved).toBe(status === 'failed' ? 0 : 15)
    const tomorrow = advance(state, 1, 660)
    expect(tomorrow.location!.orders.filter(order => order.createdDay === 1)).toHaveLength(1)
    expect(new Set(tomorrow.location!.orders.map(order => order.id)).size).toBe(tomorrow.location!.orders.length)
  })

  it('недостаток кассы одного товара сохраняет failed evidence без частичного резерва или потери другого заказа', () => {
    let state = create(opened(20), { quantity:3 })
    state = create(state, { productId:'juice', quantity:2 })
    const before = structuredClone(state)
    const checked = advance(state, 0, 600)
    expect(state).toEqual(before)
    expect(checked.location!.orders).toHaveLength(2)
    const water = checked.location!.orders.find(order => order.lines?.[0]?.productId === 'water')!
    const juice = checked.location!.orders.find(order => order.lines?.[0]?.productId === 'juice')!
    expect(water).toMatchObject({ status:'planned', amount:15, quantity:3, forecast:{ quantity:3, unitPrice:5 } })
    expect(juice).toMatchObject({ status:'failed', reason:'Недостаточно средств', amount:16, quantity:2, forecast:{ quantity:2, unitPrice:8 } })
    expect(checked.location!.cash).toBe(20)
    expect(checked.location!.reserved).toBe(15)
    expect(available(checked)).toBe(5)
    expect(checked.entries).toEqual(before.entries)
    expect(rules(checked.location!).map(rule => rule.lastCheckedDay)).toEqual([0,0])
    expect(normalizeGame(JSON.parse(JSON.stringify(checked))).location!.orders).toEqual(checked.location!.orders)
  })

  it.each([9.5,10,10.5])('пересечение legacy и fixed в %s не создаёт второй заказ товара в день', fixedHour => {
    let state = applyAction(opened(), { type:'configure-auto', enabled:true, hour:10, minimum:10 }, config)
    state = create(state, { hour:fixedHour, quantity:3 })
    const checked = advance(state, 0, 660)
    const water = checked.location!.orders.filter(order => order.lines?.some(line => line.productId === 'water'))
    const juice = checked.location!.orders.filter(order => order.lines?.some(line => line.productId === 'juice'))
    expect(water).toHaveLength(1)
    expect(water[0]!.quantity).toBe(fixedHour < 10 ? 3 : 10)
    expect(juice).toHaveLength(1)
    expect(juice[0]!.quantity).toBe(10)
    expect(checked.location!.reserved).toBe((fixedHour < 10 ? 3 : 10) * 5 + 10 * 8)
    expect(rules(checked.location!)[0]!.lastCheckedDay).toBe(0)
    expect(checked.location!.automation!.lastCheckedDay).toBe(0)
  })

  it('новый снимок legacy сохраняет динамическое количество, маркеры и evidence без конверсии fixed', () => {
    const legacy:GameConfig = { ...testConfig, tradeStart:10, tradeEnd:18, startingDemand:5, expenses:{ kiosk:[], store:[] } }
    let state = applyAction(newGame(1000), { type:'open' }, legacy)
    state = applyAction(state, { type:'transfer', direction:'in', amount:400 }, legacy)
    state = applyAction(state, { type:'order', quantity:20, arrivalDay:1 }, legacy)
    state = applyAction(state, { type:'next-day' }, legacy)
    state = applyAction(state, { type:'configure-auto', enabled:true, hour:10, minimum:40 }, legacy)
    const old = structuredClone(state)
    const normalized = normalizeGame(JSON.parse(JSON.stringify(state)))
    expect(state).toEqual(old)
    expect(normalized.location!.automation).toEqual(old.location!.automation)
    expect(rules(normalized.location!)).toEqual([])
    const result = applyAction(normalized, { type:'simulate', days:3, customers:10 }, legacy)
    expect(result.location!.orders.map(order => [order.quantity,order.amount,order.arrivalDay,order.status])).toEqual([[20,100,1,'delivered'],[25,125,2,'delivered'],[10,50,3,'delivered'],[12,60,4,'delivered']])
    expect(result.entries.filter(entry => entry.kind === 'Продажа')).toHaveLength(30)
    expect(result.location!.cash).toBe(665)
    expect(result.location!.reserved).toBe(0)
    expect(result.location!.lots.reduce((sum,lot) => sum + lot.quantity, 0)).toBe(37)
    expect(normalizeGame(JSON.parse(JSON.stringify(result))).location!.orders).toEqual(result.location!.orders)
    const snapshot = structuredClone(result)
    const deleted = applyAction(result, action({ type:'delete-legacy-auto', locationId:result.location!.id }), legacy)
    expect(deleted.location!.automation).toBeNull()
    expect(deleted.location!.orders).toEqual(snapshot.location!.orders)
    expect(deleted.entries).toEqual(snapshot.entries)
    expect(deleted.location!.cash).toBe(snapshot.location!.cash)
    expect(result).toEqual(snapshot)
  })

  it('v3→v4 сохраняет дробные деньги, legacy rule и evidence, записывается один раз и идемпотентен', async () => {
    let source = applyAction(opened(400.1), { type:'configure-auto', enabled:true, hour:10, minimum:10 }, config)
    source = advance(source, 0, 600)
    source.version = 3
    for (const location of source.locations!) delete (location as Location & { replenishmentRules?:Rule[] }).replenishmentRules
    const before = structuredClone(source)
    let persisted = source
    const save = vi.fn(async (next:GameState, expectedRevision:number|null) => {
      expect(expectedRevision).toBe(before.revision)
      persisted = structuredClone(next)
    })
    const service = new GameService({ load:async () => persisted, save }, config)
    const migrated = await service.initialize()
    expect(source).toEqual(before)
    expect(migrated.version).toBe(4)
    expect(save).toHaveBeenCalledTimes(1)
    expect(migrated.owner).toBe(before.owner)
    expect(migrated.entries).toEqual(before.entries)
    expect(migrated.location).toMatchObject({ cash:400.1, reserved:130, automation:before.location!.automation, orders:before.location!.orders })
    expect(rules(migrated.location!)).toEqual([])
    expect(normalizeGame(structuredClone(migrated))).toEqual(migrated)
    const second = new GameService({ load:async () => JSON.parse(JSON.stringify(persisted)), save }, config)
    expect(await second.initialize()).toEqual(migrated)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('исторический fixed evidence не меняется после спроса/остатка/toggle/delete и JSON reload', () => {
    let state = advance(create(opened()), 0, 600)
    const order = structuredClone(state.location!.orders[0]!)
    expect(order.forecast).toMatchObject({ quantity:7, minimum:10, projected:0 })
    const explanation = orderExplanation(order)
    expect(explanation.length).toBeGreaterThan(0)
    state.location!.products![0]!.demand = [{ day:0, sold:100, unfulfilled:50 }]
    state.location!.products![0]!.lots = [{ quantity:50, price:5 }]
    state = remove(toggle(state, rules(state.location!)[0]!.id, false), rules(state.location!)[0]!.id)
    const reloaded = normalizeGame(JSON.parse(JSON.stringify(state)))
    expect(reloaded.location!.orders[0]).toEqual(order)
    expect(orderExplanation(reloaded.location!.orders[0]!)).toBe(explanation)
    expect(reloaded.location!.reserved).toBe(35)
  })

  it('ошибка save не публикует создание, переключение, удаление и автоматический резерв; повтор ровно один', async () => {
    let persisted = opened()
    let fail = false
    const repository = { load:async () => structuredClone(persisted), save:vi.fn(async (next:GameState) => { if (fail) throw new Error('write failed'); persisted = structuredClone(next) }) }
    const service = new GameService(repository, config)
    await service.initialize()
    const commands = [
      () => action({ type:'create-replenishment-rule', locationId:'location-1', productId:'water', hour:10, minimum:10, quantity:7, active:true }),
      () => action({ type:'set-replenishment-rule-active', id:rules(service.state!.location!)[0]!.id, active:false }),
      () => action({ type:'set-replenishment-rule-active', id:rules(service.state!.location!)[0]!.id, active:true }),
      () => ({ type:'advance-to', day:0, minute:600 } as Action),
      () => action({ type:'delete-replenishment-rule', id:rules(service.state!.location!)[0]!.id }),
    ]
    for (const command of commands) {
      const before = structuredClone(service.state)
      const saved = structuredClone(persisted)
      const next = command()
      fail = true
      await expect(service.dispatch(next)).rejects.toThrow('write failed')
      expect(service.state).toEqual(before)
      expect(persisted).toEqual(saved)
      fail = false
      await service.dispatch(next)
      expect(service.state).toEqual(persisted)
    }
    expect(persisted.location!.orders).toHaveLength(1)
    expect(persisted.location!.orders[0]).toMatchObject({ quantity:7, amount:35, status:'planned' })
    expect(persisted.location!.reserved).toBe(35)
    expect(rules(persisted.location!)).toEqual([])
  })

  it('невалидные сохранённые rule ссылки/параметры отвергаются до публикации и записи', async () => {
    // Independent corrupt-save fixture: rejection must test the validator even
    // while the create action itself is still red during implementation.
    const initial = opened()
    ;(initial.location as Location & { replenishmentRules:Rule[] }).replenishmentRules = [{ id:'saved-rule', locationId:'location-1', productId:'water', hour:10, minimum:10, quantity:7, active:true, lastCheckedDay:null }]
    for (const patch of [{ productId:'missing' }, { locationId:'missing' }, { quantity:0 }, { minimum:0.5 }, { hour:24 }, { active:1 }, { lastCheckedDay:-1 }]) {
      const loaded = structuredClone(initial)
      Object.assign(rules(loaded.location!)[0]!, patch)
      const before = structuredClone(loaded)
      const save = vi.fn(async () => {})
      const service = new GameService({ load:async () => loaded, save }, config)
      await expect(service.initialize()).rejects.toThrow()
      expect(service.state).toBeNull()
      expect(save).not.toHaveBeenCalled()
      expect(loaded).toEqual(before)
    }
    const duplicate = structuredClone(initial)
    rules(duplicate.location!).push(structuredClone(rules(duplicate.location!)[0]!))
    expect(() => validateGameState(duplicate, config.retail!.products, config.retail!.markup)).toThrow()
  })
})
