import { describe, expect, it } from 'vitest'
import { applyAction, type Action } from '../../src/game-core/actions'
import { preliminaryRetailConfig, type GameConfig } from '../../src/game-core/game-config'
import { newGame, type GameState } from '../../src/game-core/game-state'
import { productPeriodSummary } from '../../src/game-core/reports'
import { testConfig } from './test-config'

const config: GameConfig = {
  ...testConfig,
  retail: {
    ...preliminaryRetailConfig,
    products: [
      { id: 'water', name: 'Вода', description: '', basePrice: 5, demand: 0.6, priceSensitivity: 0.5 },
      { id: 'juice', name: 'Сок', description: '', basePrice: 8, demand: 0.4, priceSensitivity: 1 },
    ],
  },
}

// T010 introduces these actions; keep the legacy action union untouched in this test-first step.
function order(state: GameState, lines: { productId: string; quantity: number }[], arrivalDay = 1, settings = config): GameState {
  return applyAction(state, { type: 'order-products', lines, arrivalDay } as unknown as Action, settings)
}
function sellProduct(state: GameState, productId: string, quantity: number): GameState {
  return applyAction(state, { type: 'sell', productId, quantity } as Action, config)
}
function opened(cash = 100): GameState {
  let state = applyAction(newGame(1000), { type: 'open' }, config)
  state = applyAction(state, { type: 'transfer', direction: 'in', amount: cash }, config)
  state.location!.products = config.retail!.products.map(product => ({ productId: product.id, lots: [], currentMarkup: 30, futureMarkup: 30, demand: [] }))
  return state
}

describe('заказы нескольких товаров', () => {
  it('резервирует общую стоимость, фиксирует цены и принимает все строки один раз', () => {
    const before = opened()
    const ordered = order(before, [{ productId: 'water', quantity: 2 }, { productId: 'juice', quantity: 3 }])
    expect(ordered.location).toMatchObject({ cash: 100, reserved: 34 })
    expect(ordered.location!.orders).toHaveLength(1)
    expect(ordered.location!.orders[0]).toMatchObject({ arrivalDay: 1, amount: 34, status: 'planned', lines: [
      { productId: 'water', quantity: 2, unitPrice: 5 },
      { productId: 'juice', quantity: 3, unitPrice: 8 },
    ] })
    expect(before.location!.reserved).toBe(0)
    const changedPrices: GameConfig = { ...config, retail: { ...config.retail!, products: config.retail!.products.map(product => ({ ...product, basePrice: 99 })) } }
    const received = applyAction(ordered, { type: 'next-day' }, changedPrices)
    expect(received.location).toMatchObject({ cash: 66, reserved: 0 })
    expect(received.location!.products).toMatchObject([
      { productId: 'water', lots: [{ quantity: 2, price: 5 }] },
      { productId: 'juice', lots: [{ quantity: 3, price: 8 }] },
    ])
    expect(received.location!.orders[0]!.status).toBe('delivered')
    const deliveries = received.entries.filter(entry => entry.kind === 'Поставка')
    expect(deliveries.reduce((sum, entry) => sum + entry.cashDelta, 0)).toBe(-34)
    expect(deliveries.reduce((sum, entry) => sum + entry.stockDelta, 0)).toBe(5)
    const later = applyAction(received, { type: 'next-day' }, changedPrices)
    expect(later.entries.filter(entry => entry.kind === 'Поставка')).toEqual(deliveries)
    const newEntries = later.entries.slice(received.entries.length)
    for (const product of received.location!.products!) {
      const after = later.location!.products!.find(item => item.productId === product.productId)!
      const beforeStock = product.lots.reduce((sum, lot) => sum + lot.quantity, 0)
      const sales = newEntries.filter(entry => entry.kind === 'Продажа' && entry.productId === product.productId)
      const sold = sales.reduce((sum, entry) => sum + entry.quantity, 0)
      expect(sales.reduce((sum, entry) => sum + entry.stockDelta, 0)).toBe(-sold)
      expect(after.lots.reduce((sum, lot) => sum + lot.quantity, 0)).toBe(beforeStock - sold)
      expect(after.lots.map(lot => lot.price)).toEqual(product.lots.map(lot => lot.price))
    }
    expect(later.location!.cash - received.location!.cash).toBe(newEntries.reduce((sum, entry) => sum + entry.cashDelta, 0))
  })

  it('атомарно отказывает при нехватке одной денежной единицы', () => {
    const state = opened(33)
    const before = structuredClone(state)
    expect(() => order(state, [{ productId: 'water', quantity: 2 }, { productId: 'juice', quantity: 3 }])).toThrow('Недостаточно средств')
    expect(state).toEqual(before)
  })

  it.each([
    { lines: [{ productId: 'water', quantity: 2 }, { productId: 'juice', quantity: 0 }] },
    { lines: [{ productId: 'water', quantity: 2 }, { productId: 'unknown', quantity: 1 }] },
    { lines: [{ productId: 'water', quantity: 2 }, { productId: 'water', quantity: 1 }] },
    { lines: [] },
  ])('не резервирует частичный заказ при неверных строках: $lines', ({ lines }) => {
    const state = opened()
    const before = structuredClone(state)
    expect(() => order(state, lines)).toThrow()
    expect(state).toEqual(before)
  })

  it('списывает FIFO нужного товара и не затрагивает партии другого', () => {
    const state = opened()
    state.location!.products![0]!.lots = [{ quantity: 2, price: 5 }, { quantity: 4, price: 7 }]
    state.location!.products![1]!.lots = [{ quantity: 6, price: 8 }]
    const result = sellProduct(state, 'water', 3)
    expect(result.location!.products![0]!.lots.filter(lot => lot.quantity > 0)).toEqual([{ quantity: 3, price: 7 }])
    expect(result.location!.products![1]!.lots).toEqual([{ quantity: 6, price: 8 }])
    expect(result.entries.at(-1)).toMatchObject({ kind: 'Продажа', quantity: 3, stockDelta: -3, detail: expect.stringContaining('17') })
  })
})

describe('наценка и товарные итоги', () => {
  it('применяет последнюю будущую наценку при открытии и следующем открытии', () => {
    let state = opened()
    state.hour = 8.5
    state = applyAction(state, { type: 'set-markup', productId: 'water', markup: 50 }, config)
    state = applyAction(state, { type: 'set-markup', productId: 'water', markup: 75 }, config)
    expect(state.location!.products![0]).toMatchObject({ currentMarkup: 30, futureMarkup: 75 })
    expect(state.location!.products![1]).toMatchObject({ currentMarkup: 30, futureMarkup: 30 })
    state = applyAction(state, { type: 'start-trading' }, config)
    expect(state.location!.products![0]).toMatchObject({ currentMarkup: 75, futureMarkup: 75 })
    state = applyAction(state, { type: 'set-markup', productId: 'water', markup: 20 }, config)
    expect(state.location!.products![0]).toMatchObject({ currentMarkup: 75, futureMarkup: 20 })
    state = applyAction(state, { type: 'next-day' }, config)
    expect(state.location!.products![0]).toMatchObject({ currentMarkup: 20, futureMarkup: 20 })
  })

  it.each([-1, 201, 1.5])('отклоняет наценку %s без изменения состояния', markup => {
    const state = opened()
    const before = structuredClone(state)
    expect(() => applyAction(state, { type: 'set-markup', productId: 'water', markup }, config)).toThrow()
    expect(state).toEqual(before)
  })

  it('сверяет выручку, себестоимость и поставки по товару, точке и периоду', () => {
    const entry = (id:string, day:number, locationId:string, productId:string, kind:string, amount:number, cashDelta:number, detail:string) =>
      ({ id, day, locationId, productId, product:productId, kind, amount, cashDelta, quantity:1, stockDelta:kind === 'Продажа' ? -1 : 1, detail })
    const rows = [
      entry('1', 1, 'a', 'water', 'Поставка', 10, -10, 'order-1'),
      entry('2', 2, 'a', 'water', 'Продажа', 14, 14, 'Себестоимость 10'),
      entry('3', 2, 'a', 'juice', 'Продажа', 90, 90, 'Себестоимость 40'),
      entry('4', 2, 'b', 'water', 'Продажа', 80, 80, 'Себестоимость 20'),
      entry('5', 3, 'a', 'water', 'Продажа', 60, 60, 'Себестоимость 30'),
    ]
    expect(productPeriodSummary(rows, 'a', 'water', 1, 2)).toMatchObject({ revenue:14, cost:10, profit:4, supplierOut:10, salesIn:14, cashChange:4 })
    expect(productPeriodSummary(rows, 'a', 'juice', 1, 2)).toMatchObject({ revenue:90, cost:40, profit:50, supplierOut:0 })
    expect(productPeriodSummary(rows, 'b', 'water', 1, 2)).toMatchObject({ revenue:80, cost:20, profit:60, supplierOut:0 })
  })
})
