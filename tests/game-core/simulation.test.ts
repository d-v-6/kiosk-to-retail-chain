import { describe, expect, it } from 'vitest'
import { applyAction } from '../../src/game-core/actions'
import { type GameConfig } from '../../src/game-core/game-config'
import { contractRetailConfig as preliminaryRetailConfig } from '../fixtures/retail-contract-config'
import { newGame, type GameState, type Location, type ProductDefinition } from '../../src/game-core/game-state'
import { purchaseProbability } from '../../src/game-core/demand'
import { targetPopularity, updatePopularity } from '../../src/game-core/popularity'
import { testConfig } from './test-config'

function settings(): GameConfig {
  return {
    ...testConfig,
    expenses: { kiosk: [], store: [] },
    retail: structuredClone(preliminaryRetailConfig),
  }
}
function opened(config = settings()): GameState {
  const state = applyAction(newGame(1000, { initialMinute: 510, randomSeed: 12345 }), { type: 'open' }, config)
  state.location!.products = config.retail!.products.map(product => ({ productId: product.id, lots: [], currentMarkup: 30, futureMarkup: 30, demand: [] }))
  state.location!.popularity = config.retail!.popularity.initial
  return state
}
function advance(state: GameState, minutes: number, config: GameConfig): GameState {
  return applyAction(state, { type: 'advance-time', minutes }, config)
}
function stock(state: GameState): number {
  return state.location!.products!.reduce((sum, product) => sum + product.lots.reduce((total, lot) => total + lot.quantity, 0), 0)
}
function certainDemand(config: GameConfig): void {
  config.retail!.products = config.retail!.products.map(product => ({ ...product, demand: 1, priceSensitivity: 0 }))
}

describe('интерес к товару', () => {
  const water: ProductDefinition = { id: 'water', name: 'Вода', description: '', basePrice: 5, demand: 0.6, priceSensitivity: 0.5 }

  it('использует согласованную формулу, наценку и индивидуальную чувствительность', () => {
    expect(purchaseProbability(water, 0)).toBeCloseTo(0.6)
    expect(purchaseProbability(water, 30)).toBeCloseTo(0.51)
    expect(purchaseProbability(water, 100)).toBeCloseTo(0.3)
    expect(purchaseProbability({ ...water, priceSensitivity: 1 }, 30)).toBeCloseTo(0.42)
    expect(purchaseProbability(water, 100)).toBeLessThan(purchaseProbability(water, 30))
  })

  it('ограничивает вероятность и сохраняет нулевой спрос', () => {
    expect(purchaseProbability(water, 200)).toBe(0)
    expect(purchaseProbability({ ...water, priceSensitivity: 2 }, 200)).toBe(0)
    expect(purchaseProbability({ ...water, demand: 0 }, 0)).toBe(0)
    expect(purchaseProbability({ ...water, demand: 1, priceSensitivity: 0 }, 200)).toBe(1)
  })
})

describe('популярность точки', () => {
  function priced(config: GameConfig, waterMarkup: number, juiceMarkup: number): Location {
    const location = opened(config).location!
    location.products![0]!.currentMarkup = waterMarkup
    location.products![1]!.currentMarkup = juiceMarkup
    return location
  }

  it('взвешивает все товары по базовому спросу, включая отсутствующие', () => {
    const config = settings(), location = priced(config, 20, 50)
    expect(location.products!.every(product => product.lots.length === 0)).toBe(true)
    expect(targetPopularity(location, config)).toBeCloseTo(98)
    location.products![0]!.lots = [{ quantity: 100, price: 5 }]
    expect(targetPopularity(location, config)).toBeCloseTo(98)
    updatePopularity(location, config)
    expect(location.popularity).toBeCloseTo(99.8)
  })

  it('восстанавливается без посетителей и использует текущую наценку', () => {
    const config = settings(), location = priced(config, 20, 20)
    location.popularity = 50
    location.products!.forEach(product => { product.futureMarkup = 200 })
    updatePopularity(location, config)
    expect(location.popularity).toBeCloseTo(56)
  })

  it('ограничивает цель настройками и сохраняет нейтральность нулевых весов', () => {
    const config = settings(), location = priced(config, 200, 200)
    expect(targetPopularity(location, config)).toBe(20)
    config.retail!.popularity.influence = 10
    location.products!.forEach(product => { product.currentMarkup = 0 })
    expect(targetPopularity(location, config)).toBe(150)
    config.retail!.products.forEach(product => { product.demand = 0 })
    expect(targetPopularity(location, config)).toBe(100)
  })
})

describe('автоматические визиты', () => {
  it('создаёт сохраняемое воспроизводимое расписание на открытии в торговых границах', () => {
    const config = settings(), initial = opened(config)
    const beforeOpening = advance(initial, 29, config)
    expect(beforeOpening.visitors).toEqual([])
    expect(beforeOpening.entries.filter(entry => entry.kind === 'Продажа')).toEqual([])
    const first = advance(beforeOpening, 1, config)
    const repeated = advance(structuredClone(initial), 30, config)
    expect(first.hour).toBe(9)
    expect(first.visitors!.length).toBeGreaterThan(0)
    expect(first.visitors).toEqual(repeated.visitors)
    expect(first.randomState).toBe(repeated.randomState)
    expect(new Set(first.visitors!.map(visit => visit.id)).size).toBe(first.visitors!.length)
    expect(first.visitors!.every(visit => visit.day === 0 && visit.locationId === first.location!.id && visit.minute >= 540 && visit.minute < 1080)).toBe(true)
    const unchanged = advance(first, 0, config)
    expect(unchanged.visitors).toEqual(first.visitors)
    expect(unchanged.randomState).toBe(first.randomState)
  })

  it('принимает решение по актуальному остатку в момент визита, а не утром', () => {
    const config = settings()
    certainDemand(config)
    const morning = advance(opened(config), 30, config)
    expect(morning.entries.filter(entry => entry.kind === 'Продажа')).toEqual([])
    const nextMinute = Math.min(...morning.visitors!.filter(visit => visit.status === 'scheduled' && visit.minute > 540).map(visit => visit.minute))
    expect(Number.isFinite(nextMinute)).toBe(true)
    morning.location!.products!.forEach(product => { product.lots = [{ quantity: 100, price: 5 }] })
    const beforeVisit = advance(morning, nextMinute - 540 - 1, config)
    expect(beforeVisit.entries.filter(entry => entry.kind === 'Продажа')).toEqual([])
    expect(stock(beforeVisit)).toBe(200)
    const bought = advance(beforeVisit, 1, config)
    const sales = bought.entries.filter(entry => entry.kind === 'Продажа')
    expect(sales.length).toBeGreaterThan(0)
    expect(bought.location!.cash - morning.location!.cash).toBe(sales.reduce((sum, entry) => sum + entry.cashDelta, 0))
    expect(200 - stock(bought)).toBe(sales.reduce((sum, entry) => sum + entry.quantity, 0))
    expect(sales.every(entry => entry.hour === nextMinute / 60 && entry.productId !== undefined && entry.stockDelta === -entry.quantity)).toBe(true)
    expect(bought.visitors!.filter(visit => visit.minute === nextMinute).every(visit => visit.status === 'completed')).toBe(true)
    expect(advance(bought, 0, config).entries).toEqual(bought.entries)
  })

  it('не создаёт выручку или отрицательные остатки при отсутствии товара', () => {
    const config = settings()
    certainDemand(config)
    const result = advance(opened(config), 570, config)
    expect(result.hour).toBe(18)
    expect(result.visitors!.length).toBeGreaterThan(0)
    expect(result.visitors!.every(visit => visit.status === 'completed')).toBe(true)
    expect(result.entries.filter(entry => entry.kind === 'Продажа')).toEqual([])
    expect(result.location!.cash).toBe(0)
    expect(stock(result)).toBe(0)
  })

  it('после закрытия не проводит покупки и обновляет популярность один раз', () => {
    const config = settings()
    certainDemand(config)
    const initial = opened(config)
    initial.location!.products!.forEach(product => { product.lots = [{ quantity: 1000, price: 5 }]; product.currentMarkup = 40; product.futureMarkup = 40 })
    const closed = advance(initial, 570, config)
    expect(closed.location!.popularity).toBeCloseTo(99)
    expect(closed.entries.filter(entry => entry.kind === 'Продажа').every(entry => entry.hour! >= 9 && entry.hour! < 18)).toBe(true)
    const later = advance(closed, 60, config)
    expect(later.location!.popularity).toBe(closed.location!.popularity)
    expect(later.entries).toEqual(closed.entries)
    expect(stock(later)).toBe(stock(closed))
    expect(later.location!.cash).toBe(closed.location!.cash)
  })

  it('поток зависит от популярности, но не усиливается историей прогноза', () => {
    const config = settings(), initial = opened(config)
    config.retail!.customersPerDay.kiosk = 100
    const popular = structuredClone(initial), unpopular = structuredClone(initial), forecastHeavy = structuredClone(initial)
    popular.location!.popularity = 150
    unpopular.location!.popularity = 20
    forecastHeavy.location!.demand = [{ day: 0, sold: 100000, unfulfilled: 100000 }]
    forecastHeavy.location!.products!.forEach(product => { product.demand = [{ day: 0, sold: 100000, unfulfilled: 100000 }] })
    const normal = advance(initial, 30, config), heavy = advance(forecastHeavy, 30, config)
    expect(heavy.visitors).toEqual(normal.visitors)
    expect(heavy.randomState).toBe(normal.randomState)
    expect(advance(popular, 30, config).visitors!.length).toBeGreaterThan(advance(unpopular, 30, config).visitors!.length)
  })

  it('отклоняет неверное продвижение времени без изменения исходного снимка', () => {
    const config = settings(), state = opened(config), before = structuredClone(state)
    for (const minutes of [-1, 0.5, Number.NaN]) expect(() => advance(state, minutes, config)).toThrow()
    expect(state).toEqual(before)
  })
})
