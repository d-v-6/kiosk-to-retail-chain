import { describe, expect, it } from 'vitest'
import { saleAfterCommit } from '../../src/components/scene-presentation'
import { newGame, type Entry, type GameState } from '../../src/game-core/game-state'
const entry = (id: string, locationId = 'location-1', quantity = 1): Entry => ({ id, locationId, kind: 'Продажа', quantity, amount: 20, cashDelta: 20, stockDelta: -quantity, detail: '', day: 1 })
const state = (entries: Entry[]): GameState => ({ ...newGame(1000), selectedLocationId: 'location-1', entries })
describe('transient scene sale after a committed action', () => {
  it('uses only a new sale for the selected location', () => {
    expect(saleAfterCommit(state([entry('old')]), state([entry('old'), entry('new')]))).toEqual({id:'new',locationId:'location-1'})
  })
  it('does not reconstruct a sale from history on loading or a non-sale action', () => {
    const historical = state([entry('old')])
    expect(saleAfterCommit(historical, {...historical, revision: 2})).toBeNull()
    expect(saleAfterCommit(historical, state([...historical.entries, {...entry('delivery'),kind:'Поставка'}]))).toBeNull()
  })
  it('never signals an unselected location or a location switch', () => {
    expect(saleAfterCommit(state([]), state([entry('other','location-2')]))).toBeNull()
    expect(saleAfterCommit(state([]), {...state([entry('other','location-2')]),selectedLocationId:'location-2'})).toBeNull()
  })
  it('coalesces a batch into a single latest sign without modifying the game', () => {
    const previous = state([entry('old')]), next = state([entry('old'),entry('1'),entry('2'),entry('3','location-2')])
    const snapshot = structuredClone(next)
    expect(saleAfterCommit(previous,next)).toEqual({id:'2',locationId:'location-1'})
    expect(next).toEqual(snapshot)
  })
  it('requires a positive completed sale', () => {
    expect(saleAfterCommit(state([]),state([entry('empty','location-1',0)]))).toBeNull()
  })
})
