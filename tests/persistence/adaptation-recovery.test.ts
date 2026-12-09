import 'fake-indexeddb/auto'
import {expect,it} from 'vitest'
import {IndexedDbRepository} from '../../src/persistence/indexed-db-repository'
import {GameService} from '../../src/app/game-service'
import {testConfig} from '../game-core/test-config'
import {dailyForecast} from '../../src/game-core/demand'
it('сброс сохраняется и не удаляет историю',async()=>{const name=`adapt-${crypto.randomUUID()}`;const first=new GameService(new IndexedDbRepository(name),testConfig);await first.initialize();await first.dispatch({type:'open'});await first.dispatch({type:'transfer',direction:'in',amount:400});await first.dispatch({type:'order',quantity:20,arrivalDay:10});for(const customers of [6,8,10])await first.dispatch({type:'simulate',days:1,customers});expect(dailyForecast(first.state!,5)).toBe(8);const orders=structuredClone(first.state!.location!.orders),old=structuredClone(first.state!.entries),reserve=first.state!.location!.reserved;await first.dispatch({type:'reset-demand'});const after=await new GameService(new IndexedDbRepository(name),testConfig).initialize();expect(after.location?.demandResetDay).toBe(3);expect(after.location?.demandBeforeReset).toBe(8);expect(dailyForecast(after,5)).toBe(5);expect(after.entries).toEqual(old);expect(after.location!.orders).toEqual(orders);expect(after.location!.reserved).toBe(reserve)})
