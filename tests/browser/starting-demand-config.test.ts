import { openHud, closeHud, selectQuasar } from './hud-helpers'
import {expect,test} from '@playwright/test'
import {config,stored} from './audit-helpers'

const fixtureConfigKey='retail-acceptance-active-config'
for(const scenario of [
 {startingDemand:7,quantity:27,amount:135,cash:265,label:'regression'},
 {startingDemand:5,quantity:25,amount:125,cash:275,label:'baseline'}
])test(`${scenario.label}: active startingDemand=${scenario.startingDemand}, preview/order/journal and reload`,async({page},testInfo)=>{
 const activeConfig={...config,startingDemand:scenario.startingDemand}
 // Only the isolated test fixture persists configuration here. This does not
 // assert that the product itself persists GameConfig in its saved GameState.
 await page.addInitScript(({key,value})=>{
  if(location.origin==='null')return
  if(localStorage.getItem(key)===null)localStorage.setItem(key,JSON.stringify(value))
  ;(window as Window&{__retailTestConfig?:unknown}).__retailTestConfig=JSON.parse(localStorage.getItem(key)!)
 },{key:fixtureConfigKey,value:activeConfig})
 await page.goto('/');await expect(page.getByTestId('owner')).toHaveText('1000')
 await page.getByRole('button',{name:'Открыть ларёк',exact:true}).click()
 await openHud(page,'Торговля'); await page.getByRole('button',{name:'Пополнить кассу'}).click();await expect(page.getByTestId('cash')).toHaveText('400')
 await openHud(page,'Автозаказ'); await page.getByLabel('Время проверки (игровое, часы)').fill('10:00')
 await openHud(page,'Автозаказ'); await page.getByLabel('Минимальный прогнозируемый запас').fill('20')
 await openHud(page,'Автозаказ'); await page.getByRole('button',{name:'Включить правило'}).click();await openHud(page,'Автозаказ'); await expect(page.getByText('Статус: Включено',{exact:true})).toBeVisible()
 const beforeCheck=await stored(page)
 expect(beforeCheck.location.automation).toMatchObject({enabled:true,hour:10,minimum:20,lastCheckedDay:null})
 expect(beforeCheck.location.orders).toEqual([])
 const panel=page.locator('section').filter({has:page.getByRole('heading',{name:'Чай · Точка 1',exact:true})})
 const preview=panel.locator('p').filter({hasText:'При проверке сейчас:'})
 async function observePreview(phase:string){
  await openHud(page,'Прогноз')
  // The committed enabled rule and its rendered preview are ready before the
  // captured-value assertions. Soft failures preserve red status while letting
  // the test prove the real order and journal instead of stopping at UI 5/25.
  await openHud(page,'Прогноз'); await expect(preview).toContainText('автозаказ')
  const configured=await page.evaluate(key=>({persisted:JSON.parse(localStorage.getItem(key)!),active:(window as Window&{__retailTestConfig?:unknown}).__retailTestConfig}),fixtureConfigKey)
  expect(configured).toEqual({persisted:activeConfig,active:activeConfig})
  await openHud(page,'Прогноз'); const observed={phase,configured,current:(await panel.getByTestId('demand-current').textContent())!.trim(),preview:await preview.textContent(),panel:await panel.textContent()}
  await testInfo.attach(`${phase}.json`,{body:JSON.stringify(observed),contentType:'application/json'})
  expect.soft(observed.current,`${phase}: current forecast must use active startingDemand`).toBe(`${scenario.startingDemand}.00`)
  expect.soft(observed.preview,`${phase}: preview must agree with the real auto-order quantity`).toContain(`ожидается ${scenario.startingDemand}, в пути 0, прогноз остатка -${scenario.startingDemand}, автозаказ ${scenario.quantity} шт.`)
 }
 await observePreview('before-reload')
 await page.reload();await expect(page.getByTestId('cash')).toHaveText('400');await openHud(page,'Автозаказ'); await expect(page.getByText('Статус: Включено',{exact:true})).toBeVisible()
 expect(await stored(page)).toEqual(beforeCheck)
 await observePreview('after-reload-before-check')
 await openHud(page,'Автозаказ'); await page.getByLabel('Игровых дней').fill('1');await openHud(page,'Автозаказ'); await page.getByLabel('Покупателей в день').fill('0')
 await openHud(page,'Автозаказ'); await page.getByRole('button',{name:'Создать поток покупок'}).click();await expect(page.getByRole('status')).toHaveText('Игровые дни смоделированы')
 await expect(page.getByTestId('cash')).toHaveText(String(scenario.cash));await expect(page.getByTestId('reserved')).toHaveText('0');await expect(page.getByTestId('stock')).toHaveText(String(scenario.quantity))
 const afterCheck=await stored(page)
 expect(afterCheck.location.orders).toHaveLength(1)
 const order=afterCheck.location.orders[0]
 expect(order).toMatchObject({source:'auto',status:'delivered',quantity:scenario.quantity,amount:scenario.amount,arrivalDay:1,createdDay:0,createdHour:10,forecast:{day:0,hour:10,quantity:scenario.quantity,minimum:20,stock:0,inbound:0,projected:-scenario.startingDemand,demandUntilArrival:scenario.startingDemand,daily:{source:'initial',initial:scenario.startingDemand,value:scenario.startingDemand,days:[]}}})
 const deliveries=afterCheck.entries.filter((entry:any)=>entry.kind==='Поставка')
 expect(deliveries).toHaveLength(1);expect(deliveries[0]).toMatchObject({locationId:afterCheck.selectedLocationId,detail:order.id,quantity:scenario.quantity,amount:scenario.amount,cashDelta:-scenario.amount,stockDelta:scenario.quantity})
 const autoRow=page.getByRole('row').filter({has:page.getByRole('cell',{name:'Автозаказ',exact:true})})
 await openHud(page,'Автозаказ'); await expect(autoRow.getByRole('cell').nth(2)).toHaveText(String(scenario.quantity));await openHud(page,'Автозаказ'); await expect(autoRow.getByRole('cell').nth(3)).toHaveText(String(scenario.amount));await openHud(page,'Автозаказ'); await expect(autoRow.getByRole('cell').nth(5)).toHaveText('Выполнен');await openHud(page,'Автозаказ'); await expect(autoRow.getByRole('cell').nth(6)).toContainText(`спрос ${scenario.startingDemand}.00/день`)
 const deliveryRow=page.getByTestId('operation-journal').getByRole('row').filter({has:page.getByRole('cell',{name:'Поставка',exact:true})})
 await openHud(page,'Журнал'); await expect(deliveryRow.getByRole('cell').nth(3)).toHaveText(`${scenario.amount} KRD`);await openHud(page,'Журнал'); await expect(deliveryRow.getByRole('cell').nth(6)).toHaveText(`+${scenario.quantity}`)
 await page.reload();await expect(page.getByTestId('stock')).toHaveText(String(scenario.quantity));expect(await stored(page)).toEqual(afterCheck)
 await openHud(page,'Автозаказ'); await expect(autoRow.getByRole('cell').nth(2)).toHaveText(String(scenario.quantity));await openHud(page,'Автозаказ'); await expect(autoRow.getByRole('cell').nth(5)).toHaveText('Выполнен')
 await openHud(page,'Журнал'); await expect(deliveryRow.getByRole('cell').nth(3)).toHaveText(`${scenario.amount} KRD`);await openHud(page,'Журнал'); await expect(deliveryRow.getByRole('cell').nth(6)).toHaveText(`+${scenario.quantity}`)
 const persistedConfig=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)!),fixtureConfigKey);expect(persistedConfig).toEqual(activeConfig)
 await openHud(page,'Журнал'); await testInfo.attach('actual-order-and-journal.json',{body:JSON.stringify({activeConfig,order,deliveries,afterFinalReload:await stored(page)}),contentType:'application/json'})
})
