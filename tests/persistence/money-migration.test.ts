import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import legacy from '../fixtures/legacy-single-location-v1.json'
import { GameService } from '../../src/app/game-service'
import { type GameConfig } from '../../src/game-core/game-config'
import { contractRetailConfig as preliminaryRetailConfig } from '../fixtures/retail-contract-config'
import { migrateMoneyState, type GameState, type Location } from '../../src/game-core/game-state'
import { periodSummary } from '../../src/game-core/period-summary'
import { IndexedDbRepository } from '../../src/persistence/indexed-db-repository'
import { testConfig } from '../game-core/test-config'

const oldConfig: GameConfig = {
  ...testConfig,
  retail: {
    ...preliminaryRetailConfig,
    minorUnitsPerKrd: 100,
    customersPerDay: { kiosk: 0, store: 0 },
    products: [{ id: 'water', name: 'Вода', description: '', basePrice: 5, demand: 0, priceSensitivity: 0 }],
  },
  expenses: { kiosk: [{ name: 'Аренда', description: '', periodDays: 1, amount: 2 }], store: [] },
}

function versionTwo(): GameState {
  const first: Location = {
    ...(structuredClone(legacy.location) as Location),
    id: 'location-1', name: 'Первая', level: 'kiosk',
    purchasePrice: 5, salePrice: 20,
    accruals: [{ id: 'debt', day: 1, name: 'Долг', amount: 3, paid: false }],
    products: [{ productId: 'water', lots: [{ quantity: 3, price: 5 }], currentMarkup: 30, futureMarkup: 45, demand: [{ day: 0, sold: 1, unfulfilled: 0 }] }],
  }
  first.orders[1] = {
    ...first.orders[1]!, lines: [{ productId: 'water', quantity: 4, unitPrice: 5 }], source: 'auto',
    forecast: {
      version: 1, day: 1, hour: 10, arrivalDay: 2,
      daily: { source: 'initial', initial: 5, value: 5, days: [], resetDay: null, eligibleFromDay: 0, windowStartDay: 0, windowEndDay: 0 },
      demandUntilArrival: 5, inbound: 0, stock: 9, projected: 4, minimum: 8, quantity: 4, unitPrice: 5,
    },
  }
  const second: Location = {
    ...structuredClone(first), id: 'location-2', name: 'Вторая', cash: 40, reserved: 0, orders: [],
    purchasePrice: 7, salePrice: 30, lots: [{ quantity: 2, price: 7 }],
    accruals: [{ id: 'paid', day: 1, name: 'Оплачено', amount: 4, paid: true }],
  }
  return {
    ...structuredClone(legacy), version: 2, location: first, locations: [first, second], selectedLocationId: first.id,
    entries: [...legacy.entries.map(row => ({ ...row, locationId: first.id })),
      { id: '000000000005-00000004', locationId: second.id, day: 1, kind: 'Примечание', amount: 0, quantity: 0, cashDelta: 0, stockDelta: 0, detail: 'Не менять число 123 в произвольном тексте' }],
    visitors: [{ id: 'visit', locationId: first.id!, day: 1, minute: 610, status: 'completed' }],
    randomState: 42, eventCursor: 1,
  }
}

function repository(label: string): IndexedDbRepository {
  return new IndexedDbRepository(`money-${label}-${crypto.randomUUID()}`)
}

const recordedVisitId = 'recorded-legacy-visit'
function versionTwoWithVisit():GameState {
  const state = versionTwo()
  const sale = state.entries.find(entry => entry.kind === 'Продажа')!
  sale.hour = 10
  sale.visitId = recordedVisitId
  state.visitors!.push({
    id:recordedVisitId, locationId:sale.locationId!, day:1, minute:600, status:'completed',
    result:{
      outcome:'purchase', amount:20, entryIds:[sale.id],
      items:[{ productId:null, name:'Чай', requested:1, sold:1, unfulfilled:0, unitPrice:20, amount:20 }],
    },
  })
  return state
}
const recordedVisit = (state:GameState) => state.visitors!.find(visit => visit.id === recordedVisitId)!
const recordedSale = (state:GameState) => state.entries.find(entry => entry.visitId === recordedVisitId)!

describe('миграция денежных сохранений в числовые кредиты версии 3', () => {
  it('scale100 переносит деньги результата визита и связанной продажи точно, не меняет источник и выдерживает JSON/reload', async () => {
    const source = versionTwoWithVisit(), before = structuredClone(source)
    const prepared = migrateMoneyState(source, 100)
    expect(source).toEqual(before)
    const repo = repository('visit-result-scale100')
    await repo.save(source, null)
    const migrated = await new GameService(repo, oldConfig).initialize()
    expect(migrated).toEqual(prepared)
    const visit = recordedVisit(migrated), sale = recordedSale(migrated)
    expect(visit).toEqual({
      id:recordedVisitId, locationId:'location-1', day:1, minute:600, status:'completed',
      result:{ outcome:'purchase', amount:0.2, entryIds:[recordedSale(source).id], items:[
        { productId:null, name:'Чай', requested:1, sold:1, unfulfilled:0, unitPrice:0.2, amount:0.2 },
      ] },
    })
    expect(sale).toMatchObject({ id:recordedSale(source).id, visitId:recordedVisitId, locationId:'location-1', day:1, hour:10, kind:'Продажа', quantity:1, stockDelta:-1, amount:0.2, cashDelta:0.2, detail:'Себестоимость 0.05' })
    expect(visit.result!.entryIds).toEqual(migrated.entries.filter(entry => entry.visitId === visit.id).map(entry => entry.id))
    expect(migrated.visitors!.find(item => item.id === 'visit')!.result).toBeUndefined()
    expect(source).toEqual(before)
    expect(await repo.load()).toEqual(migrated)
    expect(await new GameService(repo, oldConfig).initialize()).toEqual(migrated)

    const json = JSON.parse(JSON.stringify(migrated)) as GameState
    expect(json).toEqual(migrated)
    const jsonRepo = repository('visit-result-json')
    await jsonRepo.save(json, null)
    const reloaded = await new GameService(jsonRepo, oldConfig).initialize()
    expect(reloaded).toEqual(migrated)
    expect(recordedVisit(reloaded)).toEqual(visit)
    expect(recordedSale(reloaded)).toEqual(sale)
    expect(reloaded.revision).toBe(source.revision + 1)
  })

  it.each([
    { label:'сумма результата', corrupt:(state:GameState) => { recordedVisit(state).result!.amount = 21 } },
    { label:'нечисловая цена товара', corrupt:(state:GameState) => { recordedVisit(state).result!.items[0]!.unitPrice = Infinity } },
    { label:'сумма связанной продажи', corrupt:(state:GameState) => { recordedSale(state).amount = 21 } },
    { label:'повторная ссылка', corrupt:(state:GameState) => { recordedVisit(state).result!.entryIds.push(recordedSale(state).id) } },
    { label:'ссылка на отсутствующую запись', corrupt:(state:GameState) => { recordedVisit(state).result!.entryIds = ['missing-entry'] } },
    { label:'пропущенная ссылка на продажу', corrupt:(state:GameState) => { recordedVisit(state).result!.entryIds = [] } },
    { label:'requested не равен sold+unfulfilled', corrupt:(state:GameState) => { recordedVisit(state).result!.items[0]!.requested = 2 } },
    { label:'результат у scheduled визита', corrupt:(state:GameState) => { recordedVisit(state).status = 'scheduled' } },
  ])('повреждённый Visit.result: $label отклоняется атомарно до миграционной записи', async ({ corrupt }) => {
    const source = versionTwoWithVisit()
    corrupt(source)
    const before = structuredClone(source), repo = repository('invalid-visit-result')
    await repo.save(source, null)
    const save = vi.spyOn(repo, 'save')
    const service = new GameService(repo, oldConfig)
    await expect(service.initialize()).rejects.toThrow()
    expect(service.state).toBeNull()
    expect(save).not.toHaveBeenCalled()
    expect(await repo.load()).toEqual(before)
    expect(source).toEqual(before)
    save.mockRestore()
  })

  it('масштаб 1 сохраняет покупательную способность и историческую цену v1', async () => {
    const source = structuredClone(legacy) as GameState
    const before = structuredClone(source)
    const repo = repository('v1')
    await repo.save(source, null)
    const state = await new GameService(repo, testConfig).initialize()
    expect(state.version).toBe(4)
    expect(state.revision).toBe(source.revision + 1)
    expect(state.owner).toBe(500)
    expect(state.location).toMatchObject({ cash: 370, reserved: 20, lots: [{ quantity: 9, price: 5 }] })
    expect(state.entries.map(row => [row.id, row.amount, row.cashDelta, row.detail])).toEqual(source.entries.map(row => [row.id, row.amount, row.cashDelta, row.detail]))
    expect(await repo.load()).toEqual(state)
    expect(source).toEqual(before)
  })

  it('масштабирует все точки, заказы, партии, долги и денежное evidence v2, сохраняя количества и историю', async () => {
    const source = versionTwo()
    const before = structuredClone(source)
    const repo = repository('v2')
    await repo.save(source, null)
    const migrated = await new GameService(repo, oldConfig).initialize()
    expect(migrated).toMatchObject({ version: 4, revision: source.revision + 1, owner: 5, selectedLocationId: 'location-1', day: 1, hour: 10, randomState: 42, eventCursor: 1 })
    expect(migrated.locations![0]).toMatchObject({ cash: 3.7, reserved: 0.2, purchasePrice: 0.05, salePrice: 0.2, lots: [{ quantity: 9, price: 0.05 }], accruals: [{ amount: 0.03, paid: false }], products: [{ lots: [{ quantity: 3, price: 0.05 }], currentMarkup: 30, futureMarkup: 45 }] })
    expect(migrated.locations![1]).toMatchObject({ cash: 0.4, purchasePrice: 0.07, salePrice: 0.3, lots: [{ quantity: 2, price: 0.07 }], accruals: [{ amount: 0.04, paid: true }] })
    expect(migrated.location).toEqual(migrated.locations![0])
    expect(migrated.location!.orders[1]).toMatchObject({ quantity: 4, amount: 0.2, arrivalDay: 2, lines: [{ quantity: 4, unitPrice: 0.05 }], forecast: { quantity: 4, unitPrice: 0.05, stock: 9, minimum: 8, daily: { initial: 5, value: 5 } } })
    expect(migrated.entries.map(row => [row.id, row.amount, row.cashDelta, row.stockDelta, row.detail])).toEqual(source.entries.map(row => [row.id, row.amount / 100, row.cashDelta / 100, row.stockDelta, row.kind === 'Продажа' ? 'Себестоимость 0.05' : row.detail]))
    expect(migrated.visitors).toEqual(source.visitors)
    expect(source).toEqual(before)
    // Historic rows have revisions <= snapshot revision: an incremental-only
    // journal save would leave their old values in IndexedDB.
    expect(await repo.load()).toEqual(migrated)
  })

  it('повторная загрузка текущей v4 не меняет суммы, историю или ревизию и применяет денежный config один раз', async () => {
    const repo = repository('idempotent')
    await repo.save(versionTwo(), null)
    const first = await new GameService(repo, oldConfig).initialize()
    const service = new GameService(repo, oldConfig)
    expect(await service.initialize()).toEqual(first)
    const ordered = await service.dispatch({ type: 'order-products', lines: [{ productId: 'water', quantity: 1 }], arrivalDay: 2 })
    expect(ordered.location!.orders.at(-1)).toMatchObject({ amount: 0.05, lines: [{ unitPrice: 0.05 }] })
    expect(ordered.location!.reserved).toBe(0.25)
    expect(await new GameService(repo, oldConfig).initialize()).toEqual(ordered)
  })

  it('преобразованный config сохраняет стоимость открытия, регулярных расходов и поставки', async () => {
    const repo = repository('config')
    const source = versionTwo()
    source.location!.accruals = []
    await repo.save(source, null)
    const service = new GameService(repo, oldConfig)
    await service.initialize()
    const opened = await service.dispatch({ type: 'open' })
    expect(opened.owner).toBe(4)
    const selected = await service.dispatch({ type: 'select-location', id: 'location-1' })
    expect(selected.location!.orders[1]!.amount).toBe(0.2)
    const next = await service.dispatch({ type: 'next-day' })
    expect(next.location!.accruals!.find(row => row.name === 'Аренда')!.amount).toBe(0.02)
    expect(next.location!.orders[1]!.status).toBe('delivered')
    expect(next.location!.reserved).toBe(0)
    expect(next.entries.findLast(row => row.kind === 'Поставка')!.amount).toBe(0.2)
  })

  it('не сохраняет непредставимую миграцию и оставляет исходные снимок и журнал для восстановления', async () => {
    const repo = repository('precision')
    const source = versionTwo()
    source.owner = 1
    await repo.save(source, null)
    const invalidScale = { ...oldConfig, retail: { ...oldConfig.retail!, minorUnitsPerKrd: 3 } }
    const service = new GameService(repo, invalidScale)
    await expect(service.initialize()).rejects.toThrow()
    expect(service.state).toBeNull()
    expect(await repo.load()).toEqual(source)
  })

  it('ошибка миграционной записи не публикует состояние и допускает безопасный reload', async () => {
    const repo = repository('write-error')
    const source = versionTwo()
    await repo.save(source, null)
    const save = vi.spyOn(repo, 'save').mockRejectedValueOnce(new Error('Не удалось сохранить игру'))
    const service = new GameService(repo, oldConfig)
    await expect(service.initialize()).rejects.toThrow('Не удалось сохранить')
    expect(service.state).toBeNull()
    expect(await repo.load()).toEqual(source)
    save.mockRestore()
    const recovered = await new GameService(repo, oldConfig).initialize()
    expect(recovered.version).toBe(4)
    expect(recovered.owner).toBe(5)
  })

  it('две вкладки не коммитят миграцию поверх уже победившей ревизии', async () => {
    const repo = repository('tabs')
    const source = versionTwo()
    await repo.save(source, null)
    let release!: () => void
    let loaded!: () => void
    const ready = new Promise<void>(resolve => { loaded = resolve })
    const gate = new Promise<void>(resolve => { release = resolve })
    const staleRepository = {
      load: async () => { const stale = await repo.load(); loaded(); await gate; return stale },
      save: (state: GameState, expected: number | null) => repo.save(state, expected),
    }
    const stale = new GameService(staleRepository, oldConfig)
    const staleInitialization = stale.initialize()
    await ready
    const winner = await new GameService(repo, oldConfig).initialize()
    release()
    await expect(staleInitialization).rejects.toThrow('другой вкладке')
    expect(stale.state).toBeNull()
    expect(await repo.load()).toEqual(winner)
    expect(winner.revision).toBe(source.revision + 1)
  })

  it('ошибка транзакции после дробного результата откатывает снимок и весь журнал', async () => {
    const repo = repository('abort')
    await repo.save(versionTwo(), null)
    const service = new GameService(repo, oldConfig)
    const initial = await service.initialize()
    expect(initial.version).toBe(4)
    const changed = structuredClone(initial)
    changed.revision++
    changed.owner = 4.9
    changed.location!.cash = 3.8
    changed.entries.push({ id: `${String(changed.revision).padStart(12, '0')}-99999999`, locationId: changed.location!.id, day: changed.day, kind: 'Пополнение', amount: 0.1, quantity: 0, cashDelta: 0.1, stockDelta: 0, detail: 'Ошибка клонирования' })
    Object.assign(changed.entries.at(-1)!, { uncloneable: () => 1 })
    await expect(repo.save(changed, initial.revision)).rejects.toThrow('Не удалось сохранить')
    expect(await repo.load()).toEqual(initial)
    expect(service.state).toEqual(initial)
  })

  it('отменённое действие с дробными суммами не меняет память, снимок и журнал', async () => {
    const repo = repository('signal')
    await repo.save(versionTwo(), null)
    const service = new GameService(repo, oldConfig)
    const initial = structuredClone(await service.initialize())
    expect(initial.version).toBe(4)
    const controller = new AbortController()
    controller.abort()
    await expect(service.dispatch({ type: 'transfer', direction: 'in', amount: 0.1 }, controller.signal)).rejects.toThrow()
    expect(service.state).toEqual(initial)
    expect(await repo.load()).toEqual(initial)
    const next = await service.dispatch({ type: 'transfer', direction: 'in', amount: 0.1 })
    expect(next.owner).toBe(4.9)
    expect(next.location!.cash).toBe(3.8)
    expect(await new GameService(repo, oldConfig).initialize()).toEqual(next)
  })

  for (const version of [1, 2]) {
    it.each([1, 100])(`opaque текст себестоимости v${version} сохраняется при масштабе %s и reload с прежним cost=0`, async scale => {
      const source = version === 1 ? structuredClone(legacy) as GameState : versionTwo()
      const sale = source.entries.find(entry => entry.kind === 'Продажа')!
      sale.detail = 'Себестоимость 5 · row-1'
      const before = structuredClone(source)
      const repo = repository(`opaque-v${version}-scale${scale}`)
      await repo.save(source, null)
      const settings = scale === 1 ? testConfig : oldConfig
      const migrated = await new GameService(repo, settings).initialize()
      expect(migrated.version).toBe(4)
      expect(migrated.entries.find(entry => entry.id === sale.id)).toMatchObject({ amount: 20 / scale, cashDelta: 20 / scale, detail: 'Себестоимость 5 · row-1' })
      expect(periodSummary(migrated.entries, migrated.location!.id)).toMatchObject({ revenue: 20 / scale, cost: 0, profit: 20 / scale })
      expect(await repo.load()).toEqual(migrated)
      expect(await new GameService(repo, settings).initialize()).toEqual(migrated)
      expect(source).toEqual(before)
    })
  }

  it.each(['delivered', 'failed', 'forecast'] as const)('повреждённый исторический заказ %s не публикуется и не переписывает сохранение', async field => {
    const source = versionTwo()
    source.version = 3
    const order = source.location!.orders[0]!
    if (field === 'forecast') {
      order.forecast = structuredClone(source.location!.orders[1]!.forecast!)
      order.forecast.unitPrice = Infinity
    } else {
      order.status = field
      order.amount = 0.0000001
    }
    const repo = repository(`invalid-history-${field}`)
    await repo.save(source, null)
    const service = new GameService(repo, testConfig)
    await expect(service.initialize()).rejects.toThrow(field === 'forecast' ? 'цена сохранённого прогноза' : 'сумма заказа')
    expect(service.state).toBeNull()
    expect(await repo.load()).toEqual(source)
  })

  for (const scale of [1, 100]) {
    it.each([
      ['5', 5], ['  Себестоимость 5', 5], ['Себестоимость 0x10', 16],
      ['0b11', 3], ['5Себестоимость ', 5],
    ] as const)(`legacy detail %j мигрирует при масштабе ${scale} с историческим cost=%s и не масштабируется повторно`, async (detail, oldCost) => {
      const source = versionTwo()
      const sale = source.entries.find(entry => entry.kind === 'Продажа')!
      sale.detail = detail
      const before = structuredClone(source)
      const repo = repository(`legacy-detail-scale${scale}`)
      await repo.save(source, null)
      const settings = scale === 1 ? testConfig : oldConfig
      const migrated = await new GameService(repo, settings).initialize()
      const migratedCost = oldCost / scale
      const expectedDetail = scale === 1 ? detail : `Себестоимость ${migratedCost}`
      expect(migrated.entries.find(entry => entry.id === sale.id)).toMatchObject({ detail: expectedDetail, amount: 20 / scale, cashDelta: 20 / scale })
      const summary = periodSummary(migrated.entries, migrated.location!.id)
      expect(summary.cost).toBe(migratedCost)
      // Compare integer hundredths independently; avoid binary subtraction in the oracle.
      expect(summary.profit).toBe((20 - oldCost) / scale)
      expect(summary.revenue).toBe(20 / scale)
      expect(await repo.load()).toEqual(migrated)
      const reloaded = await new GameService(repo, settings).initialize()
      expect(reloaded).toEqual(migrated)
      expect(periodSummary(reloaded.entries, reloaded.location!.id)).toEqual(summary)
      expect(source).toEqual(before)
    })

    it.each(['Infinity', 'Себестоимость Infinity', '-Infinity', 'Себестоимость 0x20000000000001'])
      (`непредставимый legacy detail %j при масштабе ${scale} не публикует и не переписывает базу`, async detail => {
        const source = versionTwo()
        source.entries.find(entry => entry.kind === 'Продажа')!.detail = detail
        const repo = repository(`invalid-detail-scale${scale}`)
        await repo.save(source, null)
        const settings = scale === 1 ? testConfig : oldConfig
        const service = new GameService(repo, settings)
        await expect(service.initialize()).rejects.toThrow()
        expect(service.state).toBeNull()
        expect(await repo.load()).toEqual(source)
      })
  }
})
