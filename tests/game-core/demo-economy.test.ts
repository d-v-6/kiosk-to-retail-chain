import { describe, expect, it } from 'vitest'
import { applyAction } from '../../src/game-core/actions'
import { purchaseProbability } from '../../src/game-core/demand'
import { demoConfig, levelDescriptor, levelTransition } from '../../src/game-core/game-config'
import { newGame, validateGameState, type GameState } from '../../src/game-core/game-state'
import { periodSummary } from '../../src/game-core/period-summary'
import scenarios from '../fixtures/demo-economy-seven-days.json'

// Independent fixed-decimal oracle: no production ledger arithmetic is reused.
function units(value:number):bigint {
  const text = String(value)
  expect(text).toMatch(/^-?\d+(?:\.\d{1,6})?$/)
  const negative = text.startsWith('-'), [whole,fraction=''] = (negative ? text.slice(1) : text).split('.')
  const result = BigInt(`${whole}${fraction.padEnd(6,'0')}`)
  return negative ? -result : result
}
const total = (values:number[]) => values.reduce((sum,value) => sum + units(value),0n)
function assertAccounting(state:GameState) {
  const location = state.location!, entries = state.entries.filter(entry => entry.locationId === location.id)
  const revenue = total(entries.filter(entry => entry.kind === 'Продажа').map(entry => entry.amount))
  const cogs = total(entries.filter(entry => entry.kind === 'Продажа').map(entry => {
    const match = /^Себестоимость (\d+(?:\.\d+)?)$/.exec(entry.detail)
    expect(match).not.toBeNull()
    return Number(match![1])
  }))
  const accrued = total(entries.filter(entry => entry.kind === 'Начисление').map(entry => entry.amount))
  const profit = revenue - cogs - accrued
  const unpaid = total((location.accruals ?? []).filter(expense => !expense.paid).map(expense => expense.amount))
  const capex = total(entries.filter(entry => entry.kind === 'Открытие' || entry.kind === 'Улучшение').map(entry => entry.amount))
  const inventory = location.products!.reduce((sum,product) => sum + product.lots.reduce((cost,lot) => cost + units(lot.price) * BigInt(lot.quantity),0n),0n)
  expect(units(location.cash)).toBe(total(entries.map(entry => entry.cashDelta)))
  expect(units(location.reserved)).toBe(total(location.orders.filter(order => order.status === 'planned').map(order => order.amount)))
  expect(units(location.cash) - units(location.reserved)).toBeGreaterThanOrEqual(0n)
  expect(units(state.owner) + units(location.cash) + inventory - unpaid).toBe(units(demoConfig.ownerStart) - capex + profit)
  expect(units(periodSummary(entries,location.id).profit)).toBe(profit)
  for(const product of location.products!) {
    const stockDelta = entries.filter(entry => entry.productId === product.productId).reduce((sum,entry) => sum + entry.stockDelta,0)
    expect(product.lots.reduce((sum,lot) => sum + lot.quantity,0)).toBe(stockDelta)
  }
  expect(() => validateGameState(state,demoConfig.retail!.products,demoConfig.retail!.markup)).not.toThrow()
  return {profit,unpaid,inventory}
}

describe('balanced demonstration economy', () => {
  it('offers at least fifteen distinct usable goods and exactly the kiosk-to-store progression', () => {
    const retail = demoConfig.retail!, products = retail.products
    expect(products.length).toBeGreaterThanOrEqual(15)
    expect(new Set(products.map(product => product.id)).size).toBe(products.length)
    expect(new Set(products.map(product => product.name)).size).toBe(products.length)
    expect(new Set(products.map(product => product.priceSensitivity)).size).toBeGreaterThan(5)
    for(const product of products) {
      expect(product.basePrice).toBeGreaterThan(0)
      expect(purchaseProbability(product,retail.markup.initial)).toBeGreaterThan(0)
      expect(purchaseProbability(product,retail.markup.max)).toBeLessThan(purchaseProbability(product,retail.markup.initial))
    }
    expect(levelTransition(demoConfig,'kiosk')?.to).toBe('store')
    expect(levelTransition(demoConfig,'store')).toBeNull()
    const minimumExpense = (level:'kiosk'|'store') => levelDescriptor(demoConfig,level).expenses.reduce((sum,rule) => sum + (rule.amount ?? rule.min!)/rule.periodDays,0)
    const maximumExpense = (level:'kiosk'|'store') => levelDescriptor(demoConfig,level).expenses.reduce((sum,rule) => sum + (rule.amount ?? rule.max!)/rule.periodDays,0)
    expect(minimumExpense('store')).toBeGreaterThan(maximumExpense('kiosk') * 2)
    expect(retail.time.dayRealSecondsPerHour).toBe(900)
    expect(retail.time.nightRealSecondsPerHour).toBe(225)
    expect(retail.maxUnitsPerProduct).toBe(1)
  })

  for(const scenario of scenarios.runs) {
    it(`replays ${scenario.strategy}, seed ${scenario.seed}: exact seven-day economics and inventory`, () => {
      const config = structuredClone(demoConfig), retail = config.retail!
      expect(retail.products.map(product => product.id)).toEqual(scenarios.productIds)
      let state = newGame(config.ownerStart,{initialMinute:retail.time.initialMinute,randomSeed:scenario.seed})
      const act = (action:Parameters<typeof applyAction>[1]) => { state = applyAction(state,action,config) }
      act({type:'open'})
      act({type:'transfer',direction:'in',amount:scenarios.initialTransfer})
      retail.products.forEach((product,index) => act({type:'set-markup',productId:product.id,markup:scenario.markups[index]!}))
      for(let day=0;day<scenarios.days;day++) {
        for(const decision of scenario.decisions.filter(decision => decision.day === day)) {
          if(decision.action === 'upgrade') act({type:'upgrade'})
          else if(decision.action === 'order') act({type:'order-products',lines:decision.lines!,arrivalDay:decision.arrivalDay!})
          else throw new Error(`Unexpected recorded decision ${decision.action}`)
        }
        act({type:'advance-time',minutes:retail.time.endMinute-Math.round(state.hour*60)})
        assertAccounting(state)
        if(day+1<scenarios.days) act({type:'advance-time',minutes:1440-retail.time.endMinute+retail.time.initialMinute})
      }
      const measured = assertAccounting(state), expected = scenario.expectedD7
      expect(measured.profit).toBe(units(expected.cumulativeProfit))
      expect(measured.unpaid).toBe(units(expected.unpaid))
      expect(measured.inventory).toBe(units(expected.inventoryCost))
      expect(state.location!.cash).toBe(expected.cash)
      expect(state.location!.reserved).toBe(expected.reserved)
      expect(periodSummary(state.entries,state.location!.id).revenue).toBe(expected.cumulativeRevenue)
      // These cases are independent, including when a single test is selected.
      // Broad success rates and tail sensitivity are assessed by the research matrix.
      const peerProfit = (strategy:string) => units(scenarios.runs.find(peer => peer.seed === scenario.seed && peer.strategy === strategy)!.expectedD7.cumulativeProfit)
      if(scenario.strategy === 'thoughtful') expect(measured.profit).toBeGreaterThan(peerProfit('default'))
      if(scenario.strategy === 'default') expect(measured.profit).toBeGreaterThan(0n)
      if(scenario.strategy === 'high-prices' || scenario.strategy === 'bad-assortment') expect(measured.profit).toBeLessThan(0n)
      if(scenario.strategy === 'early-upgrade') expect(measured.profit).toBeLessThan(peerProfit('thoughtful'))
    })
  }

})
