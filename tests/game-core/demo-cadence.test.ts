import { describe, expect, it } from 'vitest'
import { applyAction } from '../../src/game-core/actions'
import { demoConfig } from '../../src/game-core/game-config'
import { newGame, validateGameState, type GameState } from '../../src/game-core/game-state'

function opened(seed:number, level:'kiosk'|'store') {
  const retail = demoConfig.retail!
  let state = applyAction(newGame(demoConfig.ownerStart,{initialMinute:retail.time.initialMinute,randomSeed:seed}),{type:'open'},demoConfig)
  if(level === 'store') {
    state = applyAction(state,{type:'transfer',direction:'in',amount:demoConfig.ownerStart-demoConfig.openingCost},demoConfig)
    state = applyAction(state,{type:'upgrade'},demoConfig)
  }
  return state
}
const advance = (state:GameState, minute:number) => applyAction(state,{type:'advance-time',minutes:minute-Math.round(state.hour*60)},demoConfig)

describe('real demo visits at the unchanged default clock speed', () => {
  for(const level of ['kiosk','store'] as const) for(const seed of [1,2,7391]) {
    it(`${level}, seed ${seed}: visits span the trading day without long gaps`, () => {
      const retail = demoConfig.retail!, {startMinute,endMinute,dayRealSecondsPerHour} = retail.time
      const state = advance(opened(seed,level),startMinute)
      const minutes = state.visitors!.map(visit => visit.minute).sort((a,b) => a-b)
      expect(minutes.length).toBeGreaterThan(100)
      expect(minutes.every(minute => minute > startMinute && minute < endMinute)).toBe(true)
      const boundaries = [startMinute,...minutes,endMinute]
      const gaps = boundaries.slice(1).map((minute,index) => (minute-boundaries[index]!) * dayRealSecondsPerHour / 60).sort((a,b) => a-b)
      expect(gaps[Math.floor(gaps.length*.5)]).toBeLessThanOrEqual(30)
      expect(gaps[Math.floor(gaps.length*.95)]).toBeLessThanOrEqual(60)
      expect(gaps.at(-1)).toBeLessThanOrEqual(120)
      const third = (endMinute-startMinute)/3
      for(let index=0;index<3;index++) {
        expect(minutes.filter(minute => minute >= startMinute+index*third && minute < startMinute+(index+1)*third).length / minutes.length).toBeGreaterThanOrEqual(.2)
      }
      // Scheduling creates real pending visits, never revenue or completed results.
      expect(state.visitors!.every(visit => visit.status === 'scheduled' && visit.result === undefined)).toBe(true)
      expect(state.entries.some(entry => entry.kind === 'Продажа')).toBe(false)
    })
  }

  it('keeps requested baskets independent of stock and distinguishes empty visits from lost demand and actual sales', () => {
    const empty = opened(7391,'kiosk'), stocked = structuredClone(empty)
    stocked.location!.products!.forEach(product => { product.lots = [{quantity:100,price:5}] })
    const emptyEnd = advance(empty,demoConfig.retail!.time.endMinute), stockedEnd = advance(stocked,demoConfig.retail!.time.endMinute)
    const requests = (state:GameState) => state.visitors!.map(visit => ({
      id:visit.id,minute:visit.minute,status:visit.status,
      items:visit.result!.items.map(item => ({productId:item.productId,requested:item.requested})),
    }))
    expect(requests(emptyEnd)).toEqual(requests(stockedEnd))
    expect(emptyEnd.randomState).toBe(stockedEnd.randomState)
    expect(emptyEnd.visitors!.some(visit => visit.result?.outcome === 'no-demand')).toBe(true)
    expect(emptyEnd.visitors!.some(visit => visit.result?.outcome === 'unavailable')).toBe(true)
    expect(emptyEnd.visitors!.every(visit => visit.result!.amount === 0 && visit.result!.entryIds.length === 0)).toBe(true)
    expect(emptyEnd.entries.some(entry => entry.kind === 'Продажа')).toBe(false)
    const purchases = stockedEnd.visitors!.filter(visit => visit.result!.outcome === 'purchase')
    expect(purchases.length).toBeGreaterThan(0)
    expect(purchases.length).toBeLessThan(stockedEnd.visitors!.length)
    const sales = stockedEnd.entries.filter(entry => entry.kind === 'Продажа')
    expect(purchases.flatMap(visit => visit.result!.entryIds).sort()).toEqual(sales.map(entry => entry.id).sort())
    for(const state of [emptyEnd,stockedEnd]) expect(() => validateGameState(state,demoConfig.retail!.products,demoConfig.retail!.markup)).not.toThrow()
  })
})
