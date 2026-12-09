import 'fake-indexeddb/auto'
import {expect,it} from 'vitest'
import {applyAction} from '../../src/game-core/actions'
import {GameService} from '../../src/app/game-service'
import {IndexedDbRepository} from '../../src/persistence/indexed-db-repository'
import {orderExplanation} from '../../src/game-core/forecast-evidence'
import {newGame} from '../../src/game-core/game-state'
import {testConfig} from '../game-core/test-config'
it('legacy после upgrade: оба маркера отсутствуют, repository восстанавливает локальный запрет',async()=>{let s=applyAction(newGame(1500),{type:'open'},testConfig);s=applyAction(s,{type:'transfer',direction:'in',amount:1000},testConfig);s=applyAction(s,{type:'order',quantity:100,arrivalDay:1},testConfig);s=applyAction(s,{type:'next-day'},testConfig);s=applyAction(s,{type:'start-trading'},testConfig);s=applyAction(s,{type:'sell',quantity:1},testConfig);s=applyAction(s,{type:'upgrade'},testConfig);delete s.lastManualSale;delete s.location!.lastManualSale;for(const loc of s.locations!)delete loc.lastManualSale;const entries=structuredClone(s.entries);const name=`legacy-upgrade-${crypto.randomUUID()}`,repo=new IndexedDbRepository(name);await repo.save(s,null);const service=new GameService(new IndexedDbRepository(name),testConfig);const loaded=await service.initialize();expect(loaded.location!.lastManualSale).toEqual({day:1,hour:10});expect(loaded.entries).toEqual(entries);await service.dispatch({type:'configure-auto',enabled:true,hour:10,minimum:200});const next=await service.dispatch({type:'next-day'});expect(next.location!.orders.filter(o=>o.source==='auto')).toEqual([]);const reloaded=await new GameService(repo,testConfig).initialize();expect(reloaded).toEqual(next);const checked=await service.dispatch({type:'start-trading'});expect(checked.location!.orders.filter(o=>o.source==='auto')).toHaveLength(1)})
it('исторический структурированный расчёт сохраняется без пересчёта после reset/reload',async()=>{const name=`forecast-history-${crypto.randomUUID()}`,repo=new IndexedDbRepository(name),service=new GameService(repo,testConfig);await service.initialize();await service.dispatch({type:'open'});await service.dispatch({type:'transfer',direction:'in',amount:400});service.state!.day=3;service.state!.location!.demand=[{day:0,sold:4,unfulfilled:2},{day:1,sold:8,unfulfilled:0},{day:2,sold:7,unfulfilled:3}];await service.dispatch({type:'configure-auto',enabled:true,hour:10,minimum:20});await service.dispatch({type:'simulate',days:1,customers:0});const order=structuredClone(service.state!.location!.orders[0]!);expect(order.forecast!.daily.value).toBe(8);await service.dispatch({type:'reset-demand'});const loaded=await new GameService(repo,testConfig).initialize();expect(loaded.location!.orders[0]).toEqual(order);expect(loaded.location!.orders[0]!.explanation).toContain('день 0: продано 4, не хватило 2, спрос 6');expect(loaded.location!.orders[0]!.forecast!.daily.resetDay).toBeNull()})

it('string-only legacy auto сохраняет исходную строку без forecast через persistence reset и два reload',async()=>{
 let state=applyAction(newGame(1000),{type:'open'},testConfig)
 state=applyAction(state,{type:'transfer',direction:'in',amount:400},testConfig)
 const explanation='Legacy auto: день 0, спрос 5, прогноз 3, минимум 5'
 const legacy={id:'legacy-auto-string-only',source:'auto' as const,status:'planned' as const,quantity:2,amount:10,arrivalDay:10,createdDay:0,createdHour:10,explanation}
 state.location!.orders.push(legacy);state.location!.reserved=10
 const entries=structuredClone(state.entries),name=`legacy-string-${crypto.randomUUID()}`,repo=new IndexedDbRepository(name)
 await repo.save(state,null)
 const service=new GameService(new IndexedDbRepository(name),testConfig),loaded=await service.initialize()
 expect(loaded.location!.orders).toEqual([legacy]);expect(Object.hasOwn(loaded.location!.orders[0]!,'forecast')).toBe(false)
 expect(orderExplanation(loaded.location!.orders[0]!)).toBe(explanation)
 await service.dispatch({type:'reset-demand'})
 const reloaded=await new GameService(new IndexedDbRepository(name),testConfig).initialize()
 expect(reloaded.location!.orders).toEqual([legacy]);expect(reloaded.location!.orders[0]!.explanation).toBe(explanation)
 expect(Object.hasOwn(reloaded.location!.orders[0]!,'forecast')).toBe(false);expect(orderExplanation(reloaded.location!.orders[0]!)).toBe(explanation)
 expect(reloaded.location!.cash).toBe(400);expect(reloaded.location!.reserved).toBe(10);expect(reloaded.entries).toEqual(entries)
 expect(reloaded.location!.demandResetDay).toBe(0)
})
