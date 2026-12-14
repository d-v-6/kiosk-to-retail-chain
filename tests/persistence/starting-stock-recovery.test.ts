import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { GameService } from '../../src/app/game-service'
import { applyAction } from '../../src/game-core/actions'
import { demoConfig, moneyConfig } from '../../src/game-core/game-config'
import { newGame, normalizeGame, type GameState } from '../../src/game-core/game-state'
import type { GameRepository } from '../../src/persistence/game-repository'
import { IndexedDbRepository } from '../../src/persistence/indexed-db-repository'

const config = moneyConfig(demoConfig)
class Memory implements GameRepository {
  value: GameState | null = null
  fail = false
  async load() { return structuredClone(this.value) }
  async save(next: GameState, revision: number | null) {
    if (this.fail) throw new Error('forced storage failure')
    if ((this.value?.revision ?? null) !== revision) throw new Error('conflict')
    this.value = structuredClone(next)
  }
}
const database = () => `starting-stock-${crypto.randomUUID()}`

describe('paid first-opening stock across persistence boundaries', () => {
  it('charges once, restores the exact order and inventory, and rejects another first-opening purchase after reload', async () => {
    const name = database(), repository = new IndexedDbRepository(name)
    const service = new GameService(repository, demoConfig)
    const initial = await service.initialize()
    expect(initial).toMatchObject({ owner: 1250, startingStockEligible: true })
    const opened = await service.dispatch({ type: 'open', name: 'Первая', startingStock: true })
    expect(opened.owner).toBe(0)
    expect(opened.location).toMatchObject({ cash: 182, reserved: 0, startingKioskProfile: true })
    expect(opened.location!.orders).toHaveLength(1)
    expect(opened.location!.orders[0]).toMatchObject({ amount: 968, quantity: 98, status: 'delivered', arrivalDay: 0 })
    expect(opened.location!.products!.reduce((sum, item) => sum + item.lots.reduce((quantity, lot) => quantity + lot.quantity, 0), 0)).toBe(98)
    expect(opened.entries.filter(entry => entry.kind === 'Поставка').reduce((sum, entry) => sum + entry.amount, 0)).toBe(968)
    expect(opened.startingStockEligible).toBeUndefined()
    const resumed = new GameService(new IndexedDbRepository(name), demoConfig)
    expect(await resumed.initialize()).toEqual(opened)
    await expect(resumed.dispatch({ type: 'open', name: 'Повтор', startingStock: true })).rejects.toThrow('недоступна')
    expect(resumed.state).toEqual(opened)
    expect(await repository.load()).toEqual(opened)
    // The opening exception does not change ordinary order lead time.
    await expect(resumed.dispatch({ type: 'order-products', lines: [{ productId: 'water', quantity: 1 }], arrivalDay: 0 })).rejects.toThrow('Ближайшая поставка')
    expect(await repository.load()).toEqual(opened)
  })

  it('does not consume the offer, debit the owner or publish goods when the repository rejects the atomic opening', async () => {
    const repository = new Memory(), service = new GameService(repository, demoConfig)
    const before = structuredClone(await service.initialize())
    const persistedBefore = await repository.load()
    repository.fail = true
    await expect(service.dispatch({ type: 'open', name: 'Первая', startingStock: true })).rejects.toThrow('forced storage failure')
    expect(service.state).toEqual(before)
    expect(await repository.load()).toEqual(persistedBefore)
    repository.fail = false
    const opened = await service.dispatch({ type: 'open', name: 'Первая', startingStock: true })
    expect(opened.location!.cash).toBe(182)
    expect(opened.location!.orders).toHaveLength(1)
  })

  it('leaves old unopened and progressed saves intact and never adds new-owner money or a starter entitlement', async () => {
    let progressed = applyAction(newGame(1100, { initialMinute: 510, randomSeed: 17 }), { type: 'open', name: 'Старая' }, config)
    progressed = applyAction(progressed, { type: 'transfer', direction: 'in', amount: 500 }, config)
    progressed = applyAction(progressed, { type: 'order-products', lines: [{ productId: 'milk', quantity: 4 }], arrivalDay: 1 }, config)
    for (const old of [normalizeGame(newGame(1100, { initialMinute: 510, randomSeed: 5 })), progressed]) {
      const repository = new IndexedDbRepository(database())
      await repository.save(old, null)
      const service = new GameService(repository, demoConfig)
      const loaded = await service.initialize()
      expect(loaded).toEqual(old)
      expect(loaded.startingStockEligible).toBeUndefined()
      expect(loaded.location?.startingKioskProfile).toBeUndefined()
      await expect(service.dispatch({ type: 'open', name: 'Нельзя получить льготу', startingStock: true })).rejects.toThrow('недоступна')
      expect(await repository.load()).toEqual(old)
      expect(service.state).toEqual(old)
    }
  })

  it('plain opening keeps manual funding and orders, consumes the offer, and reset starts a genuinely new owner', async () => {
    const repository = new IndexedDbRepository(database()), service = new GameService(repository, demoConfig)
    await service.initialize()
    const plain = await service.dispatch({ type: 'open', name: 'Без комплекта' })
    expect(plain.owner).toBe(1150)
    expect(plain.location!.cash).toBe(0)
    expect(plain.location!.orders).toEqual([])
    expect(plain.startingStockEligible).toBeUndefined()
    const funded = await service.dispatch({ type: 'transfer', direction: 'in', amount: 100 })
    expect(funded.owner).toBe(1050)
    expect(funded.location!.cash).toBe(100)
    await expect(service.dispatch({ type: 'open', startingStock: true })).rejects.toThrow('недоступна')
    await service.pause()
    const reset = await service.reset()
    expect(reset.owner).toBe(1250)
    expect(reset.startingStockEligible).toBe(true)
    expect(reset.locations).toEqual([])
    expect(reset.entries).toEqual([])
    await service.resume()
    const reopened = await service.dispatch({ type: 'open', name: 'Новая игра', startingStock: true })
    expect(reopened.location!.cash).toBe(182)
    expect(reopened.location!.orders).toHaveLength(1)
  })
})
