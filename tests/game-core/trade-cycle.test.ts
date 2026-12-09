import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { applyAction } from '../../src/game-core/actions'
import { testConfig } from './test-config'
import { newGame, stock } from '../../src/game-core/game-state'
describe('торговый цикл', () => {
  it('от чистого старта до сверяемой продажи', () => {
    let s = newGame(1000); expect(s.location).toBeNull()
    s = applyAction(s, {type:'open'}, testConfig); s = applyAction(s, {type:'transfer', direction:'in', amount:400}, testConfig)
    s = applyAction(s, {type:'order', quantity:20, arrivalDay:1}, testConfig)
    expect(s.location).toMatchObject({cash:400,reserved:100}); expect(stock(s)).toBe(0)
    expect(() => applyAction(s, {type:'transfer', direction:'out', amount:301}, testConfig)).toThrow()
    s = applyAction(s,{type:'next-day'},testConfig); expect(s.location).toMatchObject({cash:300,reserved:0}); expect(stock(s)).toBe(20)
    s = applyAction(s,{type:'next-day'},testConfig); expect(s.location?.cash).toBe(300); expect(stock(s)).toBe(20); s = applyAction(s,{type:'start-trading'},testConfig); s = applyAction(s,{type:'sell',quantity:10},testConfig); expect(s.location?.cash).toBe(500); expect(stock(s)).toBe(10); expect(s.owner).toBe(500)
    expect(s.entries.at(-1)).toMatchObject({amount:200,cashDelta:200,stockDelta:-10,detail:'Себестоимость 50'})
    expect(() => applyAction(s,{type:'sell',quantity:11},testConfig)).toThrow()
  })
  it('ограничивает дату на границе и не меняет заказ при нехватке', () => {
    let s=applyAction(newGame(1000),{type:'open'},testConfig); s=applyAction(s,{type:'transfer',direction:'in',amount:400},testConfig)
    s.hour=18; expect(applyAction(s,{type:'order',quantity:1,arrivalDay:1},testConfig).location?.reserved).toBe(5)
    s.hour=18 + 1/60; const before=structuredClone(s);expect(() => applyAction(s,{type:'order',quantity:1,arrivalDay:1},testConfig)).toThrow(); expect(() => applyAction(s,{type:'order',quantity:100,arrivalDay:2},testConfig)).toThrow('Недостаточно средств');expect(s).toEqual(before)
  })
  it('учитывает FIFO при разных ценах',()=>{ let s=applyAction(newGame(1000),{type:'open'},testConfig); s.location!.lots=[{quantity:10,price:5},{quantity:10,price:8}]; s=applyAction(s,{type:'sell',quantity:12},testConfig); expect(s.entries.at(-1)?.detail).toBe('Себестоимость 66'); expect(s.location?.lots[1]?.quantity).toBe(8) })
})
it('новый сервис загружает сохранённые кассу, остаток и журнал', async () => {
  const { IndexedDbRepository } = await import('../../src/persistence/indexed-db-repository')
  const { GameService } = await import('../../src/app/game-service')
  const name = `cycle-${Math.random()}`
  const first = new GameService(new IndexedDbRepository(name), testConfig)
  await first.initialize()
  await first.dispatch({type:'open'}); await first.dispatch({type:'transfer',direction:'in',amount:400})
  await first.dispatch({type:'order',quantity:20,arrivalDay:1}); await first.dispatch({type:'next-day'}); await first.dispatch({type:'start-trading'}); await first.dispatch({type:'sell',quantity:10})
  const restored = await new GameService(new IndexedDbRepository(name), testConfig).initialize()
  expect(restored.owner).toBe(500); expect(restored.location?.cash).toBe(500); expect(stock(restored)).toBe(10); expect(restored.entries).toHaveLength(4)
})
