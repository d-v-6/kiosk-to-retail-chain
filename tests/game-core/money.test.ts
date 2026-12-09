import { expect, it } from 'vitest'
import { applyAction } from '../../src/game-core/actions'
import { newGame } from '../../src/game-core/game-state'
import { testConfig } from './test-config'
it('проверяет пустой старт, переводы и неприкосновенность резерва', () => { const empty=newGame(1000); expect(empty.location).toBeNull(); let s=applyAction(empty,{type:'open'},testConfig); s=applyAction(s,{type:'transfer',direction:'in',amount:400},testConfig); s=applyAction(s,{type:'order',quantity:20,arrivalDay:1},testConfig); const before=structuredClone(s);expect(()=>applyAction(s,{type:'transfer',direction:'in',amount:501},testConfig)).toThrow();expect(s).toEqual(before);expect(()=>applyAction(s,{type:'transfer',direction:'out',amount:301},testConfig)).toThrow(); expect(s).toEqual(before);expect(s.location?.cash).toBe(400); s=applyAction(s,{type:'transfer',direction:'out',amount:300},testConfig); expect(s.location).toMatchObject({cash:100,reserved:100}); expect(s.owner).toBe(800) })
