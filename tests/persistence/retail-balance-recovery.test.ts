import { describe, expect, it } from 'vitest'
import { GameService } from '../../src/app/game-service'
import type { Action } from '../../src/game-core/actions'
import { productOrderForecast } from '../../src/game-core/auto-replenishment'
import { demoConfig, type GameConfig } from '../../src/game-core/game-config'
import { newGame, validateGameState, type GameState } from '../../src/game-core/game-state'
import { periodSummary } from '../../src/game-core/period-summary'
import type { GameRepository } from '../../src/persistence/game-repository'
import oldRetail from '../fixtures/retail-two-products-v4.json'

// Captured before the balance change with the cf4d263 two-SKU configuration.
// This controlled fixture has no random visitors/expenses; its water purchase
// price changed from 5 to 6 for one historical order, then returned to 5.
// It retains delivered lots, pending auto-order forecasts and a completed visit.
const oldState = () => structuredClone(oldRetail) as GameState
class Memory implements GameRepository {
  value:GameState | null
  fail = false
  saves = 0
  constructor(value:GameState | null = null) { this.value = structuredClone(value) }
  async load() { return structuredClone(this.value) }
  async save(state:GameState, revision:number | null) {
    this.saves++
    if(this.fail) throw new Error('forced storage failure')
    if((this.value?.revision ?? null) !== revision) throw new Error('conflict')
    this.value = structuredClone(state)
  }
}

const fixtureBytes = JSON.stringify(oldRetail)
describe('retail save across demo balance changes', () => {
  it('loads the old two-product save and adds the new catalog exactly once without rewriting history', async () => {
    const source = oldState(), repository = new Memory(source), service = new GameService(repository, demoConfig)
    const loaded = await service.initialize()
    expect(loaded.location!.products).toEqual(source.location!.products)
    expect(loaded.entries).toEqual(source.entries)
    expect(repository.saves).toBe(0)

    const expanded = await service.dispatch({type:'set-markup', productId:'water', markup:40})
    expect(expanded.location!.products!.map(product => product.productId)).toEqual(demoConfig.retail!.products.map(product => product.id))
    expect(expanded.location!.products!.slice(0,2)).toEqual(source.location!.products)
    expect(expanded.location!.products!.slice(2)).toEqual(demoConfig.retail!.products.slice(2).map(product => ({
      productId:product.id, lots:[], currentMarkup:demoConfig.retail!.markup.initial,
      futureMarkup:demoConfig.retail!.markup.initial, demand:[],
    })))
    expect(expanded.location).toMatchObject({cash:752.5, reserved:84, orders:source.location!.orders})
    expect(expanded.entries).toEqual(source.entries)
    expect(expanded.visitors).toEqual(source.visitors)
    expect(expanded.randomState).toBe(source.randomState)

    const reloaded = new GameService(repository, demoConfig)
    expect(await reloaded.initialize()).toEqual(expanded)
    const repeated = await reloaded.dispatch({type:'set-markup', productId:'water', markup:40})
    expect(repeated.location!.products).toEqual(expanded.location!.products)
    expect(new Set(repeated.location!.products!.map(product => product.productId)).size).toBe(demoConfig.retail!.products.length)
    expect(JSON.stringify(oldRetail)).toBe(fixtureBytes)
  })

  it('does not publish catalog expansion or money changes when persistence rejects, and retries once', async () => {
    const repository = new Memory(oldState()), service = new GameService(repository, demoConfig)
    const before = structuredClone(await service.initialize())
    repository.fail = true
    await expect(service.dispatch({type:'set-markup', productId:'water', markup:40})).rejects.toThrow('forced storage failure')
    expect(service.state).toEqual(before)
    expect(repository.value).toEqual(before)
    repository.fail = false
    const accepted = await service.dispatch({type:'set-markup', productId:'water', markup:40})
    expect(accepted.revision).toBe(before.revision + 1)
    expect(accepted.location!.products).toHaveLength(demoConfig.retail!.products.length)
    expect(accepted.location!.cash).toBe(before.location!.cash)
    expect(accepted.location!.reserved).toBe(before.location!.reserved)
    expect(accepted.entries).toEqual(before.entries)
    expect(await new GameService(repository, demoConfig).initialize()).toEqual(accepted)
  })

  it('honors old order prices, FIFO costs and forecast snapshots under repricing and reload', async () => {
    // Deliberate price shock isolates the persistence contract even where demo
    // retains an old price anchor. Disable unrelated demand/expenses, not FIFO.
    const config:GameConfig = {
      ...demoConfig, expenses:{kiosk:[],store:[]},
      retail:{...demoConfig.retail!, customersPerDay:{kiosk:0,store:0}, products:demoConfig.retail!.products.map(product => ({
        ...product, basePrice:product.id === 'water' ? 7 : product.id === 'juice' ? 9 : product.basePrice,
      }))},
    }
    const source = oldState(), repository = new Memory(source), service = new GameService(repository, config)
    await service.initialize()
    const delivered = await service.dispatch({type:'advance-to', day:3, minute:540})
    expect(delivered.location).toMatchObject({cash:668.5, reserved:0})
    expect(delivered.location!.products!.find(product => product.productId === 'water')).toMatchObject({
      lots:[{quantity:3,price:5},{quantity:3,price:6},{quantity:4,price:5}], currentMarkup:40, futureMarkup:40,
    })
    expect(delivered.location!.products!.find(product => product.productId === 'juice')!.lots).toEqual([{quantity:2,price:8},{quantity:8,price:8}])
    expect(delivered.location!.orders.map(order => order.forecast)).toEqual(source.location!.orders.map(order => order.forecast))
    expect(delivered.entries.slice(source.entries.length).map(entry => [entry.kind,entry.amount,entry.cashDelta])).toEqual([
      ['Поставка',20,-20],['Поставка',64,-64],
    ])
    expect(productOrderForecast(delivered, config, 'water').unitPrice).toBe(7)

    const reloaded = new GameService(repository, config)
    expect(await reloaded.initialize()).toEqual(delivered)
    const sold = await reloaded.dispatch({type:'sell', productId:'water', quantity:4})
    expect(sold.location!.cash).toBe(707.7)
    expect(sold.location!.reserved).toBe(0)
    expect(sold.entries.at(-1)).toMatchObject({kind:'Продажа', quantity:4, amount:39.2, cashDelta:39.2, stockDelta:-4, detail:'Себестоимость 21'})
    expect(sold.location!.products!.find(product => product.productId === 'water')!.lots).toEqual([
      {quantity:0,price:5},{quantity:2,price:6},{quantity:4,price:5},
    ])
    expect(periodSummary(sold.entries, sold.location!.id, 3, 3)).toMatchObject({revenue:39.2,cost:21,profit:18.2,supplierOut:84,cashChange:-44.8})
    expect(sold.location!.orders.map(order => order.forecast)).toEqual(source.location!.orders.map(order => order.forecast))
    expect(() => validateGameState(sold,config.retail!.products,config.retail!.markup)).not.toThrow()
    expect(await new GameService(repository, config).initialize()).toEqual(sold)
  })

  it('replays the actual demo deterministically through opening, delivery and closure reload boundaries', async () => {
    const actions:Action[] = [
      {type:'open'}, {type:'transfer',direction:'in',amount:demoConfig.ownerStart-demoConfig.openingCost},
      {type:'order-products',lines:demoConfig.retail!.products.map(product => ({productId:product.id,quantity:2})),arrivalDay:1},
      {type:'advance-to',day:0,minute:540}, {type:'advance-to',day:0,minute:1080},
      {type:'advance-to',day:1,minute:539}, {type:'advance-time',minutes:1}, {type:'advance-to',day:1,minute:1080},
    ]
    async function run(reloads:Set<number>) {
      const repository = new Memory(newGame(demoConfig.ownerStart,{
        initialMinute:demoConfig.retail!.time.initialMinute, randomSeed:7391,
      }))
      let service = new GameService(repository,demoConfig)
      await service.initialize()
      for(const [index,action] of actions.entries()) {
        await service.dispatch(action)
        if(reloads.has(index)) {
          const before = structuredClone(service.state)
          service = new GameService(repository,demoConfig)
          expect(await service.initialize()).toEqual(before)
        }
      }
      return service.state!
    }
    const uninterrupted = await run(new Set()), reloaded = await run(new Set([3,5,6]))
    expect(reloaded).toEqual(uninterrupted)
    expect(reloaded.visitors!.filter(visit => visit.day === 1 && visit.status === 'completed').length).toBeGreaterThan(0)
    expect(reloaded.entries.some(entry => entry.kind === 'Продажа')).toBe(true)
    expect(reloaded.location!.orders[0]!.status).toBe('delivered')
    expect(reloaded.location!.accruals).toHaveLength(2)
    expect(() => validateGameState(reloaded,demoConfig.retail!.products,demoConfig.retail!.markup)).not.toThrow()
  })
})
