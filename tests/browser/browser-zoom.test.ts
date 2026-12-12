import { cashDialog, openInitialLocation, openHud, closeHud, selectQuasar } from './hud-helpers'
import {chromium,expect,test} from '@playwright/test'
import {setup,seed,stored} from './audit-helpers'
import {applyAction} from '../../src/game-core/actions'
import {newGame} from '../../src/game-core/game-state'
import { contractDemoConfig as demoConfig } from '../fixtures/retail-contract-config'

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
  await openInitialLocation(page);await openHud(page,'Торговля'); await page.getByRole('button',{name:'Пополнить кассу'}).click();await openHud(page,'Торговля'); await page.getByRole('button',{name:'Подтвердить заказ'}).click();await openHud(page,'Торговля'); await page.getByRole('button',{name:'Перейти к следующему дню'}).click();await openHud(page,'Торговля'); await page.getByRole('button',{name:'Начать торговый день'}).click();await openHud(page,'Торговля'); await page.getByRole('button',{name:'Продать',exact:true}).click();await expect(page.getByTestId('cash')).toHaveText('500');await openHud(page,'Журнал'); await page.getByLabel('Поиск операций').fill('Чай');await openHud(page,'Журнал'); await selectQuasar(page,page.getByLabel('Тип операции'),'Продажа');await openHud(page,'Журнал'); await expect(page.getByTestId('filtered-totals')).toHaveText('Операций: 1 · Изменение кассы: +200 KRD');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  await page.screenshot({path:testInfo.outputPath('browser-zoom-200.png'),fullPage:true});await testInfo.attach('zoom.json',{body:JSON.stringify({zoom,before,after}),contentType:'application/json'})
 }finally{await context.close()}
})

test('настоящий browser zoom 200%: все действия retail HUD и вложенные формы доступны без изменения игры',async({},testInfo)=>{
 const extension=new URL('../fixtures/zoom-extension/',import.meta.url).pathname
 const context=await chromium.launchPersistentContext(testInfo.outputPath('retail-zoom-profile'),{channel:'chromium',headless:true,baseURL:testInfo.project.use.baseURL!,viewport:{width:1440,height:900},args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]})
 try{
  let worker=context.serviceWorkers()[0];if(!worker)worker=await context.waitForEvent('serviceworker')
  const page=await context.newPage()
  const config={...demoConfig,expenses:{kiosk:[],store:[]},retail:{...demoConfig.retail!,customersPerDay:{kiosk:0,store:0},time:{...demoConfig.retail!.time,dayRealSecondsPerHour:3600000,nightRealSecondsPerHour:3600000}}}
  await page.addInitScript(settings=>{(window as Window&{__retailTestConfig?:unknown}).__retailTestConfig=settings},config)
  await page.goto('/');await expect(page.getByTestId('owner')).toHaveText('1000')
  const locationName='Павильон у станции'
  let state=applyAction(newGame(1000,{initialMinute:510,randomSeed:1}),{type:'open',name:locationName},config)
  state=applyAction(state,{type:'transfer',direction:'in',amount:100},config)
  await seed(page,state)
  expect(await worker.evaluate(async()=>{const chrome=(globalThis as any).chrome;const tab=(await chrome.tabs.query({})).find((item:any)=>item.url?.includes('127.0.0.1'));await chrome.tabs.setZoom(tab.id,2);return chrome.tabs.getZoom(tab.id)})).toBe(2)
  await page.waitForFunction(()=>innerWidth===720&&devicePixelRatio===2)
  const noOverflow=async()=>expect(await page.evaluate(()=>[document.documentElement.scrollWidth>innerWidth,document.documentElement.scrollHeight>innerHeight,document.body.scrollWidth>innerWidth,document.body.scrollHeight>innerHeight])).toEqual([false,false,false,false])
  await noOverflow()
  for(const name of ['Касса','Товары','Статистика']){
   const opener=page.getByRole('navigation',{name:'Действия магазина'}).getByRole('button',{name,exact:true})
   await opener.focus();await page.keyboard.press('Enter')
   const title=name==='Статистика'?name:name==='Касса'?locationName:`${name} · ${locationName}`
   const dialog=name==='Касса'?cashDialog(page):page.getByRole('dialog',{name:title,exact:true})
   await expect(dialog).toHaveCount(1)
   await expect(dialog).toHaveAccessibleName(title)
   await expect.poll(()=>dialog.evaluate(el=>el.contains(document.activeElement))).toBe(true)
   if(name==='Касса'){
    await dialog.getByRole('button',{name:'Пополнить кассу',exact:true}).click()
    const form=page.getByRole('dialog',{name:'Пополнить кассу',exact:true})
    await expect(form.getByLabel('Сумма перевода')).toBeVisible()
    await form.getByRole('button',{name:'Закрыть',exact:true}).click()
    await expect(form).toHaveCount(0)
    await expect(dialog.getByRole('button',{name:'Пополнить кассу',exact:true})).toBeFocused()
   }
   if(name==='Товары'){
    await dialog.getByRole('button',{name:'Заказать товары',exact:true}).click()
    const order=page.getByRole('dialog',{name:`Заказ товаров · ${locationName}`,exact:true})
    await expect(order.getByLabel('Товар для заказа',{exact:true})).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(order).toHaveCount(0)
    const configure=dialog.getByRole('button',{name:'Настроить автозаказ',exact:true})
    await configure.focus();await page.keyboard.press('Enter')
    const automation=page.getByRole('dialog',{name:`Автозаказ · ${locationName}`,exact:true})
    await expect(automation).toBeVisible()
    await automation.getByRole('button',{name:'Добавить правило',exact:true}).click()
    const form=page.getByRole('dialog',{name:'Новое правило автозаказа',exact:true})
    await expect(form.getByLabel('Количество заказа',{exact:true})).toBeVisible()
    await form.getByRole('button',{name:'Закрыть',exact:true}).click()
    await expect(form).toHaveCount(0)
    await page.keyboard.press('Escape');await expect(automation).toHaveCount(0)
    await expect(configure).toBeFocused()
   }
   await noOverflow();await page.keyboard.press('Escape')
   await expect(page.getByRole('dialog')).toHaveCount(0)
   await expect(opener,JSON.stringify(await page.evaluate(()=>({activeTag:document.activeElement?.tagName,activeId:document.activeElement?.id,activeClass:document.activeElement?.className,documentFocused:document.hasFocus()})))).toBeFocused()
  }
  for(const area of ['Настройки','Прогноз','Итоги','Журнал'] as const){await openHud(page,area,true);await noOverflow();await closeHud(page)}
  expect(await stored(page)).toEqual(state)
  await page.reload();expect(await stored(page)).toEqual(state)
 }finally{await context.close()}
})
