import { showJournalEvidence } from './statistics-helpers'
import { cashDialog } from './hud-helpers'
import {openInitialLocation} from './hud-helpers'
import { chromium, expect, test, type Page } from '@playwright/test'
import { setup, stored, seed, tabTo } from './audit-helpers'
import { closeHud, openHud, visibleFocus, type HudArea } from './hud-helpers'
import { type GameConfig } from '../../src/game-core/game-config'
import { contractDemoConfig as demoConfig } from '../fixtures/retail-contract-config'
import { applyAction } from '../../src/game-core/actions'
import { newGame } from '../../src/game-core/game-state'

async function noPageOverflow(page: import('@playwright/test').Page) {
  expect(await page.evaluate(() => ({width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,bodyWidth:document.body.scrollWidth,bodyHeight:document.body.scrollHeight,x:scrollX,y:scrollY,viewportWidth:innerWidth,viewportHeight:innerHeight}))).toEqual(expect.objectContaining({x:0,y:0}))
  const dimensions = await page.evaluate(() => [document.documentElement.scrollWidth,document.documentElement.scrollHeight,document.body.scrollWidth,document.body.scrollHeight,innerWidth,innerHeight])
  expect(dimensions[0]).toBeLessThanOrEqual(dimensions[4]!)
  expect(dimensions[1]).toBeLessThanOrEqual(dimensions[5]!)
  expect(dimensions[2]).toBeLessThanOrEqual(dimensions[4]!)
  expect(dimensions[3]).toBeLessThanOrEqual(dimensions[5]!)
}

for (const viewport of [{width:1440,height:900},{width:390,height:844},{width:390,height:568},{width:844,height:390},{width:320,height:568},{width:320,height:400}]) {
  test(`HUD fits ${viewport.width}×${viewport.height}; all dialogs, Escape and focus return`, async ({page},testInfo) => {
    await page.setViewportSize(viewport)
    await setup(page)
    await noPageOverflow(page)
    await openInitialLocation(page)
    await expect(page.getByRole('combobox',{name:'Выбранная точка',exact:true,includeHidden:true})).toHaveValue(/Ларёк/)
    await expect(page.getByTestId('store-scene').getByRole('combobox',{name:'Выбранная точка',exact:true})).toHaveCount(1)
    await expect(page.getByTestId('store-scene').getByTestId('game-clock')).toHaveCount(1)
    expect((await page.getByTestId('store-scene').boundingBox())!.height).toBeGreaterThan(viewport.height * 0.3)
    for (const button of await page.getByRole('navigation',{name:'Действия магазина'}).getByRole('button').all()) {
      const box = (await button.boundingBox())!
      expect(box.y).toBeGreaterThanOrEqual(0)
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height)
    }
    await noPageOverflow(page)
    const snapshot = await stored(page)
    for (const area of ['Касса','Торговля','Настройки','Автозаказ','Прогноз','Итоги','Журнал'] satisfies HudArea[]) {
      await openHud(page,area)
      await expect(page.getByRole('dialog')).toHaveAttribute('aria-modal','true')
      await expect.poll(() => page.getByRole('dialog').evaluate(el=>el.contains(document.activeElement))).toBe(true)
      for (let i=0;i<20;i++) {
        await page.keyboard.press('Tab')
        // A real browser-chrome Tab stop makes document.hasFocus() false.
        // While this document owns focus, no background node may receive it.
        const focus = await page.getByRole('dialog').evaluate(el=>({inside:el.contains(document.activeElement),documentFocused:document.hasFocus()}))
        if(focus.documentFocused)expect(focus.inside).toBe(true)
        else {
          await page.keyboard.press('Tab')
          await expect.poll(() => page.getByRole('dialog').evaluate(el=>el.contains(document.activeElement))).toBe(true)
        }
      }
      await noPageOverflow(page)
      await closeHud(page)
      await expect(page.getByRole('button',{name:['Журнал','Итоги','Прогноз'].includes(area)?'Статистика':area==='Настройки'?'Касса':area,exact:true})).toBeFocused()
      await noPageOverflow(page)
    }
    expect(await stored(page)).toEqual(snapshot)
    await page.screenshot({path:testInfo.outputPath('hud.png')})
  })
}

test('dialog drafts, internal scrolling, rejection and reload preserve the game', async ({page}) => {
  await page.setViewportSize({width:390,height:568})
  await setup(page)
  await openInitialLocation(page)
  await openHud(page,'Торговля')
  await page.getByLabel('Сумма перевода').fill('123')
  await closeHud(page)
  await openHud(page,'Торговля')
  await expect(page.getByLabel('Сумма перевода')).toHaveValue('123')
  const before = await stored(page)
  await page.getByRole('button',{name:'Подтвердить заказ'}).click()
  await expect(page.locator('p.sr-only[role="status"]')).toContainText('Недостаточно средств')
  await expect(page.getByLabel('Количество чая').first()).toBeFocused()
  expect(await stored(page)).toEqual(before)
  const content = page.getByRole('dialog').locator('.q-card__section.scroll')
  expect(await content.evaluate(el=>el.scrollHeight>el.clientHeight)).toBe(true)
  await page.getByRole('button',{name:'Перейти к следующему дню'}).scrollIntoViewIfNeeded()
  expect(await content.evaluate(el=>el.scrollTop)).toBeGreaterThan(0)
  await noPageOverflow(page)
  await closeHud(page)
  await page.reload()
  await expect(page.getByTestId('cash')).toHaveText('0')
  expect(await stored(page)).toEqual(before)
})

test('journal keyboard scrolling keeps its dialog open and reaches both ends', async ({page}) => {
  await setup(page)
  await openInitialLocation(page)
  const state = await stored(page)
  state.entries = Array.from({length:80},(_,index)=>({id:`${String(index+1).padStart(12,'0')}-0`,day:0,locationId:'location-1',kind:'Пополнение',quantity:0,amount:1,cashDelta:1,stockDelta:0,detail:`Перевод ${index}`}))
  await seed(page,state)
  await openHud(page,'Журнал',true)
  await showJournalEvidence(page)
  const journal = page.getByTestId('operation-journal')
  const window = journal.locator('.evidence-table .q-table__middle')
  // The columns popup restores focus asynchronously. Finish that keyboard
  // interaction before moving focus to the scroll window for Home/End.
  await expect(page.locator('.q-menu')).toHaveCount(0)
  await expect(journal.getByRole('combobox',{name:'Колонки журнала',exact:true})).toBeFocused()
  await expect(journal.getByTestId('filtered-totals')).toContainText('Операций: 80')
  for(let cycle=0;cycle<4;cycle++){
    await window.focus()
    await expect(window).toBeFocused()
    await page.keyboard.press('End')
    await expect(journal.locator('.evidence-table').getByRole('cell',{name:'Перевод 0',exact:true})).toBeVisible()
    await page.keyboard.press('Home')
    await expect(journal.locator('.evidence-table').getByRole('cell',{name:'Перевод 79',exact:true})).toBeVisible()
    await expect(page.getByRole('dialog',{name:'Статистика',exact:true})).toBeVisible()
    await expect(window).toBeFocused()
  }
  await noPageOverflow(page)
})

test('short narrow HUD controls fit within their buttons', async ({page}) => {
  await page.setViewportSize({width:320,height:400})
  await setup(page)
  await openInitialLocation(page)
  const buttons = page.getByRole('navigation',{name:'Действия магазина'}).getByRole('button')
  await expect(buttons).toHaveCount(4)
  for(const name of ['Касса','Торговля','Автозаказ','Статистика'])await expect(page.getByRole('navigation',{name:'Действия магазина'}).getByRole('button',{name,exact:true})).toBeVisible()
  for (const button of await buttons.all()) {
    const dimensions = await button.evaluate(el => {
      const buttonBox = el.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(el.querySelector('.q-btn__content')!)
      const labelBox = range.getBoundingClientRect()
      return { buttonLeft: buttonBox.left, buttonRight: buttonBox.right, buttonTop: buttonBox.top, buttonBottom: buttonBox.bottom, labelLeft: labelBox.left, labelRight: labelBox.right, labelTop: labelBox.top, labelBottom: labelBox.bottom }
    })
    expect(dimensions.labelLeft).toBeGreaterThanOrEqual(dimensions.buttonLeft - 0.5)
    expect(dimensions.labelRight).toBeLessThanOrEqual(dimensions.buttonRight + 0.5)
    expect(dimensions.labelTop).toBeGreaterThanOrEqual(dimensions.buttonTop - 0.5)
    expect(dimensions.labelBottom).toBeLessThanOrEqual(dimensions.buttonBottom + 0.5)
  }
  await noPageOverflow(page)
})

const refinementConfig:GameConfig={
  ...demoConfig, expenses:{kiosk:[],store:[]},
  retail:{...demoConfig.retail!,customersPerDay:{kiosk:0,store:0},time:{...demoConfig.retail!.time,dayRealSecondsPerHour:3600000,nightRealSecondsPerHour:3600000}},
}
async function refinementScene(page:Page) {
  await page.addInitScript(settings=>{(window as Window&{__retailTestConfig?:unknown}).__retailTestConfig=settings},refinementConfig)
  await page.goto('/')
  await expect(page.getByTestId('owner')).toHaveText('1000')
  const state=applyAction(newGame(1000,{initialMinute:510,randomSeed:1}),{type:'open',name:'Центр'},refinementConfig)
  await seed(page,state)
  await expect(page.getByTestId('scene-selected-building')).toBeVisible()
  return state
}

async function expectRefinedActions(page:Page,layout?:'column'|'row') {
  const scene=page.getByTestId('store-scene')
  const rail=scene.getByRole('navigation',{name:'Действия магазина'})
  const buttons=rail.getByRole('button')
  await expect(buttons).toHaveCount(3)
  for(const name of ['Касса','Товары','Статистика'])await expect(rail.getByRole('button',{name,exact:true})).toBeVisible()
  await expect(scene.getByRole('button',{name:'Автозаказ',exact:true})).toHaveCount(0)
  await expect(scene.getByRole('button',{name:'Касса',exact:true})).toHaveCount(1)
  const railBox=(await rail.boundingBox())!,sceneBox=(await scene.boundingBox())!
  expect(railBox.y-sceneBox.y).toBeGreaterThanOrEqual(0)
  expect(railBox.y-sceneBox.y).toBeLessThanOrEqual(20)
  expect(sceneBox.x+sceneBox.width-railBox.x-railBox.width).toBeGreaterThanOrEqual(-.5)
  expect(sceneBox.x+sceneBox.width-railBox.x-railBox.width).toBeLessThanOrEqual(20)
  const boxes=[]
  for(const button of await buttons.all()) {
    await expect(button).toHaveClass(/q-btn--outline/)
    const icon=button.locator('.q-icon').first()
    await expect(icon).toBeVisible()
    // A ligature string painted by a fallback font is not a displayed icon.
    // Check the selected single font, its loaded face and a one-glyph box.
    await expect.poll(()=>icon.evaluate(element=>{
      const style=getComputedStyle(element),box=element.getBoundingClientRect()
      return style.fontFamily.includes('Material Symbols Rounded')&&document.fonts.check(`${style.fontSize} "Material Symbols Rounded"`)
        &&box.width<=parseFloat(style.fontSize)*1.6&&box.height>0
    })).toBe(true)
    const box=(await button.boundingBox())!
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
    const frame=(await scene.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(frame.x)
    expect(box.y).toBeGreaterThanOrEqual(frame.y)
    expect(box.x+box.width).toBeLessThanOrEqual(frame.x+frame.width+.5)
    expect(box.y+box.height).toBeLessThanOrEqual(frame.y+frame.height+.5)
    boxes.push(box)
  }
  for(let index=1;index<boxes.length;index++) {
    const previous=boxes[index-1]!,current=boxes[index]!
    const activeLayout=layout??(Math.abs(current.y-previous.y)<=1?'row':'column')
    if(activeLayout==='column') {
      expect(current.y).toBeGreaterThanOrEqual(previous.y+previous.height)
      expect(Math.abs(current.x+current.width-previous.x-previous.width)).toBeLessThanOrEqual(1)
    }else {
      expect(Math.abs(current.y-previous.y)).toBeLessThanOrEqual(1)
      expect(current.x>=previous.x+previous.width||previous.x>=current.x+current.width).toBe(true)
    }
  }
  await noPageOverflow(page)
}

// The rail adapts to available scene height. With the header content fitting
// one row, 400px portrait fits the column; short landscape needs a compact row.
for(const viewport of [
  {width:1440,height:900,layout:'column'},
  {width:390,height:844,layout:'column'},
  {width:600,height:600,layout:'column'},
  {width:568,height:320,layout:'row'},
  {width:320,height:400,layout:'column'},
] as const) {
  test(`refined HUD: icon actions adapt without losing keyboard access ${viewport.width}×${viewport.height}`,async({page})=>{
    await page.setViewportSize(viewport)
    const state=await refinementScene(page)
    const menu=page.getByRole('button',{name:'Меню',exact:true})
    await expect(menu).toBeVisible()
    await expect(page.getByRole('group',{name:'Личный счёт',exact:true})).toContainText('KRD')
    const menuBox=(await menu.boundingBox())!,account=(await page.getByLabel('Личный счёт',{exact:true}).boundingBox())!
    expect(menuBox.width).toBeGreaterThanOrEqual(44)
    expect(menuBox.height).toBeGreaterThanOrEqual(44)
    expect(menuBox.x+menuBox.width).toBeLessThanOrEqual(account.x+.5)
    await expectRefinedActions(page,viewport.layout)
    const products=page.getByRole('navigation',{name:'Действия магазина'}).getByRole('button',{name:'Товары',exact:true})
    await tabTo(page,products)
    await visibleFocus(products)
    await page.keyboard.press('Enter')
    const dialog=page.getByRole('dialog',{name:'Товары · Центр',exact:true})
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('button',{name:'Настроить автозаказ',exact:true})).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(products).toBeFocused()
    expect(await stored(page)).toEqual(state)
  })
}

test('refined HUD: actual Chromium zoom 200% keeps icon actions and visible focus',async({},testInfo)=>{
  const extension=new URL('../fixtures/zoom-extension/',import.meta.url).pathname
  const context=await chromium.launchPersistentContext(testInfo.outputPath('refined-hud-zoom-profile'),{channel:'chromium',headless:true,baseURL:testInfo.project.use.baseURL!,viewport:{width:1440,height:900},args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]})
  try {
    let worker=context.serviceWorkers()[0]
    if(!worker)worker=await context.waitForEvent('serviceworker')
    const page=await context.newPage(),state=await refinementScene(page)
    const before=await page.evaluate(()=>({width:innerWidth,dpr:devicePixelRatio}))
    const zoom=await worker.evaluate(async()=>{
      const chrome=(globalThis as any).chrome
      const tab=(await chrome.tabs.query({})).find((candidate:any)=>candidate.url?.includes('127.0.0.1'))
      await chrome.tabs.setZoom(tab.id,2)
      return chrome.tabs.getZoom(tab.id)
    })
    expect(zoom).toBe(2)
    await page.waitForFunction(width=>innerWidth===width/2,before.width)
    expect(await page.evaluate(()=>devicePixelRatio)).toBe(before.dpr*2)
    const menu=page.getByRole('button',{name:'Меню',exact:true})
    await expect(menu).toBeVisible()
    const menuBox=(await menu.boundingBox())!
    expect(menuBox.width).toBeGreaterThanOrEqual(44)
    expect(menuBox.height).toBeGreaterThanOrEqual(44)
    await expectRefinedActions(page)
    const opener=page.getByRole('navigation',{name:'Действия магазина'}).getByRole('button',{name:'Касса',exact:true})
    await tabTo(page,opener);await page.keyboard.press('Enter')
    await expect(cashDialog(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await visibleFocus(opener)
    await noPageOverflow(page)
    expect(await stored(page)).toEqual(state)
  }finally{await context.close()}
})
