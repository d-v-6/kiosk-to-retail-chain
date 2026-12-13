import {prepareAction,prepareLegacyRule} from './audit-helpers'
import { openInitialLocation, openHud, closeHud, selectQuasar } from './hud-helpers'
import {expect,test} from '@playwright/test'
import {setup,stored,seed} from './audit-helpers'

 test('поздний abort настоящего IndexedDB откатывает snapshot и часть уже принятых записей journal',async({page})=>{
 await page.addInitScript(()=>{
  const w=window as any;w.__lateAbort=false;w.__snapshotSucceeded=false;w.__journalSucceeded=0
  const put=IDBObjectStore.prototype.put
  IDBObjectStore.prototype.put=function(...args:Parameters<IDBObjectStore['put']>){
   const request=put.apply(this,args)
   if(w.__lateAbort){
    const store=this
    request.addEventListener('success',()=>{
     if(store.name==='state')w.__snapshotSucceeded=true
     if(store.name==='entries'&&++w.__journalSucceeded===2)store.transaction.abort()
    })
   }
   return request
  }
 })
 await setup(page);await openInitialLocation(page)
 const fixture=await stored(page);fixture.location.cash=100;fixture.location.lots=[{quantity:20,price:5}];fixture.location.orders=[{id:'abort-a',quantity:1,amount:5,arrivalDay:1,status:'planned'},{id:'abort-b',quantity:1,amount:5,arrivalDay:1,status:'planned'}];fixture.location.reserved=10;fixture.locations[0]=fixture.location;await seed(page,fixture)
 const before=await stored(page)
 await openHud(page,'Торговля')
 await page.evaluate(()=>{(window as any).__lateAbort=true})
 await page.getByRole('button',{name:'Перейти к следующему дню'}).click();await expect(page.locator('p.sr-only[role="status"]')).toContainText('Не удалось сохранить')
 expect(await page.evaluate(()=>({snapshotSucceeded:(window as any).__snapshotSucceeded,journalSucceeded:(window as any).__journalSucceeded}))).toEqual({snapshotSucceeded:true,journalSucceeded:2})
 await expect(page.getByTestId('cash')).toHaveText('100');await expect(page.getByTestId('stock')).toHaveText('20')
 expect(await stored(page)).toEqual(before)
 await page.reload();await expect(page.getByTestId('cash')).toHaveText('100');expect(await stored(page)).toEqual(before)
})

test('историческое объяснение 6/8/10 видно после будущих дней reset и reload',async({page})=>{
 await setup(page);await openInitialLocation(page);const s=await stored(page)
 s.day=3;s.hour=9;s.location.cash=400;s.location.demand=[{day:0,sold:4,unfulfilled:2},{day:1,sold:8,unfulfilled:0},{day:2,sold:7,unfulfilled:3}];s.location.automation={enabled:true,hour:10,minimum:20,lastCheckedDay:null};s.locations[0]=s.location;await seed(page,s)
 await openHud(page,'Торговля'); await page.getByRole('button',{name:'Начать торговый день'}).click();await expect(page.getByTestId('reserved')).toHaveText('140')
 const row=page.getByRole('row').filter({has:page.getByRole('cell',{name:'Автозаказ',exact:true})})
 await openHud(page,'Автозаказ'); await expect(row.getByRole('cell').nth(2)).toHaveText('28');await openHud(page,'Автозаказ'); await expect(row.getByRole('cell').nth(3)).toHaveText('140 KRD')
 await openHud(page,'Автозаказ'); await expect(row).toContainText('Источник: среднее трёх завершённых дней');await openHud(page,'Автозаказ'); await expect(row).toContainText('день 0: продано 4, не хватило 2, спрос 6');await openHud(page,'Автозаказ'); await expect(row).toContainText('день 1: продано 8, не хватило 0, спрос 8');await openHud(page,'Автозаказ'); await expect(row).toContainText('день 2: продано 7, не хватило 3, спрос 10')
 const before=(await stored(page)).location.orders[0]
 await openHud(page,'Автозаказ'); await page.getByRole('switch',{name:'Старое динамическое правило активно'}).click();await openHud(page,'Торговля'); await page.getByRole('button',{name:'Перейти к следующему дню'}).click();await openHud(page,'Прогноз'); await page.getByRole('button',{name:'Сбросить прогноз точки'}).click();await openHud(page,'Прогноз'); await expect(page.getByTestId('demand-current')).toHaveText('5');await page.reload();await openHud(page,'Прогноз'); await expect(page.getByTestId('demand-current')).toHaveText('5')
 expect((await stored(page)).location.orders[0]).toMatchObject({forecast:before.forecast,explanation:before.explanation,quantity:28,amount:140,status:'delivered'});await openHud(page,'Автозаказ'); await expect(row).toContainText('Источник: среднее трёх завершённых дней')
})

test('поиск операций нормализует пробелы и регистр и сохраняет реальный запас',async({page})=>{
 await setup(page);await openInitialLocation(page);await openHud(page,'Торговля'); await page.getByRole('button',{name:'Пополнить кассу'}).click();await openHud(page,'Торговля'); await page.getByRole('button',{name:'Подтвердить заказ'}).click();await openHud(page,'Торговля'); await page.getByRole('button',{name:'Перейти к следующему дню'}).click();await expect(page.getByTestId('stock')).toHaveText('20')
 await openHud(page,'Журнал'); await page.getByLabel('Поиск операций').fill('  ЧАЙ  ')
 const journal=page.getByTestId('operation-journal');await openHud(page,'Журнал'); await expect(journal.getByTestId('filtered-totals')).toHaveText('Операций: 1 · Изменение кассы: -100 KRD');await openHud(page,'Журнал'); await expect(page.getByTestId('stock')).toHaveText('20');expect((await stored(page)).location.lots.reduce((sum:number,lot:{quantity:number})=>sum+lot.quantity,0)).toBe(20);await expect(journal.getByRole('cell',{name:'Чай',exact:true})).toBeVisible()
})

 test('полный снимок 120 реальных дней: отдельно расчёт commit и рендер без SLA',async({page},testInfo)=>{
 const {longRunningBase,loadAction,loadConfig}=await import('../fixtures/long-running-game')
 const {applyAction}=await import('../../src/game-core/actions')
 const base=longRunningBase(),calculationStart=performance.now(),state=applyAction(base,loadAction,loadConfig),calculationMs=performance.now()-calculationStart
 const entities={locations:state.locations!.length,entries:state.entries.length,orders:state.locations!.reduce((n,l)=>n+l.orders.length,0),lots:state.locations!.reduce((n,l)=>n+l.lots.length,0),accruals:state.locations!.reduce((n,l)=>n+l.accruals!.length,0),demandDays:state.locations!.reduce((n,l)=>n+l.demand!.length,0)}
 expect(entities).toMatchObject({locations:8,demandDays:960});expect(entities.entries).toBeGreaterThan(10000);expect(entities.orders).toBeGreaterThan(500);expect(entities.lots).toBeGreaterThan(2000);expect(entities.accruals).toBe(1768)
 await page.addInitScript(c=>{(window as any).__retailTestConfig=c},loadConfig);await page.goto('/');await expect(page.getByTestId('owner')).toHaveText('1000000')
 // Statistics is unavailable until a location exists. Commit the complete
 // measured fixture first; the real journal still opens after reload below.
 await expect(page.getByRole('button',{name:'Статистика',exact:true})).toHaveCount(0)
 const commitMs=await page.evaluate(s=>new Promise<number>((resolve,reject)=>{const r=indexedDB.open('retail-game');r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result,start=performance.now(),tx=db.transaction(['state','entries'],'readwrite');const {entries,...snapshot}=s;tx.objectStore('state').put(snapshot,'current');const journal=tx.objectStore('entries');journal.clear();for(const e of entries)journal.put(e);tx.oncomplete=()=>{const ms=performance.now()-start;db.close();resolve(ms)};tx.onabort=()=>reject(tx.error)}}),state)
 const renderStart=performance.now();await page.reload();await expect(page.getByTestId('cash')).toHaveText(String(state.location!.cash));await openHud(page,'Журнал'); await expect(page.getByTestId('filtered-totals')).toContainText(`Операций: ${entities.entries}`);await openHud(page,'Журнал'); expect(await page.getByTestId('operation-journal').locator('.evidence-table tbody tr').count()).toBeLessThan(entities.entries);const renderMs=performance.now()-renderStart
 const restored=await stored(page);expect(restored).toEqual(state)
 await openHud(page,'Журнал'); await selectQuasar(page,page.getByLabel('Тип операции'),'Продажа');await openHud(page,'Журнал'); await selectQuasar(page,page.getByRole('combobox',{name:'День',exact:true}),'День 119');await openHud(page,'Журнал'); await expect(page.getByTestId('filtered-totals')).toContainText('Операций: 240')
 await testInfo.attach('full-game-measurement.json',{body:JSON.stringify({entities,calculationMs,commitMs,renderMs,browserHeapBytes:await page.evaluate(()=>(performance as any).memory?.usedJSHeapSize??null)}),contentType:'application/json'})
})

test('UI-контракт описателей: имя сцена условие стоимость и поток из конфигурации без описания над сценой',async({page})=>{
 // The compact scene deliberately omits descriptive copy; configured level names,
 // building choice, transition conditions/cost and customer multiplier remain observable.
 const custom={ownerStart:1000,openingCost:100,upgradeCost:200,purchasePrice:5,salePrice:20,cutoffHour:18,minimumDeliveryDays:1,arrivalHour:9,tradeStart:10,tradeEnd:18,startingDemand:5,expenses:{kiosk:[],store:[]},levels:{kiosk:{name:'Киоск',description:'Компактная точка',scene:'store'},store:{name:'Маркет',description:'Точка у дома',customerMultiplier:3}},transitions:{kiosk:{to:'store',cost:50,minimumCompletedDays:2},store:null}}
 await page.addInitScript(c=>{(window as any).__retailTestConfig=c},custom);await page.goto('/');await expect(page.getByTestId('owner')).toHaveText('1000');await openInitialLocation(page);await expect(page.getByRole('combobox',{name:'Выбранная точка',exact:true,includeHidden:true})).toHaveValue(/Киоск/);await expect(page.getByText('Компактная точка',{exact:true})).toHaveCount(0);await expect(page.getByTestId('scene-selected-building').locator('[data-building]')).toHaveAttribute('data-building','store')
 await openHud(page,'Торговля'); await page.getByRole('button',{name:'Пополнить кассу'}).click();await openHud(page,'Торговля'); await page.getByLabel('Количество чая').first().fill('10');await openHud(page,'Торговля'); await page.getByRole('button',{name:'Подтвердить заказ'}).click()
 const upgrade=page.getByRole('button',{name:/Улучшить/});await openHud(page,'Настройки'); await expect(upgrade).toContainText('Маркет');await openHud(page,'Настройки'); await expect(upgrade).toContainText('50')
 if(await upgrade.isEnabled()){await openHud(page,'Настройки'); await upgrade.click();await expect(page.locator('p.sr-only[role="status"]')).toContainText('Нужно завершённых дней на уровне: 2')}else{await expect(page.getByText('Нужно завершённых дней на уровне: 2',{exact:false})).toBeVisible()}
 await openHud(page,'Торговля'); await page.getByRole('button',{name:'Перейти к следующему дню'}).click();await openHud(page,'Торговля'); await page.getByRole('button',{name:'Перейти к следующему дню'}).click();await openHud(page,'Настройки'); await expect(upgrade).toBeEnabled();await openHud(page,'Настройки'); await upgrade.click();await expect(page.getByTestId('cash')).toHaveText('300');await expect(page.getByRole('combobox',{name:'Выбранная точка',exact:true,includeHidden:true})).toHaveValue(/Маркет/);await expect(page.getByText('Точка у дома',{exact:true})).toHaveCount(0);await expect(upgrade).toHaveCount(0)
 await prepareAction(page,{type:'simulate',days:1,customers:2});await expect(page.getByTestId('stock')).toHaveText('4');await expect(page.getByTestId('cash')).toHaveText('420');expect((await stored(page)).locations.map((loc:any)=>loc.level)).toEqual(['store'])
})

test('UI-контракт объяснения: legacy auto без данных имеет fallback, manual имеет неприменимость',async({page})=>{
 const {applyAction}=await import('../../src/game-core/actions'),{newGame}=await import('../../src/game-core/game-state'),{config}=await import('./audit-helpers')
 let state=applyAction(newGame(1000),{type:'open'},config)
 state=applyAction(state,{type:'transfer',direction:'in',amount:400},config)
 state=applyAction(state,{type:'order',quantity:2,arrivalDay:10},config)
 state.location!.orders.push({id:'legacy-auto-no-explanation',source:'auto',status:'planned',quantity:1,amount:5,arrivalDay:10})
 state.location!.reserved+=5
 await setup(page);await seed(page,state)
 const auto=page.getByRole('row').filter({has:page.getByRole('cell',{name:'Автозаказ',exact:true})})
 const manual=page.getByRole('row').filter({has:page.getByRole('cell',{name:'Вручную',exact:true})})
 await openHud(page,'Автозаказ'); await expect(auto.getByRole('cell').nth(6)).toHaveText('Расчёт недоступен для старого заказа')
 await openHud(page,'Автозаказ'); await expect(manual.getByRole('cell').nth(6)).toHaveText('Для ручного заказа прогноз автопополнения неприменим')
})
