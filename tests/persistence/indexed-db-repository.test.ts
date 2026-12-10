import 'fake-indexeddb/auto'
import legacy from '../fixtures/legacy-single-location-v1.json'
import type {GameState} from '../../src/game-core/game-state'
import { expect, it } from 'vitest'
import { IndexedDbRepository } from '../../src/persistence/indexed-db-repository'
import { newGame } from '../../src/game-core/game-state'
import { applyAction } from '../../src/game-core/actions'
import { testConfig as demoConfig } from '../game-core/test-config'
it('сохраняет журнал атомарно и отклоняет устаревшую ревизию', async () => { const repo=new IndexedDbRepository(`test-${Math.random()}`); const initial=newGame(1000); await repo.save(initial,null); const changed=applyAction(initial,{type:'open'},demoConfig); await repo.save(changed,0); await expect(repo.save(initial,0)).rejects.toThrow('другой вкладке'); expect(await repo.load()).toEqual(changed) })
it('откатывает состояние и журнал при ошибке записи', async () => { const repo=new IndexedDbRepository(`abort-${Math.random()}`); const initial=newGame(1000); await repo.save(initial,null); const changed=applyAction(initial,{type:'open'},demoConfig); Object.assign(changed.entries[0]!, { invalid: () => 1 }); await expect(repo.save(changed,0)).rejects.toThrow('Не удалось сохранить'); expect(await repo.load()).toEqual(initial) })
it('новый репозиторий загружает полный сохранённый торговый цикл', async()=> { const name=`reload-${Math.random()}`; const repo=new IndexedDbRepository(name); let s=newGame(1000); await repo.save(s,null); for(const action of [{type:'open'},{type:'transfer',direction:'in',amount:400},{type:'order',quantity:20,arrivalDay:1},{type:'next-day'},{type:'start-trading'},{type:'sell',quantity:10}] as const){ const previous=s.revision; s=applyAction(s,action,demoConfig); await repo.save(s,previous) }; const restored=await new IndexedDbRepository(name).load(); expect(restored).toEqual(s); expect(restored?.location?.cash).toBe(500); expect(restored?.entries).toHaveLength(4) })
it('сохраняет и загружает большой журнал для сверки полного фильтра', async()=> { const {queryJournal}=await import('../../src/persistence/journal-query'); const name=`large-${Math.random()}`; const repo=new IndexedDbRepository(name); const state=newGame(1000); state.entries=Array.from({length:10000},(_,i)=>({id:`${String(i+1).padStart(12,'0')}-0`,day:i%2,kind:'Продажа',amount:20,quantity:1,cashDelta:20,stockDelta:-1,detail:'Чай'})); await repo.save(state,null); const restored=await new IndexedDbRepository(name).load(); expect(restored?.entries).toHaveLength(10000); const filtered=queryJournal(restored!.entries,{day:0,page:2}); expect(filtered.count).toBe(5000); expect(filtered.totals.cash).toBe(100000); expect(filtered.rows).toHaveLength(10);expect(filtered.rows.map(e=>e.id)).toEqual(Array.from({length:10},(_,i)=>`${String(9979-i*2).padStart(12,'0')}-0`)) })
it('открывает сохранение старого формата без удаления его записей', async()=> { const {GameService}=await import('../../src/app/game-service'); const name=`legacy-${Math.random()}`;const repo=new IndexedDbRepository(name);const old=structuredClone(legacy) as GameState;await repo.save(old,null);const loaded=await new GameService(new IndexedDbRepository(name)).initialize();expect(loaded.entries.map(e=>[e.id,e.detail,e.amount])).toEqual(old.entries.map(e=>[e.id,e.detail,e.amount]));expect(loaded.location?.cash).toBe(370);expect(loaded.location?.reserved).toBe(20);expect(loaded.location?.automation).toBeNull() })
it('восстанавливает долг и его сумму после сохранения и перезапуска', async()=> { const {closeExpenses}=await import('../../src/game-core/regular-expenses');const name=`debt-${Math.random()}`;const repo=new IndexedDbRepository(name);let s=applyAction(newGame(1000),{type:'open'},demoConfig);s=applyAction(s,{type:'transfer',direction:'in',amount:100},demoConfig);s.location!.reserved=80;closeExpenses(s,{...demoConfig,random:()=>0.5,expenses:{kiosk:[{name:'Аренда',description:'',periodDays:1,min:30,max:40}],store:[]}});await repo.save(s,null);const loaded=await new IndexedDbRepository(name).load();expect(loaded?.location?.accruals?.[0]).toMatchObject({amount:35,paid:false});expect(loaded?.location?.reserved).toBe(80);expect(loaded?.entries.filter(e=>e.kind==='Начисление')).toHaveLength(1) })
it('старые товарные записи восстанавливаются и ищутся как чай, денежные остаются без товара',async()=>{const {GameService}=await import('../../src/app/game-service');const {queryJournal}=await import('../../src/persistence/journal-query');const name=`old-product-${Math.random()}`;const repo=new IndexedDbRepository(name);let s=applyAction(newGame(1000),{type:'open'},demoConfig);s=applyAction(s,{type:'transfer',direction:'in',amount:400},demoConfig);s=applyAction(s,{type:'order',quantity:20,arrivalDay:1},demoConfig);s=applyAction(s,{type:'next-day'},demoConfig);s=applyAction(s,{type:'start-trading'},demoConfig);s=applyAction(s,{type:'sell',quantity:10},demoConfig);for(const row of s.entries)delete row.product;await repo.save(s,null);const restored=await new GameService(new IndexedDbRepository(name),demoConfig).initialize();expect(queryJournal(restored.entries,{search:'чай'}).count).toBe(2);expect(restored.entries.filter(e=>e.kind==='Продажа'||e.kind==='Поставка').every(e=>e.product==='Чай')).toBe(true);expect(restored.entries.find(e=>e.kind==='Пополнение')?.product).toBeUndefined()})
it('новые товарные записи сохраняют различимое поле товара в IndexedDB',async()=>{const name=`new-product-${Math.random()}`;const repo=new IndexedDbRepository(name);let s=applyAction(newGame(1000),{type:'open'},demoConfig);s=applyAction(s,{type:'transfer',direction:'in',amount:400},demoConfig);s=applyAction(s,{type:'order',quantity:20,arrivalDay:1},demoConfig);s=applyAction(s,{type:'next-day'},demoConfig);s=applyAction(s,{type:'start-trading'},demoConfig);s=applyAction(s,{type:'sell',quantity:10},demoConfig);await repo.save(s,null);const loaded=await new IndexedDbRepository(name).load();expect(loaded?.entries.filter(e=>e.product==='Чай').map(e=>e.kind)).toEqual(['Поставка','Продажа']);expect(loaded?.entries.find(e=>e.kind==='Пополнение')?.product).toBeUndefined()})

it('две вкладки сохраняют победившую ревизию и сообщают конфликт второй вкладке',async()=>{
  const {GameService}=await import('../../src/app/game-service')
  const name=`tabs-${Math.random()}`
  const first=new GameService(new IndexedDbRepository(name),demoConfig)
  await first.initialize()
  const second=new GameService(new IndexedDbRepository(name),demoConfig)
  const stale=structuredClone(await second.initialize())
  const winner=await first.dispatch({type:'open'})
  await expect(second.dispatch({type:'open'})).rejects.toThrow('другой вкладке')
  expect(second.state).toEqual(stale)
  expect(await new IndexedDbRepository(name).load()).toEqual(winner)
})

it('после ошибки записи нового формата не меняются ни снимок, ни журнал',async()=>{
  const name=`new-abort-${Math.random()}`
  const repo=new IndexedDbRepository(name)
  const initial=applyAction(newGame(1000),{type:'open'},demoConfig)
  initial.randomState=123
  initial.eventCursor=1
  initial.visitors=[{id:'visit-1',locationId:initial.location!.id!,day:0,minute:610,status:'scheduled'}]
  await repo.save(initial,null)
  const changed=applyAction(initial,{type:'transfer',direction:'in',amount:50},demoConfig)
  changed.randomState=456
  changed.visitors![0]!.status='completed'
  Object.assign(changed.entries.at(-1)!,{invalid:()=>1})
  await expect(repo.save(changed,initial.revision)).rejects.toThrow('Не удалось сохранить')
  expect(await new IndexedDbRepository(name).load()).toEqual(initial)
})

it('новый снимок восстанавливает товары, резервы, курсор визитов и случайность',async()=>{
  const name=`new-snapshot-${Math.random()}`
  const repo=new IndexedDbRepository(name)
  let state=applyAction(newGame(1000),{type:'open'},demoConfig)
  state=applyAction(state,{type:'transfer',direction:'in',amount:400},demoConfig)
  state=applyAction(state,{type:'order',quantity:20,arrivalDay:1},demoConfig)
  state.randomState=8675309
  state.eventCursor=1
  state.visitors=[{id:'visit-1',locationId:state.location!.id!,day:0,minute:610,status:'completed'},{id:'visit-2',locationId:state.location!.id!,day:0,minute:620,status:'scheduled'}]
  state.location!.products=[{productId:'water',lots:[{quantity:3,price:500}],currentMarkup:30,futureMarkup:45,demand:[{day:0,sold:1,unfulfilled:0}]}]
  await repo.save(state,null)
  const loaded=await new IndexedDbRepository(name).load()
  expect(loaded).toEqual(state)
  expect(loaded!.location!.reserved).toBe(100)
  expect(loaded!.visitors!.map(visit=>visit.status)).toEqual(['completed','scheduled'])
})

it('сервис отклоняет некорректный сохранённый снимок без изменения базы',async()=>{
  const {GameService}=await import('../../src/app/game-service')
  const name=`invalid-load-${Math.random()}`
  const repo=new IndexedDbRepository(name)
  const invalid=applyAction(newGame(1000),{type:'open'},demoConfig)
  invalid.location!.reserved=1
  await repo.save(invalid,null)
  const service=new GameService(new IndexedDbRepository(name),demoConfig)
  await expect(service.initialize()).rejects.toThrow()
  expect(service.state).toBeNull()
  expect(await repo.load()).toEqual(invalid)
})

it('сервис не сохраняет некорректный результат и не меняет текущее состояние',async()=>{
  const {GameService}=await import('../../src/app/game-service')
  const name=`invalid-commit-${Math.random()}`
  const repo=new IndexedDbRepository(name)
  const service=new GameService(repo,demoConfig)
  await service.initialize()
  await service.dispatch({type:'open'})
  const stored=structuredClone(await repo.load())
  // Simulate corrupted in-memory input; the action itself cannot repair the invalid reserve.
  service.state!.location!.reserved=100
  const before=structuredClone(service.state)
  await expect(service.dispatch({type:'transfer',direction:'in',amount:1})).rejects.toThrow()
  expect(service.state).toEqual(before)
  expect(await repo.load()).toEqual(stored)
})

it.each([
  {label:'несовпадающая сумма строк', corrupt:(state:GameState)=>{state.location!.orders.find(order=>order.lines)!.amount++}, message:'Сумма или количество'},
  {label:'резерв меньше суммы нового заказа', corrupt:(state:GameState)=>{state.location!.reserved=33}, message:'Недостаточный резерв'},
  {label:'резерв покрывает новый, но не старый заказ', corrupt:(state:GameState)=>{state.location!.reserved=34}, message:'Недостаточный резерв'},
])('отклоняет $label без изменения снимка и журнала',async({corrupt,message})=>{
  const {GameService}=await import('../../src/app/game-service')
  const {demoConfig:retailConfig}=await import('../../src/game-core/game-config')
  const repo=new IndexedDbRepository(`invalid-basket-${Math.random()}`)
  const service=new GameService(repo,retailConfig)
  await service.initialize()
  await service.dispatch({type:'open'})
  await service.dispatch({type:'transfer',direction:'in',amount:100})
  await service.dispatch({type:'order',quantity:1,arrivalDay:1})
  await service.dispatch({type:'order-products',lines:[{productId:'water',quantity:2},{productId:'juice',quantity:3}],arrivalDay:1})
  const stored=structuredClone(await repo.load())
  expect(stored!.location!.reserved).toBe(39)
  expect(stored!.location!.orders).toHaveLength(2)
  corrupt(service.state!)
  const before=structuredClone(service.state)
  await expect(service.dispatch({type:'transfer',direction:'in',amount:1})).rejects.toThrow(message)
  expect(service.state).toEqual(before)
  expect(await repo.load()).toEqual(stored)
})
