import { openHud, closeHud, selectQuasar } from './hud-helpers'
import {chromium,expect,test} from '@playwright/test'
import {setup} from './audit-helpers'

 test('настоящий browser zoom 200% через Chromium tabs API сохраняет торговый путь',async({},testInfo)=>{
 const extension=new URL('../fixtures/zoom-extension/',import.meta.url).pathname
 const context=await chromium.launchPersistentContext(testInfo.outputPath('zoom-profile'),{channel:'chromium',headless:true,baseURL:testInfo.project.use.baseURL!,viewport:{width:1440,height:900},args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]})
 try{
  let worker=context.serviceWorkers()[0];if(!worker)worker=await context.waitForEvent('serviceworker')
  const page=await context.newPage();await setup(page)
  const before=await page.evaluate(()=>({width:innerWidth,dpr:devicePixelRatio,font:getComputedStyle(document.documentElement).fontSize}))
  const zoom=await worker.evaluate(async()=>{const chrome=(globalThis as any).chrome;const tabs=await chrome.tabs.query({});const tab=tabs.find((item:any)=>item.url?.includes('127.0.0.1'));if(!tab)throw Error('test tab missing');await chrome.tabs.setZoom(tab.id,2);return await chrome.tabs.getZoom(tab.id)})
  expect(zoom).toBe(2)
  await page.waitForFunction(width=>innerWidth<width,before.width)
  const after=await page.evaluate(()=>({width:innerWidth,dpr:devicePixelRatio,font:getComputedStyle(document.documentElement).fontSize}))
  expect(after.width).toBe(before.width/2);expect(after.dpr).toBe(before.dpr*2);expect(after.font).toBe(before.font)
  await page.getByRole('button',{name:'Открыть ларёк',exact:true}).click();await openHud(page,'Торговля'); await page.getByRole('button',{name:'Пополнить кассу'}).click();await openHud(page,'Торговля'); await page.getByRole('button',{name:'Подтвердить заказ'}).click();await openHud(page,'Торговля'); await page.getByRole('button',{name:'Перейти к следующему дню'}).click();await openHud(page,'Торговля'); await page.getByRole('button',{name:'Начать торговый день'}).click();await openHud(page,'Торговля'); await page.getByRole('button',{name:'Продать',exact:true}).click();await expect(page.getByTestId('cash')).toHaveText('500');await openHud(page,'Журнал'); await page.getByLabel('Поиск товара').fill('Чай');await openHud(page,'Журнал'); await selectQuasar(page,page.getByLabel('Тип операции'),'Продажа');await openHud(page,'Журнал'); await expect(page.getByTestId('filtered-totals')).toHaveText('Найдено: 1 · Деньги: 200 KRD · Товар: -10');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  await page.screenshot({path:testInfo.outputPath('browser-zoom-200.png'),fullPage:true});await testInfo.attach('zoom.json',{body:JSON.stringify({zoom,before,after}),contentType:'application/json'})
 }finally{await context.close()}
})
