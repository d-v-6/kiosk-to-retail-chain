import { describe, expect, it } from 'vitest'
import { GameService } from '../../src/app/game-service'
import { applyAction } from '../../src/game-core/actions'
import { moneyConfig, type GameConfig } from '../../src/game-core/game-config'
import { contractRetailConfig as preliminaryRetailConfig } from '../fixtures/retail-contract-config'
import { available, newGame, validateGameState, type Entry, type GameState } from '../../src/game-core/game-state'
import * as ledger from '../../src/game-core/ledger'
import { periodSummary } from '../../src/game-core/period-summary'
import { closeExpenses } from '../../src/game-core/regular-expenses'
import { sell } from '../../src/game-core/trade-actions'
import { testConfig } from './test-config'

const config: GameConfig = {
  ...testConfig,
  retail: {
    ...preliminaryRetailConfig,
    visitorVariation: 0,
    customersPerDay: { kiosk: 0, store: 0 },
    products: [
      { id: 'water', name: 'Вода', description: '', basePrice: 0.1, demand: 0, priceSensitivity: 0 },
      { id: 'juice', name: 'Сок', description: '', basePrice: 0.2, demand: 0, priceSensitivity: 0 },
    ],
  },
}

function opened(settings = config): GameState {
  return applyAction(newGame(1000), { type: 'open' }, settings)
}

// Test-first public boundary: the implementation must validate the original string,
// before any Number conversion can hide precision loss. No bigint representation is asserted.
function parseInput(raw: string): number {
  const parser = (ledger as unknown as { parseMoneyInput?: (value: string) => number }).parseMoneyInput
  expect(parser, 'общий парсер исходной денежной строки').toBeTypeOf('function')
  return parser!(raw)
}

describe('Money: кредиты с шагом 0.000001', () => {
  it('сохранённый заказ с допустимым итогом и непредставимой суммой строки отклоняется до публикации и записи', async () => {
    const total = 6000000000000001
    const settings = { ...config, openingCost:0 }
    let state = applyAction(newGame(total), { type:'open' }, settings)
    state = applyAction(state, { type:'transfer', direction:'in', amount:total }, settings)
    state.location!.reserved = total
    state.location!.orders = [{
      id:'unsettleable-line', quantity:4, amount:total, arrivalDay:1, status:'planned',
      lines:[
        { productId:'water', quantity:3, unitPrice:2000000000000000 },
        { productId:'juice', quantity:1, unitPrice:1 },
      ],
    }]
    expect(() => validateGameState(state, settings.retail!.products, settings.retail!.markup)).not.toThrow()
    // Decimal oracle: 2000000000000000.2 × 3 + 0.4 = 6000000000000001.
    // The total, reserve and available=0 remain valid; the first delivery entry
    // would require the unrepresentable amount 6000000000000000.6.
    state.location!.orders[0]!.lines![0]!.unitPrice = 2000000000000000.2
    state.location!.orders[0]!.lines![1]!.unitPrice = 0.4
    const persisted = structuredClone(state)
    expect(() => validateGameState(state, settings.retail!.products, settings.retail!.markup)).toThrow()
    expect(state).toEqual(persisted)
    let writes = 0
    const service = new GameService({ load:async () => state, save:async () => { writes++ } }, settings)
    await expect(service.initialize()).rejects.toThrow()
    expect(service.state).toBeNull()
    expect(writes).toBe(0)
    expect(state).toEqual(persisted)
  })

  it('сохранение с непредставимым available отклоняется валидатором и initialize без публикации или записи', async () => {
    const settings = { ...config, openingCost:0 }
    let state = applyAction(newGame(Number.MAX_SAFE_INTEGER), { type:'open' }, settings)
    state = applyAction(state, { type:'transfer', direction:'in', amount:Number.MAX_SAFE_INTEGER }, settings)
    expect(() => validateGameState(state, settings.retail!.products, settings.retail!.markup)).not.toThrow()
    state.location!.reserved = 0.1
    state.location!.orders = [{ id:'unrepresentable-available', quantity:1, amount:0.1, arrivalDay:1, status:'planned', lines:[{ productId:'water', quantity:1, unitPrice:0.1 }] }]
    const persisted = structuredClone(state)
    expect(() => validateGameState(state, settings.retail!.products, settings.retail!.markup)).toThrow()
    expect(state).toEqual(persisted)
    let writes = 0
    // A shared repository object must survive a failed initialization untouched.
    const service = new GameService({ load:async () => state, save:async () => { writes++ } }, settings)
    await expect(service.initialize()).rejects.toThrow()
    expect(service.state).toBeNull()
    expect(writes).toBe(0)
    expect(state).toEqual(persisted)
  })

  it('FIFO суммирует допустимую себестоимость у границы один раз независимо от порядка исчерпанных партий', () => {
    const maximum = Number.MAX_SAFE_INTEGER
    const settings = { ...testConfig, salePrice:1 }
    const costs:number[] = []
    for (const prices of [[maximum - 2, 0.1, 0.9], [0.1, 0.9, maximum - 2]]) {
      const initial = applyAction(newGame(1000), { type:'open' }, settings)
      initial.location!.lots = prices.map(price => ({ quantity:1, price }))
      const before = structuredClone(initial)
      const result = applyAction(initial, { type:'sell', quantity:3 }, settings)
      expect(initial).toEqual(before)
      expect(result.location!.cash).toBe(3)
      expect(result.location!.lots.map(lot => lot.quantity)).toEqual([0,0,0])
      expect(result.location!.lots.map(lot => lot.price)).toEqual(prices)
      expect(result.entries.at(-1)).toMatchObject({ kind:'Продажа', quantity:3, amount:3, cashDelta:3, stockDelta:-3, detail:`Себестоимость ${maximum - 1}` })
      const summary = periodSummary(result.entries, result.location!.id)
      expect(summary).toMatchObject({ revenue:3, cost:maximum - 1, profit:3 - (maximum - 1) })
      costs.push(summary.cost)
      const direct = structuredClone(initial)
      sell(direct, 3, settings)
      expect(direct.location!.cash).toBe(3)
      expect(direct.location!.lots).toEqual(result.location!.lots)
      expect(direct.entries).toEqual(result.entries)
    }
    expect(costs).toEqual([maximum - 1, maximum - 1])
  })

  it.each([
    { reason:'переполнение итоговой себестоимости', prices:[Number.MAX_SAFE_INTEGER - 2, 2, 2] },
    { reason:'непредставимая итоговая дробь', prices:[Number.MAX_SAFE_INTEGER - 2, 0.1, 0.1] },
  ])('FIFO: $reason отклоняется без уменьшения партий, кассы или записи продажи', ({ prices }) => {
    const settings = { ...testConfig, salePrice:1 }
    const state = applyAction(newGame(1000), { type:'open' }, settings)
    state.location!.lots = prices.map(price => ({ quantity:1, price }))
    const before = structuredClone(state)
    expect(() => sell(state, 3, settings)).toThrow()
    expect(state).toEqual(before)
    expect(() => applyAction(state, { type:'sell', quantity:3 }, settings)).toThrow()
    expect(state).toEqual(before)
  })

  it('FIFO не отклоняет допустимый общий cost из-за непредставимого промежуточного subtotal одной партии', () => {
    const settings = { ...testConfig, salePrice:1 }
    const state = applyAction(newGame(1000), { type:'open' }, settings)
    state.location!.lots = [{ quantity:3, price:2000000000000000.2 }, { quantity:1, price:0.4 }]
    const before = structuredClone(state)
    const sold = applyAction(state, { type:'sell', quantity:4 }, settings)
    expect(state).toEqual(before)
    expect(sold.location!.cash).toBe(4)
    expect(sold.location!.lots.map(lot => lot.quantity)).toEqual([0,0])
    // Decimal oracle: 2000000000000000.2 × 3 + 0.4 = 6000000000000001.
    expect(sold.entries.at(-1)).toMatchObject({ amount:4, cashDelta:4, stockDelta:-4, detail:'Себестоимость 6000000000000001' })
    expect(periodSummary(sold.entries, sold.location!.id).cost).toBe(6000000000000001)
  })

  it('создаёт текущую версию 4 и сохраняет старый диапазон safe integer', () => {
    const state = newGame(Number.MAX_SAFE_INTEGER)
    expect(state.version).toBe(4)
    expect(() => validateGameState(state)).not.toThrow()
    expect(ledger.lineTotal(Number.MAX_SAFE_INTEGER, 1)).toBe(Number.MAX_SAFE_INTEGER)
  })

  it.each([
    ['6.500000', 6.5], ['0.000001', 0.000001], ['0.1', 0.1],
    [String(Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER], ['-0', 0],
  ] as const)('принимает исходную строку %s без изменения стоимости', (raw, expected) => {
    const value = parseInput(raw)
    expect(value).toBe(expected)
    expect(Object.is(value, -0)).toBe(false)
  })

  it.each(['9007199254740990.5', '1.00000000000000001', '0.0000001', 'NaN', 'Infinity', '', '6,5'])
    ('отклоняет исходную строку %s до потери точности', raw => {
      // Check availability outside the throwing assertion: a missing parser is not
      // mistaken for successful validation of invalid input.
      expect((ledger as unknown as Record<string, unknown>).parseMoneyInput).toBeTypeOf('function')
      expect(() => parseInput(raw)).toThrow()
    })

  it('вычисляет единичную цену, округляя только неделимый процентный результат half-up', () => {
    expect(ledger.priceWithMarkup(5, 30)).toBe(6.5)
    expect(ledger.priceWithMarkup(0.1, 30)).toBe(0.13)
    expect(ledger.priceWithMarkup(0.000001, 50)).toBe(0.000002)
    expect(ledger.lineTotal(ledger.priceWithMarkup(0.000001, 50), 3)).toBe(0.000006)
    expect(ledger.lineTotal(0.1, 3)).toBe(0.3)
  })

  it.each([NaN, Infinity, -1, 0.0000001, Number.MAX_SAFE_INTEGER + 1])('отклоняет неверную цену %s', price => {
    expect(() => ledger.lineTotal(price, 1)).toThrow()
    expect(() => ledger.priceWithMarkup(price, 30)).toThrow()
  })

  it('не ослабляет целочисленность количества и процентов', () => {
    expect(() => ledger.lineTotal(6.5, 1.5)).toThrow()
    expect(() => ledger.priceWithMarkup(5, 1.5)).toThrow()
    expect(() => ledger.lineTotal(Number.MAX_SAFE_INTEGER, 2)).toThrow()
  })

  it('повторные переводы 0.1 и 0.2 сходятся ровно в 0.3 без дрейфа', () => {
    let state = opened()
    const owner = state.owner
    for (let i = 0; i < 10; i++) {
      state = applyAction(state, { type: 'transfer', direction: 'in', amount: 0.1 }, config)
      state = applyAction(state, { type: 'transfer', direction: 'in', amount: 0.2 }, config)
      expect(state.location!.cash).toBe(0.3)
      state = applyAction(state, { type: 'transfer', direction: 'out', amount: 0.3 }, config)
      expect(state.location!.cash).toBe(0)
      expect(state.owner).toBe(owner)
    }
    expect(periodSummary(state.entries, state.location!.id).cashChange).toBe(0)
  })

  it('резервирует точную сумму корзины, защищает её от вывода и принимает поставку один раз', () => {
    let state = applyAction(opened(), { type: 'transfer', direction: 'in', amount: 1 }, config)
    state = applyAction(state, { type: 'order-products', lines: [{ productId: 'water', quantity: 1 }, { productId: 'juice', quantity: 1 }], arrivalDay: 1 }, config)
    expect(state.location!.orders[0]).toMatchObject({ amount: 0.3, lines: [{ unitPrice: 0.1 }, { unitPrice: 0.2 }] })
    expect(state.location!.reserved).toBe(0.3)
    expect(available(state)).toBe(0.7)
    const before = structuredClone(state)
    expect(() => applyAction(state, { type: 'transfer', direction: 'out', amount: 0.700001 }, config)).toThrow()
    expect(state).toEqual(before)
    state = applyAction(state, { type: 'next-day' }, config)
    expect(state.location).toMatchObject({ cash: 0.7, reserved: 0 })
    expect(state.location!.products!.map(item => item.lots)).toEqual([[{ quantity: 1, price: 0.1 }], [{ quantity: 1, price: 0.2 }]])
    const deliveries = state.entries.filter(entry => entry.kind === 'Поставка')
    state = applyAction(state, { type: 'next-day' }, config)
    expect(state.entries.filter(entry => entry.kind === 'Поставка')).toEqual(deliveries)
  })

  it('сохраняет дробную FIFO-себестоимость, цену продажи и сверяемую прибыль', () => {
    const settings = { ...config, retail: { ...config.retail!, products: [{ ...config.retail!.products[0]!, basePrice: 5 }] } }
    let state = opened(settings)
    state.location!.products![0]!.lots = [{ quantity: 1, price: 0.1 }, { quantity: 1, price: 0.2 }, { quantity: 2, price: 0.3 }]
    state = applyAction(state, { type: 'sell', productId: 'water', quantity: 3 }, settings)
    expect(state.location!.cash).toBe(19.5)
    expect(state.location!.products![0]!.lots.filter(lot => lot.quantity > 0)).toEqual([{ quantity: 1, price: 0.3 }])
    expect(state.entries.at(-1)).toMatchObject({ amount: 19.5, cashDelta: 19.5, detail: 'Себестоимость 0.6' })
    expect(periodSummary(state.entries, state.location!.id)).toMatchObject({ revenue: 19.5, cost: 0.6, profit: 18.9 })
  })

  it('начисляет дробные расходы и оплачивает только доступные средства в порядке долгов', () => {
    const state = opened()
    state.location!.cash = 0.6
    state.location!.reserved = 0.3
    closeExpenses(state, { ...config, expenses: { kiosk: [{ name: 'А', description: '', periodDays: 1, amount: 0.1 }, { name: 'Б', description: '', periodDays: 1, amount: 0.2 }], store: [] } })
    expect(state.location).toMatchObject({ cash: 0.3, reserved: 0.3 })
    expect(state.location!.accruals!.map(debt => [debt.amount, debt.paid])).toEqual([[0.1, true], [0.2, true]])
    expect(periodSummary(state.entries, state.location!.id)).toMatchObject({ accrued: 0.3, expenseOut: 0.3, profit: -0.3 })
  })

  it('суммирует журнал точно, включая смешанные знаки и FIFO evidence', () => {
    const entry = (id: string, amount: number): Entry => ({ id, locationId: 'a', day: 1, kind: 'Продажа', quantity: 1, amount, cashDelta: amount, stockDelta: -1, detail: 'Себестоимость 0.1' })
    const rows = [entry('1', 0.1), entry('2', 0.2), { ...entry('3', 0.1), kind: 'Вывод', cashDelta: -0.1 }]
    expect(periodSummary(rows, 'a')).toMatchObject({ revenue: 0.3, cost: 0.2, profit: 0.1, cashIn: 0.3, cashOut: 0.1, cashChange: 0.2 })
  })

  it('отказывает без изменения состояния при переполнении и лишней точности перевода', () => {
    const state = opened()
    state.owner = Number.MAX_SAFE_INTEGER
    state.location!.cash = Number.MAX_SAFE_INTEGER
    const before = structuredClone(state)
    expect(() => applyAction(state, { type: 'transfer', direction: 'in', amount: 1 }, config)).toThrow()
    expect(() => applyAction(state, { type: 'transfer', direction: 'out', amount: 1 }, config)).toThrow()
    expect(() => applyAction(state, { type: 'transfer', direction: 'in', amount: 0.0000001 }, config)).toThrow()
    expect(state).toEqual(before)
  })

  it('валидирует дробные кассы, партии, строки заказов и расходы версии 3', () => {
    const state = opened()
    state.version = 3
    state.owner = 899.7
    state.location!.cash = 0.3
    state.location!.reserved = 0.3
    state.location!.products![0]!.lots = [{ quantity: 1, price: 0.1 }]
    state.location!.accruals = [{ id: 'debt', day: 0, name: 'Расход', amount: 0.2, paid: false }]
    state.location!.orders = [{ id: 'order', quantity: 2, amount: 0.3, arrivalDay: 1, status: 'planned', lines: [{ productId: 'water', quantity: 1, unitPrice: 0.1 }, { productId: 'juice', quantity: 1, unitPrice: 0.2 }] }]
    expect(() => validateGameState(state, config.retail!.products, config.retail!.markup)).not.toThrow()
    const invalid = structuredClone(state)
    invalid.location!.orders[0]!.amount = 0.300001
    expect(() => validateGameState(invalid, config.retail!.products, config.retail!.markup)).toThrow()
  })

  it('фиксированный расход при старом масштабе 3 не требует непредставимого случайного шага 1/3', () => {
    const source: GameConfig = {
      ...testConfig, ownerStart: 3000, openingCost: 300, upgradeCost: 600, purchasePrice: 15, salePrice: 60,
      retail: { ...preliminaryRetailConfig, minorUnitsPerKrd: 3, products: [{ ...preliminaryRetailConfig.products[0]!, basePrice: 15 }] },
      expenses: { kiosk: [{ name: 'Фиксированный', description: '', periodDays: 1, amount: 3 }], store: [] },
      levels: { store: { expenses: [{ name: 'Фиксированный магазина', description: '', periodDays: 1, amount: 6 }] } },
    }
    const before = structuredClone(source)
    const converted = moneyConfig(source)
    expect(converted).toMatchObject({ ownerStart: 1000, openingCost: 100, upgradeCost: 200, purchasePrice: 5, salePrice: 20 })
    expect(converted.expenses!.kiosk[0]).toMatchObject({ amount: 1 })
    expect(converted.expenses!.kiosk[0]!.moneyStep).toBeUndefined()
    expect(converted.levels!.store!.expenses![0]).toMatchObject({ amount: 2 })
    expect(converted.levels!.store!.expenses![0]!.moneyStep).toBeUndefined()
    expect(moneyConfig(converted)).toEqual(converted)
    expect(source).toEqual(before)
    const state = opened(converted)
    state.location!.cash = 2
    closeExpenses(state, converted)
    expect(state.location!.cash).toBe(1)
    expect(state.location!.accruals).toMatchObject([{ amount: 1, paid: true }])
  })

  for (const status of ['delivered', 'failed'] as const) {
    it.each([NaN, Infinity, -1, 0.0000001])(`отклоняет сумму %s старого заказа ${status} без строк`, amount => {
      const state = opened()
      state.location!.orders = [{ id: 'legacy-order', quantity: 1, amount, arrivalDay: 1, status }]
      const before = structuredClone(state)
      expect(() => validateGameState(state, config.retail!.products, config.retail!.markup)).toThrow('сумма заказа')
      expect(state).toEqual(before)
    })
  }

  it.each([NaN, Infinity, -1, 0.0000001])('отклоняет сохранённую цену прогноза %s даже у завершённого legacy заказа', unitPrice => {
    const state = opened()
    state.location!.orders = [{
      id: 'legacy-auto', quantity: 1, amount: 0.1, arrivalDay: 1, status: 'delivered', source: 'auto',
      forecast: {
        version: 1, day: 0, hour: 10, arrivalDay: 1,
        daily: { source: 'initial', initial: 5, value: 5, days: [], resetDay: null, eligibleFromDay: 0, windowStartDay: 0, windowEndDay: -1 },
        demandUntilArrival: 5, inbound: 0, stock: 0, projected: -5, minimum: 1, quantity: 1, unitPrice,
      },
    }]
    const before = structuredClone(state)
    expect(() => validateGameState(state, config.retail!.products, config.retail!.markup)).toThrow('цена сохранённого прогноза')
    expect(state).toEqual(before)
  })

  it('opaque legacy detail сохраняет прежний cost=0, а числовая себестоимость сверх точности отклоняется', () => {
    const state = opened()
    state.entries.push({ id: 'opaque-sale', locationId: state.location!.id, day: 0, kind: 'Продажа', quantity: 1, amount: 20, cashDelta: 20, stockDelta: -1, detail: 'Себестоимость 5 · row-1' })
    expect(() => validateGameState(state, config.retail!.products, config.retail!.markup)).not.toThrow()
    expect(periodSummary(state.entries, state.location!.id)).toMatchObject({ revenue: 20, cost: 0, profit: 20 })
    expect(state.entries.at(-1)!.detail).toBe('Себестоимость 5 · row-1')
    const invalid = structuredClone(state)
    invalid.entries.at(-1)!.detail = 'Себестоимость 0.0000001'
    expect(() => validateGameState(invalid, config.retail!.products, config.retail!.markup)).toThrow()
  })

  it.each([
    ['5', 5], ['  Себестоимость 5', 5], ['Себестоимость 0x10', 16],
    ['0b11', 3], ['5Себестоимость ', 5],
  ] as const)('историческая форма detail %j сохраняет себестоимость %s', (detail, cost) => {
    // Independent historical oracle: this is exactly how pre-v3 reports read detail.
    expect(Number(detail.replace('Себестоимость ', '')) || 0).toBe(cost)
    const state = opened()
    state.entries.push({ id: 'legacy-cost', locationId: state.location!.id, day: 0, kind: 'Продажа', quantity: 1, amount: 20, cashDelta: 20, stockDelta: -1, detail })
    const before = structuredClone(state)
    expect(() => validateGameState(state, config.retail!.products, config.retail!.markup)).not.toThrow()
    expect(periodSummary(state.entries, state.location!.id)).toMatchObject({ revenue: 20, cost, profit: 20 - cost })
    expect(state).toEqual(before)
  })

  it.each(['Infinity', 'Себестоимость Infinity', '-Infinity', 'Себестоимость 0x20000000000001'])
    ('распознанная непредставимая себестоимость %j отклоняется, а не превращается в cost=0', detail => {
      const state = opened()
      state.entries.push({ id: 'invalid-cost', locationId: state.location!.id, day: 0, kind: 'Продажа', quantity: 1, amount: 20, cashDelta: 20, stockDelta: -1, detail })
      const before = structuredClone(state)
      expect(() => validateGameState(state, config.retail!.products, config.retail!.markup)).toThrow()
      expect(() => periodSummary(state.entries, state.location!.id)).toThrow()
      expect(state).toEqual(before)
    })
})
