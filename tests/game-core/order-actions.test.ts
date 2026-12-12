import { describe, expect, it } from 'vitest'
import { GameService } from '../../src/app/game-service'
import { applyAction, type Action } from '../../src/game-core/actions'
import { type GameConfig } from '../../src/game-core/game-config'
import { contractRetailConfig as preliminaryRetailConfig } from '../fixtures/retail-contract-config'
import { available, newGame, validateGameState, type GameState } from '../../src/game-core/game-state'
import { productPeriodSummary } from '../../src/game-core/reports'
import { placeOrder, placeProductOrder } from '../../src/game-core/order-actions'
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

// Independent reconciliation oracle for this fixture's small decimal amounts.
// Convert canonical text to micro-credits so test-side binary addition cannot
// manufacture a discrepancy or hide one behind a floating-point tolerance.
function microCredits(amount: number): bigint {
  const text = String(amount)
  expect(text).toMatch(/^-?\d+(?:\.\d{1,6})?$/)
  const [whole, fraction = ''] = text.split('.')
  return BigInt(`${whole}${fraction.padEnd(6, '0')}`)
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
  it.each(['retail','legacy'] as const)('заказ %s на0.1 при cashMAX отклоняется до резервирования непредставимого available', kind => {
    const settings:GameConfig = {
      ...config, openingCost:0, purchasePrice:0.1,
      retail:{ ...config.retail!, products:config.retail!.products.map(product => ({ ...product, basePrice:0.1 })) },
    }
    let state = applyAction(newGame(Number.MAX_SAFE_INTEGER), { type:'open' }, settings)
    state = applyAction(state, { type:'transfer', direction:'in', amount:Number.MAX_SAFE_INTEGER }, settings)
    expect(available(state)).toBe(Number.MAX_SAFE_INTEGER)
    expect(() => validateGameState(state, settings.retail!.products, settings.retail!.markup)).not.toThrow()
    const before = structuredClone(state)
    const action:Action = kind === 'retail'
      ? { type:'order-products', lines:[{ productId:'water', quantity:1 }], arrivalDay:1 }
      : { type:'order', quantity:1, arrivalDay:1 }
    expect(() => applyAction(state, action, settings)).toThrow()
    expect(state).toEqual(before)
    expect(() => {
      if (kind === 'retail') placeProductOrder(state, [{ productId:'water', quantity:1 }], 1, settings)
      else placeOrder(state, 1, 1, settings)
    }).toThrow()
    expect(state).toEqual(before)
    expect(state.location!.orders).toHaveLength(0)
    expect(state.location!.reserved).toBe(0)
  })

  it('порядок допустимых денежных строк у верхней границы не меняет точный итог или атомарный резерв', () => {
    const maximum = Number.MAX_SAFE_INTEGER
    const settings:GameConfig = {
      ...config, openingCost:0,
      retail:{ ...config.retail!, products:[
        { id:'large', name:'Большой', description:'', basePrice:maximum - 2, demand:0, priceSensitivity:0 },
        { id:'tenth', name:'Десятая', description:'', basePrice:0.1, demand:0, priceSensitivity:0 },
        { id:'nine-tenths', name:'Девять десятых', description:'', basePrice:0.9, demand:0, priceSensitivity:0 },
      ] },
    }
    let initial = applyAction(newGame(maximum), { type:'open' }, settings)
    initial = applyAction(initial, { type:'transfer', direction:'in', amount:maximum }, settings)
    const before = structuredClone(initial)
    const results:number[] = []
    for (const productIds of [['large','tenth','nine-tenths'], ['tenth','nine-tenths','large']]) {
      const lines = productIds.map(productId => ({ productId, quantity:1 }))
      const state = applyAction(initial, { type:'order-products', lines, arrivalDay:1 }, settings)
      expect(initial).toEqual(before)
      expect(state.location).toMatchObject({ cash:maximum, reserved:maximum - 1 })
      expect(available(state)).toBe(1)
      expect(state.location!.orders).toHaveLength(1)
      expect(state.location!.orders[0]).toMatchObject({ amount:maximum - 1, quantity:3, arrivalDay:1, status:'planned' })
      expect(state.location!.orders[0]!.lines!.map(line => line.productId)).toEqual(productIds)
      expect(state.entries).toEqual(before.entries)
      expect(() => validateGameState(state, settings.retail!.products, settings.retail!.markup)).not.toThrow()
      results.push(state.location!.orders[0]!.amount)

      // Exercise the mutating API too: cloning in applyAction must not be the
      // only protection against a partially published reservation.
      const direct = structuredClone(initial)
      placeProductOrder(direct, lines, 1, settings)
      expect(direct.location!.reserved).toBe(maximum - 1)
      expect(direct.location!.orders).toEqual(state.location!.orders)
      const committed = structuredClone(direct)
      expect(() => placeProductOrder(direct, [{ productId:'tenth', quantity:11 }], 1, settings)).toThrow('Недостаточно')
      expect(direct).toEqual(committed)
    }
    // Independent integer oracle: (MAX-2) + (0.1+0.9) = MAX-1.
    expect(results).toEqual([maximum - 1, maximum - 1])
  })

  it('непредставимая сумма строки отклоняет всю корзину атомарно даже при представимом общем итоге', () => {
    const settings:GameConfig = {
      ...config, openingCost:0,
      retail:{ ...config.retail!, products:[
        { id:'large', name:'Большой', description:'', basePrice:2000000000000000.2, demand:0, priceSensitivity:0 },
        { id:'fraction', name:'Дробный', description:'', basePrice:0.4, demand:0, priceSensitivity:0 },
      ] },
    }
    let initial = applyAction(newGame(Number.MAX_SAFE_INTEGER), { type:'open' }, settings)
    initial = applyAction(initial, { type:'transfer', direction:'in', amount:Number.MAX_SAFE_INTEGER }, settings)
    const before = structuredClone(initial)
    // The total 6000000000000001 is representable, but the first line's
    // 6000000000000000.6 would later be published separately in delivery Entry.amount.
    // Reject both orders, including the case with a valid line preceding the bad one.
    for (const lines of [
      [{ productId:'large', quantity:3 }, { productId:'fraction', quantity:1 }],
      [{ productId:'fraction', quantity:1 }, { productId:'large', quantity:3 }],
    ]) {
      expect(() => applyAction(initial, { type:'order-products', lines, arrivalDay:1 }, settings)).toThrow('непредставима')
      expect(initial).toEqual(before)
      const direct = structuredClone(initial)
      expect(() => placeProductOrder(direct, lines, 1, settings)).toThrow('непредставима')
      expect(direct).toEqual(before)
    }
  })

  it.each([0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])('не оставляет частичный резерв при неверном количестве второй строки %s даже в прямом mutating API', quantity => {
    const state = opened(), before = structuredClone(state)
    expect(() => placeProductOrder(state, [{ productId: 'water', quantity: 1 }, { productId: 'juice', quantity }], 1, config)).toThrow()
    expect(state).toEqual(before)
  })

  it('количество1 допустимо, а нехватка минимального денежного шага не резервирует ни одну строку', () => {
    const state = opened(13)
    const accepted = order(state, [{ productId: 'water', quantity: 1 }, { productId: 'juice', quantity: 1 }])
    expect(accepted.location).toMatchObject({ cash: 13, reserved: 13 })
    expect(accepted.location!.orders[0]).toMatchObject({ quantity: 2, amount: 13 })
    state.location!.cash = 12.999999
    const before = structuredClone(state)
    expect(() => placeProductOrder(state, [{ productId: 'water', quantity: 1 }, { productId: 'juice', quantity: 1 }], 1, config)).toThrow('Недостаточно')
    expect(state).toEqual(before)
  })

  it.each([
    { lines: [{ productId: 'water', quantity: 1 }, { productId: 'missing', quantity: 1 }] },
    { lines: [{ productId: 'water', quantity: 1 }, { productId: 'water', quantity: 1 }] },
    { lines: [{ productId: 'water', quantity: 1 }, { productId: 'juice', quantity: Number.MAX_SAFE_INTEGER }] },
  ])('не меняет кассу, старый резерв, партии и историю при отказе второй строки $lines', ({ lines }) => {
    const state = order(opened(), [{ productId: 'water', quantity: 2 }])
    const before = structuredClone(state)
    expect(() => placeProductOrder(state, lines, 1, config)).toThrow()
    expect(state).toEqual(before)
  })

  it('две конфликтующие службы сохраняют только победившую корзину без частичного резерва проигравшей', async () => {
    let persisted = opened()
    const repository = {
      load: async () => structuredClone(persisted),
      save: async (next: GameState, expected: number | null) => {
        if (persisted.revision !== expected) throw new Error('Игра изменена в другой вкладке')
        persisted = structuredClone(next)
      },
    }
    const winnerService = new GameService(repository, config), staleService = new GameService(repository, config)
    await winnerService.initialize()
    const stale = structuredClone(await staleService.initialize())
    const winner = await winnerService.dispatch({ type: 'order-products', lines: [{ productId: 'water', quantity: 2 }], arrivalDay: 1 })
    await expect(staleService.dispatch({ type: 'order-products', lines: [{ productId: 'juice', quantity: 3 }], arrivalDay: 1 })).rejects.toThrow('другой вкладке')
    expect(staleService.state).toEqual(stale)
    expect(persisted).toEqual(winner)
    expect(persisted.location).toMatchObject({ cash: 100, reserved: 10 })
    expect(persisted.location!.orders).toHaveLength(1)
    expect(persisted.location!.orders[0]!.lines).toEqual([{ productId: 'water', quantity: 2, unitPrice: 5 }])
    expect(persisted.entries).toEqual(stale.entries)
  })

  it('граница приёма заказа сохраняется: в18:00 завтра, после18:00 послезавтра', () => {
    const state = opened()
    state.hour = 18
    expect(order(state, [{ productId: 'water', quantity: 1 }], 1).location!.reserved).toBe(5)
    state.hour = 18 + 1 / 60
    const before = structuredClone(state)
    expect(() => placeProductOrder(state, [{ productId: 'water', quantity: 1 }], 1, config)).toThrow('Ближайшая поставка')
    expect(state).toEqual(before)
    expect(order(state, [{ productId: 'water', quantity: 1 }], 2).location!.orders[0]!.arrivalDay).toBe(2)
  })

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
    expect(microCredits(later.location!.cash) - microCredits(received.location!.cash))
      .toBe(newEntries.reduce((sum, entry) => sum + microCredits(entry.cashDelta), 0n))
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



describe('контракт дня поставки для обеих форм заказа', () => {
  it.each([
    { day:7, hour:18, minimum:1, cutoff:18, earliest:8 },
    { day:7, hour:18 + 1 / 60, minimum:1, cutoff:18, earliest:9 },
    { day:7, hour:12, minimum:3, cutoff:12, earliest:10 },
    { day:7, hour:12 + 1 / 60, minimum:3, cutoff:12, earliest:11 },
  ])('не принимает ранний день и сохраняет ближайший $earliest при day$day/hour$hour/minimum$minimum', ({ day, hour, minimum, cutoff, earliest }) => {
    const settings:GameConfig = { ...config, minimumDeliveryDays:minimum, cutoffHour:cutoff, arrivalHour:11.5 }
    const state = opened()
    state.day = day
    state.hour = hour
    state.minute = Math.round(hour * 60)
    const before = structuredClone(state)
    // The general basket and the card's single-product basket share exactly
    // this public action contract. Neither may reserve a rejected early date.
    for (const lines of [[{ productId:'water', quantity:2 }, { productId:'juice', quantity:3 }], [{ productId:'water', quantity:2 }]]) {
      expect(() => applyAction(state, { type:'order-products', lines, arrivalDay:earliest - 1 }, settings)).toThrow('Ближайшая поставка')
      expect(state).toEqual(before)
      const direct = structuredClone(state)
      expect(() => placeProductOrder(direct, lines, earliest - 1, settings)).toThrow('Ближайшая поставка')
      expect(direct).toEqual(before)
      const ordered = applyAction(state, { type:'order-products', lines, arrivalDay:earliest }, settings)
      const expected = lines.length === 2 ? 34 : 10
      expect(ordered.location).toMatchObject({ cash:100, reserved:expected })
      expect(ordered.location!.orders).toHaveLength(1)
      expect(ordered.location!.orders[0]).toMatchObject({ arrivalDay:earliest, amount:expected, status:'planned' })
      expect(ordered.entries).toEqual(before.entries)
      expect(state).toEqual(before)
    }
  })
})

describe('наценка и товарные итоги', () => {
  it('адресная наценка после смены выбора меняет только исходную точку и сохраняет выбранную', () => {
    let state = opened()
    const firstId = state.location!.id!
    state = applyAction(state, { type: 'open', name: 'Другая' }, config)
    const selectedId = state.location!.id!
    const before = structuredClone(state)
    state = applyAction(state, { type: 'set-markup', locationId: firstId, productId: 'water', markup: 45 }, config)
    expect(state.selectedLocationId).toBe(selectedId)
    expect(state.location!.id).toBe(selectedId)
    expect(state.locations!.find(location => location.id === firstId)!.products![0]).toMatchObject({ currentMarkup: 30, futureMarkup: 45 })
    expect(state.locations!.find(location => location.id === firstId)!.products![1]).toEqual(before.locations!.find(location => location.id === firstId)!.products![1])
    // Normalization may fill legacy defaults; identity, economy and product data
    // of the selected point must all retain the saved values.
    expect(state.location).toMatchObject(before.location!)
    expect(state.entries).toEqual(before.entries)
    expect(state.owner).toBe(before.owner)
  })

  it('несуществующий адрес наценки отклоняется без перенаправления в выбранную точку', () => {
    const state = opened(), before = structuredClone(state)
    expect(() => applyAction(state, { type: 'set-markup', locationId: 'missing-location', productId: 'water', markup: 45 }, config)).toThrow()
    expect(state).toEqual(before)
    expect(state.location!.products![0]).toMatchObject({ currentMarkup: 30, futureMarkup: 30 })
  })

  it('очередь select-location → targeted45 → targeted75 сохраняет последнее значение в исходной точке', async () => {
    let persisted = opened()
    const firstId = persisted.location!.id!
    persisted = applyAction(persisted, { type: 'open', name: 'Другая' }, config)
    const secondId = persisted.location!.id!
    persisted = applyAction(persisted, { type: 'select-location', id: firstId }, config)
    const service = new GameService({
      load: async () => structuredClone(persisted),
      save: async (next, expectedRevision) => {
        expect(expectedRevision).toBe(persisted.revision)
        persisted = structuredClone(next)
      },
    }, config)
    const before = structuredClone(await service.initialize())
    // Enqueue without waiting: these are real service operations, not a manually
    // reordered array pretending to test the persistence queue.
    const selection = service.dispatch({ type: 'select-location', id: secondId })
    const firstEdit = service.dispatch({ type: 'set-markup', locationId: firstId, productId: 'water', markup: 45 })
    const latestEdit = service.dispatch({ type: 'set-markup', locationId: firstId, productId: 'water', markup: 75 })
    const [selected, first, latest] = await Promise.all([selection, firstEdit, latestEdit])
    expect(selected.selectedLocationId).toBe(secondId)
    expect(first.locations!.find(location => location.id === firstId)!.products![0]).toMatchObject({ currentMarkup: 30, futureMarkup: 45 })
    expect(latest.locations!.find(location => location.id === firstId)!.products![0]).toMatchObject({ currentMarkup: 30, futureMarkup: 75 })
    expect(latest.selectedLocationId).toBe(secondId)
    expect(latest.location!.products![0]).toMatchObject({ currentMarkup: 30, futureMarkup: 30 })
    expect(latest.locations!.find(location => location.id === secondId)).toEqual(selected.location)
    expect(latest.entries).toEqual(before.entries)
    expect(latest.owner).toBe(before.owner)
    expect(latest.revision).toBe(before.revision + 3)
    expect(persisted).toEqual(latest)
    expect(service.state).toEqual(latest)
    // Earlier completion snapshots must not be mutated by the later save.
    expect(first.locations!.find(location => location.id === firstId)!.products![0]!.futureMarkup).toBe(45)
  })

  it('текущая дробная цена остаётся 6.5 после нескольких будущих ставок, ближайшее открытие применяет последнюю 75%', () => {
    const settings = { ...config, retail: { ...config.retail!, customersPerDay: { kiosk: 0, store: 0 } } }
    let state = opened()
    state.location!.products![0]!.lots = [{ quantity: 3, price: 5 }]
    const juice = structuredClone(state.location!.products![1])
    const before = structuredClone(state)
    for (const markup of [45, 50, 75]) state = applyAction(state, { type: 'set-markup', productId: 'water', markup }, settings)
    expect(before.location!.products![0]).toMatchObject({ currentMarkup: 30, futureMarkup: 30 })
    expect(state.location!.products![0]).toMatchObject({ currentMarkup: 30, futureMarkup: 75 })
    expect(state.location!.products![1]).toEqual(juice)
    state = applyAction(state, { type: 'sell', productId: 'water', quantity: 1 }, settings)
    expect(state.entries.at(-1)).toMatchObject({ amount: 6.5, cashDelta: 6.5, detail: 'Себестоимость 5' })
    const historicSale = structuredClone(state.entries.at(-1))
    state = applyAction(state, { type: 'next-day' }, settings)
    expect(state.location!.products![0]).toMatchObject({ currentMarkup: 75, futureMarkup: 75 })
    state = applyAction(state, { type: 'sell', productId: 'water', quantity: 1 }, settings)
    expect(state.entries.at(-1)).toMatchObject({ amount: 8.75, cashDelta: 8.75, detail: 'Себестоимость 5' })
    expect(state.entries.find(entry => entry.id === historicSale!.id)).toEqual(historicSale)
  })

  it('восстановление текущей ставки меняет только будущую наценку выбранного товара и не создаёт денежной операции', () => {
    let state = opened()
    state = applyAction(state, { type: 'set-markup', productId: 'water', markup: 75 }, config)
    state = applyAction(state, { type: 'set-markup', productId: 'juice', markup: 45 }, config)
    const entries = structuredClone(state.entries), owner = state.owner, cash = state.location!.cash
    state = applyAction(state, { type: 'set-markup', productId: 'water', markup: state.location!.products![0]!.currentMarkup }, config)
    expect(state.location!.products![0]).toMatchObject({ currentMarkup: 30, futureMarkup: 30 })
    expect(state.location!.products![1]).toMatchObject({ currentMarkup: 30, futureMarkup: 45 })
    expect(state.entries).toEqual(entries)
    expect([state.owner, state.location!.cash]).toEqual([owner, cash])
  })

  it('отклонённая будущая ставка не отменяет последнюю сохранённую и не меняет другой товар или точку', () => {
    let state = opened()
    state = applyAction(state, { type: 'set-markup', productId: 'water', markup: 75 }, config)
    state = applyAction(state, { type: 'open', name: 'Другая' }, config)
    const other = structuredClone(state.location)
    state = applyAction(state, { type: 'select-location', id: 'location-1' }, config)
    const before = structuredClone(state)
    expect(() => applyAction(state, { type: 'set-markup', productId: 'water', markup: 75.5 }, config)).toThrow()
    expect(state).toEqual(before)
    expect(state.location!.products![0]).toMatchObject({ currentMarkup: 30, futureMarkup: 75 })
    expect(state.locations![1]).toMatchObject(other!)
  })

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
