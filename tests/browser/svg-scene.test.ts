import { cashDialog } from './hud-helpers'
import {prepareAction} from './audit-helpers'
import { expect, test, type Page } from '@playwright/test'
import { config, instrumentStorage, stored, seed, tabTo } from './audit-helpers'
import { closeHud, openHud, selectQuasar, type HudArea } from './hud-helpers'
import { dayPhaseAt, type DayPhase, type GameConfig } from '../../src/game-core/game-config'
import { contractDemoConfig as demoConfig } from '../fixtures/retail-contract-config'
import { applyAction } from '../../src/game-core/actions'
import { newGame } from '../../src/game-core/game-state'
import { sceneCamera, sceneCelestialBody } from '../../src/components/scene-presentation'

const retailConfig:GameConfig = {...demoConfig, expenses:{kiosk:[],store:[]}, retail:{...demoConfig.retail!, customersPerDay:{kiosk:0,store:0}, time:{...demoConfig.retail!.time, dayRealSecondsPerHour:3600000, nightRealSecondsPerHour:3600000}}}

async function start(page: Page, modern = false, override?:GameConfig) {
  await page.addInitScript(c => { (window as Window & {__retailTestConfig?:unknown}).__retailTestConfig = c }, override ?? (modern ? retailConfig : config))
  await page.goto('/')
  await expect(page.getByTestId('owner')).toHaveText('1000')
}
const openingDialog = (page:Page) => page.getByRole('dialog',{name:'Открыть точку',exact:true})
async function submitOpening(page:Page,name='Точка 1') {
  const dialog=openingDialog(page)
  await expect(dialog).toBeVisible()
  await dialog.getByRole('textbox',{name:'Имя точки',exact:true}).fill(name)
  await dialog.getByRole('button',{name:/^Открыть ·/}).click()
}
async function openLocation(page:Page,name='Точка 1',first=true) {
  if(first)await page.getByRole('button',{name:/^Открыть ларёк \(\d+(?:[.,]\d+)? KRD\)$/}).click()
  else {
    await closeHud(page)
    await page.getByLabel('Выбранная точка',{exact:true}).click()
    await page.getByRole('option',{name:'Открыть точку',exact:true}).click()
  }
  await submitOpening(page,name)
  await expect(openingDialog(page)).toHaveCount(0)
  await expect(page.getByTestId('scene-selected-building')).toBeVisible()
}
function areaLauncher(page:Page,area:HudArea) {
  return page.getByRole('button',{name:area==='Настройки'?'Касса':['Журнал','Итоги','Прогноз'].includes(area)?'Статистика':area,exact:true})
}
async function openSceneHud(page:Page,area:HudArea,keyboard=false) {
  return openHud(page,area,keyboard)
}
async function stockForSale(page: Page) {
  await openLocation(page)
  await openHud(page,'Торговля')
  await page.getByRole('button',{name:'Пополнить кассу',exact:true}).click()
  await openHud(page,'Торговля')
  await page.getByRole('button',{name:'Подтвердить заказ',exact:true}).click()
  await openHud(page,'Торговля')
  await page.getByRole('button',{name:'Перейти к следующему дню',exact:true}).click()
  await page.getByRole('button',{name:'Начать торговый день',exact:true}).click()
}
async function observeSales(page: Page) {
  await page.evaluate(() => {
    const w = window as Window & {__sceneSales?:string[]}
    w.__sceneSales = []
    new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof Element && node.matches('[data-testid="scene-sale"]')) w.__sceneSales!.push(node.getAttribute('data-sale-id')!)
      }
    }).observe(document.querySelector('[data-scene-layer="transaction"]')!,{childList:true})
  })
}
const observedSales = (page: Page) => page.evaluate(() => (window as Window & {__sceneSales?:string[]}).__sceneSales)

test(`SVG: complete trade, rejection, reload and HUD operations stay intact`, async ({page}) => {
  await start(page)
  await stockForSale(page)
  await observeSales(page)
  const before = await stored(page)
  await page.getByRole('button',{name:'Продать',exact:true}).click()
  await expect(page.locator('p.sr-only[role="status"]')).toContainText('Продажа проведена')
  await expect(page.getByTestId('scene-status')).toHaveCount(0)
  const sold = await stored(page)
  expect(sold.location.cash).toBe(before.location.cash + 200)
  expect(sold.location.lots.reduce((sum:number,lot:{quantity:number})=>sum+lot.quantity,0)).toBe(10)
  expect(sold.entries.filter((entry:{kind:string})=>entry.kind==='Продажа')).toHaveLength(1)
  await expect(page.getByTestId('scene-sale')).toHaveCount(1)
  await expect.poll(()=>observedSales(page)).toHaveLength(1)
  await expect(page.getByTestId('scene-sale')).toHaveCount(0)
  await page.getByLabel('Количество чая').last().fill('99')
  await page.getByRole('button',{name:'Продать',exact:true}).click()
  await expect(page.locator('p.sr-only[role="status"]')).toContainText('Недостаточно товара')
  expect(await stored(page)).toEqual(sold)
  await expect(page.getByTestId('scene-sale')).toHaveCount(0)
  expect(await observedSales(page)).toHaveLength(1)
  await closeHud(page)
  await page.reload()
  await expect(page.getByTestId('scene-status')).toHaveCount(0)
  await expect(page.getByTestId('scene-sale')).toHaveCount(0)
  expect(await stored(page)).toEqual(sold)
  for (const area of ['Настройки','Автозаказ','Прогноз','Итоги','Журнал'] as const) {
    await openSceneHud(page,area,true)
    if(area==='Итоги')await expect(page.getByTestId('profit')).toHaveText('150 KRD')
    if(area==='Журнал')await expect(page.getByRole('cell',{name:'Продажа',exact:true})).toHaveCount(1)
    await closeHud(page)
    await expect(areaLauncher(page,area)).toBeFocused()
  }
})

test(`SVG: fits narrow and short screens without scene input interception`, async ({page}) => {
  await start(page)
  await openLocation(page)
  for (const viewport of [{width:1440,height:900},{width:390,height:844},{width:390,height:568},{width:844,height:390},{width:320,height:568}]) {
    await page.setViewportSize(viewport)
    await expect(page.getByTestId('store-scene')).toBeVisible()
    expect((await page.getByTestId('store-scene').boundingBox())!.height).toBeGreaterThan(viewport.height * .3)
    const dimensions = await page.evaluate(() => [document.documentElement.scrollWidth,document.documentElement.scrollHeight,document.body.scrollWidth,document.body.scrollHeight,innerWidth,innerHeight])
    expect(dimensions[0]).toBeLessThanOrEqual(dimensions[4]!)
    expect(dimensions[1]).toBeLessThanOrEqual(dimensions[5]!)
    expect(dimensions[2]).toBeLessThanOrEqual(dimensions[4]!)
    expect(dimensions[3]).toBeLessThanOrEqual(dimensions[5]!)
    await openHud(page,'Торговля')
    await closeHud(page)
  }
  await expect(page.locator('.svg-scene-art')).toHaveAttribute('aria-hidden','true')
  await expect(page.locator('.svg-scene-art')).toHaveCSS('pointer-events','none')
  await expect(page.locator('.svg-scene-art').locator('[aria-live]')).toHaveCount(0)
  await expect(page.getByTestId('store-scene').getByRole('log',{name:'События покупателей',exact:true})).toHaveAttribute('aria-live','polite')
  // Art remains decorative; the four legacy Quasar actions occupy the HUD
  // column inside its bounds, with exactly one cash action.
  await expect(page.getByTestId('store-scene').getByRole('navigation',{name:'Действия магазина'}).getByRole('button')).toHaveCount(4)
  const forbiddenControls='input,select,textarea,a[href],[contenteditable="true"],[role="button"]:not(button),[tabindex]:not(button):not(.q-focus-helper[tabindex="-1"])'
  await expect(page.locator('.svg-scene-art').locator(forbiddenControls)).toHaveCount(0)
  // The approved selector and clock occupy standard HUD containers on the scene.
  // Any additional focus target outside those containers/actions remains forbidden.
  expect(await page.getByTestId('store-scene').evaluate((scene,selector) => [...scene.querySelectorAll(selector)].filter(element => !element.closest('.svg-scene-point, .svg-scene-time, nav[aria-label="Действия магазина"]')).length,forbiddenControls)).toBe(0)
  const locationControl=page.getByTestId('store-scene').getByRole('combobox',{name:'Выбранная точка',exact:true})
  await expect(locationControl).toHaveCount(1)
  const clock=page.getByTestId('store-scene').getByTestId('game-clock')
  await expect(clock).toHaveCount(1)
  for(const control of [locationControl,clock]){
    await tabTo(page,control)
    await expect(control).toBeFocused()
    const box=(await control.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.x+box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
    expect(box.y+box.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  }
  await expect(page.getByTestId('store-scene').getByRole('button',{name:'Касса',exact:true})).toHaveCount(1)
  await page.getByTestId('cash-scene-launcher').focus()
  await page.keyboard.press('Enter')
  await expect(cashDialog(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('cash-scene-launcher')).toBeFocused()
})

test('old scene URLs and saved visual settings preserve the game', async ({page}) => {
  await start(page)
  await expect(page.locator('svg.svg-scene-art')).toBeVisible()
  await openLocation(page)
  const snapshot = {...await stored(page), settings:{scene:'html'}}
  await seed(page,snapshot)
  for (const url of ['/', '/?scene=html', '/#/?scene=html']) {
    await page.goto(url)
    await expect(page.getByTestId('scene-selected-building')).toBeVisible()
    await expect(page.getByTestId('scene-sale')).toHaveCount(0)
    await openSceneHud(page,'Настройки')
    await expect(page.getByText('Вариант сцены',{exact:true})).toHaveCount(0)
    await closeHud(page)
    expect(await stored(page)).toEqual(snapshot)
  }
})

test('SVG layers show only the selected kiosk or store and retain every saved network point', async ({page},testInfo) => {
  await start(page)
  await expect(page.getByTestId('scene-empty')).toBeVisible()
  await expect(page.locator('[data-scene-layer="background"]')).toHaveCount(1)
  await expect(page.locator('[data-scene-layer="locations"]')).toHaveCount(1)
  await expect(page.locator('[data-scene-layer="transaction"]')).toHaveCount(1)
  await openLocation(page)
  for (const level of ['kiosk','store'] as const) {
    if (level === 'store') {
      await openHud(page,'Торговля')
      await page.getByRole('button',{name:'Пополнить кассу',exact:true}).click()
      await openSceneHud(page,'Настройки')
      await page.getByRole('region',{name:'Развитие точки',exact:true}).getByRole('button',{name:/^Улучшить до\s*Магазин\s*\(200 KRD\)$/}).click()
      await closeHud(page)
    }
    await expect(page.getByTestId('scene-selected-building').locator(`[data-building="${level}"]`)).toHaveCount(1)
    await expect(page.getByTestId('store-scene').locator('[data-testid="scene-level"],[data-testid="scene-network"],[data-testid="scene-status"]')).toHaveCount(0)
    for (const viewport of [{width:1440,height:900},{width:390,height:844}]) {
      await page.setViewportSize(viewport)
      await page.screenshot({path:testInfo.outputPath(`${level}-${viewport.width}.png`)})
    }
  }
  const first=(await stored(page)).location
  await openLocation(page,'Точка 2',false)
  await openLocation(page,'Точка 3',false)
  const network=await stored(page)
  expect(network.locations).toHaveLength(3)
  expect(network.locations.find((point:{id:string})=>point.id===first.id)).toEqual(first)
  expect(network.entries.filter((entry:{kind:string})=>entry.kind==='Открытие')).toHaveLength(3)
  await expect(page.locator('[data-scene-layer="locations"] > [data-location-id]')).toHaveCount(1)
  await expect(page.getByTestId('scene-selected-building')).toHaveAttribute('data-location-id',network.selectedLocationId)
  await expect(page.getByTestId('scene-network')).toHaveCount(0)
  await selectQuasar(page,page.getByLabel('Выбранная точка'),{label:'Точка 1 · Магазин'})
  await expect(page.getByTestId('scene-selected-building').locator('[data-building="store"]')).toHaveCount(1)
  expect((await stored(page)).location).toEqual(first)
  await expect(page.locator('[data-scene-layer="locations"] > [data-location-id]')).toHaveCount(1)
  await page.screenshot({path:testInfo.outputPath('network-390.png')})
  await page.setViewportSize({width:1440,height:900})
  await page.screenshot({path:testInfo.outputPath('network-1440.png')})
  for (const viewport of [{width:390,height:844},{width:320,height:568}]) {
    await page.setViewportSize(viewport)
    await expect.poll(async () => (await page.getByTestId('scene-selected-building').boundingBox())!.width).toBeGreaterThan(180)
    await page.screenshot({path:testInfo.outputPath(`store-${viewport.width}x${viewport.height}.png`)})
  }
})

test('reduced motion gives one static, short completed-purchase sign', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'})
  await start(page)
  await stockForSale(page)
  await observeSales(page)
  await page.getByRole('button',{name:'Продать',exact:true}).click()
  const sale = page.getByTestId('scene-sale')
  await expect(sale).toHaveCount(1)
  await expect(sale).toHaveCSS('animation-name','none')
  await expect(sale).toHaveCSS('transform','none')
  await expect(sale).toHaveCSS('opacity','1')
  await expect(sale).toHaveCount(0)
  expect(await observedSales(page)).toHaveLength(1)
})

test('historical controlled batch retains every sale without presentation replay on load', async ({page}) => {
  await start(page)
  await stockForSale(page)
  await observeSales(page)
  await openHud(page,'Автозаказ')
  await prepareAction(page,{type:'simulate',days:3,customers:2})
  const snapshot = await stored(page)
  expect(snapshot.entries.filter((entry:{kind:string})=>entry.kind==='Продажа').length).toBeGreaterThan(1)
  // Controlled simulation remains an internal operation. Loading its historic
  // result obeys the current no-replay contract, as does absolute UI skipping.
  await observeSales(page)
  expect(await observedSales(page)).toHaveLength(0)
  await expect(page.getByTestId('scene-sale')).toHaveCount(0)
  await page.reload()
  await expect(page.getByTestId('scene-selected-building')).toBeVisible()
  await expect(page.getByTestId('scene-sale')).toHaveCount(0)
  expect(await stored(page)).toEqual(snapshot)
})

test('a rejected persistence write cannot show a completed sale', async ({page}) => {
  await instrumentStorage(page)
  await start(page)
  await stockForSale(page)
  await observeSales(page)
  const before = await stored(page)
  await page.evaluate(()=>{(window as Window & {__storageFault?:boolean}).__storageFault=true})
  await page.getByRole('button',{name:'Продать',exact:true}).click()
  await expect(page.locator('p.sr-only[role="status"]')).toContainText('сохран')
  await expect(page.getByTestId('scene-sale')).toHaveCount(0)
  expect(await observedSales(page)).toHaveLength(0)
  expect(await stored(page)).toEqual(before)
})

for (const viewport of [{width:1440,height:900},{width:320,height:568}]) {
  test(`keyboard settings retain focus and saved progress at ${viewport.width}×${viewport.height}`, async ({page}) => {
    await page.setViewportSize(viewport)
    await start(page)
    await openLocation(page)
    const before = await stored(page)
    const settings = page.getByRole('dialog',{name:'Точка 1',exact:true})
    await openSceneHud(page,'Настройки',true)
    await expect(settings).toBeVisible()
    await page.keyboard.press('Tab')
    await expect.poll(() => settings.evaluate(el=>el.contains(document.activeElement))).toBe(true)
    await closeHud(page)
    await expect(areaLauncher(page,'Настройки')).toBeFocused()
    expect(await stored(page)).toEqual(before)
  })
}

async function seedScene(page:Page, level:'kiosk'|'store', count=1) {
  let state=newGame(retailConfig.ownerStart)
  for(let i=0;i<count;i++) {
    state=applyAction(state,{type:'open'},retailConfig)
    if(level==='store') {
      state=applyAction(state,{type:'transfer',direction:'in',amount:200},retailConfig)
      state=applyAction(state,{type:'upgrade'},retailConfig)
    }
  }
  state=applyAction(state,{type:'select-location',id:'location-1'},retailConfig)
  await seed(page,state)
  await expect(page.getByTestId('scene-selected-building')).toBeVisible()
}
async function sceneGeometry(page:Page) {
  return page.getByTestId('store-scene').evaluate(scene=>{
    const area=scene.getBoundingClientRect(), art=scene.querySelector('svg')!.getBoundingClientRect()
    const selected=scene.querySelector('[data-testid="scene-selected-building"]')!.getBoundingClientRect()
    const cash=scene.querySelector('[data-testid="cash-scene-launcher"]')!.getBoundingClientRect()
    const buildings=scene.querySelectorAll('[data-scene-layer="locations"] > [data-location-id]')
    const inside=(r:DOMRect)=>r.left>=area.left-.5&&r.right<=area.right+.5&&r.top>=area.top-.5&&r.bottom<=area.bottom+.5
    return {sceneHeight:area.height,selectedWidth:selected.width,selectedHeight:selected.height,fill:Math.abs(art.left-area.left)<1&&Math.abs(art.right-area.right)<1&&Math.abs(art.top-area.top)<1&&Math.abs(art.bottom-area.bottom)<1,buildingInside:inside(selected),cashInside:inside(cash),cashHeight:cash.height,onlySelected:buildings.length===1&&buildings[0]===scene.querySelector('[data-testid="scene-selected-building"]'),overflow:document.documentElement.scrollWidth>innerWidth||document.documentElement.scrollHeight>innerHeight}
  })
}

test('SVG framing fills the block, shows one selected facade and resizes continuously', async ({page}) => {
  await start(page,true)
  await seedScene(page,'store',3)
  for (const viewport of [{width:320,height:568},{width:390,height:844},{width:844,height:390},{width:1440,height:900}]) {
    await page.setViewportSize(viewport)
    await expect.poll(()=>sceneGeometry(page),{message:JSON.stringify(viewport)}).toMatchObject({fill:true,buildingInside:true,cashInside:true,onlySelected:true,overflow:false})
  }
  for (const pair of [ [{width:631,height:900},{width:632,height:900}], [{width:390,height:614},{width:390,height:615}], [{width:390,height:650},{width:390,height:651}], [{width:900,height:500},{width:900,height:501}] ]) {
    const widths=[]
    for (const viewport of pair) {
      await page.setViewportSize(viewport)
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
      widths.push((await page.getByTestId('scene-selected-building').boundingBox())!.width)
    }
    expect(Math.abs(widths[1]!/widths[0]!-1), JSON.stringify({pair,widths})).toBeLessThan(.03)
  }
})

async function worldComposition(page:Page) {
  return page.getByTestId('store-scene').evaluate(async scene=>{
    // Measure after ResizeObserver/Vue have settled, without a timing sleep.
    const measure=()=>{
      const bounds=scene.getBoundingClientRect()
      const building=scene.querySelector('[data-testid="scene-selected-building"]')!.getBoundingClientRect()
      const tree=scene.querySelector('[data-testid="scene-tree"]')!.getBoundingClientRect()
      const ground=scene.querySelector('[data-testid="scene-ground"]')!.getBoundingClientRect()
      const light=scene.querySelector('[data-testid="scene-sun"],[data-testid="scene-moon"]')!.getBoundingClientRect()
      return {
        bounds:bounds.toJSON(),building:building.toJSON(),light:light.toJSON(),
        aspect:building.width/building.height,
        treeX:(tree.x+tree.width/2-building.x-building.width/2)/building.width,
        treeY:(tree.y+tree.height/2-building.y-building.height/2)/building.height,
        treeWidth:tree.width/building.width,treeHeight:tree.height/building.height,
        groundY:(ground.top-building.bottom)/building.height,
        lightInside:light.left>=bounds.left&&light.right<=bounds.right&&light.top>=bounds.top&&light.bottom<=bounds.bottom,
      }
    }
    let previous='',unchanged=0
    for(let frame=0;frame<30;frame++){
      await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()))
      const result=measure(),serialized=JSON.stringify(result)
      unchanged=serialized===previous?unchanged+1:0
      if(unchanged>=3)return result
      previous=serialized
    }
    throw new Error('World composition did not settle within 30 animation frames')
  })
}

test('refined scene: contain centers both levels and keeps world objects fixed across aspect ratios',async({page})=>{
  await start(page,true)
  for(const level of ['kiosk','store'] as const){
    await seedScene(page,level)
    const saved=await stored(page)
    let reference:Awaited<ReturnType<typeof worldComposition>>|undefined
    for(const viewport of [{width:1440,height:900},{width:390,height:844},{width:600,height:600},{width:500,height:540},{width:568,height:320},{width:320,height:400},{width:1200,height:320}]){
      await page.setViewportSize(viewport)
      await expect(page.getByTestId('scene-tree')).toHaveCount(1)
      await expect(page.getByTestId('scene-ground')).toHaveCount(1)
      const composition=await worldComposition(page)
      const {bounds,building}=composition
      expect(building.left,JSON.stringify({level,viewport,composition})).toBeGreaterThanOrEqual(bounds.left+4)
      expect(building.right).toBeLessThanOrEqual(bounds.right-4)
      expect(building.top).toBeGreaterThanOrEqual(bounds.top+4)
      expect(building.bottom).toBeLessThanOrEqual(bounds.bottom-4)
      expect(Math.abs(building.x+building.width/2-bounds.x-bounds.width/2)).toBeLessThanOrEqual(2)
      expect(Math.abs(building.y+building.height/2-bounds.y-bounds.height/2)).toBeLessThanOrEqual(2)
      // Celestial bodies follow the visible viewBox, independently of fixed scenery.
      expect(composition.lightInside).toBe(true)
      if(reference){
        expect(composition.aspect).toBeCloseTo(reference.aspect,3)
        for(const key of ['treeX','treeY','treeWidth','treeHeight','groundY'] as const)expect(composition[key],`${key} at ${viewport.width}×${viewport.height}`).toBeCloseTo(reference[key],2)
      }else reference=composition
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight&&document.body.scrollWidth<=innerWidth&&document.body.scrollHeight<=innerHeight&&scrollX===0&&scrollY===0)).toBe(true)
      expect(await stored(page)).toEqual(saved)
    }
  }
})

for (const viewport of [{width:844,height:390},{width:667,height:375},{width:568,height:320},{width:598,height:400},{width:599,height:400},{width:600,height:400},{width:599,height:399},{width:599,height:401},{width:479,height:400},{width:399,height:400},{width:320,height:400},{width:599,height:500},{width:599,height:501}]) {
  test(`empty SVG plot and opening feedback remain usable at ${viewport.width}×${viewport.height}`, async ({page},testInfo) => {
    await page.setViewportSize(viewport)
    await instrumentStorage(page)
    await start(page,true)
    const opener=page.getByRole('button',{name:/^Открыть ларёк \(\d+(?:[.,]\d+)? KRD\)$/})
    await expect.poll(()=>page.getByTestId('scene-empty').evaluate(el=>{
      const plot=el.getBoundingClientRect(), scene=el.closest('[data-testid="store-scene"]')!.getBoundingClientRect()
      const button=document.querySelector('#open-location')!.getBoundingClientRect()
      return plot.width>100&&plot.height>55&&plot.left>=scene.left&&plot.right<=scene.right&&plot.top>=scene.top&&plot.bottom<=scene.bottom
        &&button.left>=scene.left&&button.right<=scene.right&&button.top>=scene.top&&button.bottom<=scene.bottom&&button.height>=44
    })).toBe(true)
    await page.screenshot({path:testInfo.outputPath('empty-landscape.png')})
    const before=await stored(page)
    await page.evaluate(()=>{(window as Window & {__storageFault?:boolean}).__storageFault=true})
    await opener.focus()
    await page.keyboard.press('Enter')
    await submitOpening(page)
    const feedback=page.locator('#open-feedback')
    await expect(feedback).toContainText('Не удалось сохранить')
    await expect(page.getByTestId('scene-empty')).toBeVisible()
    expect(await stored(page)).toEqual(before)
    // The form/error now live in Quasar's bounded dialog, preserving the no-body-scroll guarantee.
    await feedback.scrollIntoViewIfNeeded()
    const bounds=await feedback.boundingBox(), dialog=await openingDialog(page).boundingBox()
    expect(bounds!.y).toBeGreaterThanOrEqual(dialog!.y)
    expect(bounds!.y+bounds!.height).toBeLessThanOrEqual(dialog!.y+dialog!.height+.5)
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight&&scrollY===0)).toBe(true)
    await page.screenshot({path:testInfo.outputPath('opening-error-landscape.png')})
    const confirm=openingDialog(page).getByRole('button',{name:/^Открыть ·/})
    await confirm.scrollIntoViewIfNeeded()
    await confirm.focus()
    await expect(confirm).toBeFocused()
    await expect(confirm).toBeEnabled()
    await expect(openingDialog(page).getByRole('textbox',{name:'Имя точки',exact:true})).toHaveValue('Точка 1')
    await page.evaluate(()=>{(window as Window & {__storageFault?:boolean}).__storageFault=false})
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('scene-selected-building')).toBeVisible()
    await expect(openingDialog(page)).toHaveCount(0)
    const saved=await stored(page)
    expect(saved.owner).toBe(before.owner-100)
    expect(saved.entries.filter((entry:{kind:string})=>entry.kind==='Открытие')).toHaveLength(1)
  })
}

test('short landscape SVG keeps the selected kiosk or store readable throughout network growth', async ({page},testInfo) => {
  await start(page,true)
  for(const [stage,level,count] of [['kiosk','kiosk',1],['store','store',1],['store-network','store',3]] as const) {
    await seedScene(page,level,count)
    await expect(page.getByTestId('scene-selected-building').locator('[data-building]')).toHaveAttribute('data-building',level)
    for (const viewport of [{width:568,height:320},{width:667,height:375},{width:844,height:390},{width:599,height:400},{width:844,height:499}]) {
      await page.setViewportSize(viewport)
      await expect.poll(async()=>{const g=await sceneGeometry(page);return g.sceneHeight>60&&g.selectedWidth>70&&g.selectedHeight>45&&g.fill&&g.buildingInside&&g.cashInside&&g.cashHeight>=44&&g.onlySelected&&!g.overflow}).toBe(true)
      await page.getByTestId('cash-scene-launcher').click()
      await expect(cashDialog(page)).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.getByTestId('cash-scene-launcher')).toBeFocused()
      await page.screenshot({path:testInfo.outputPath(`${stage}-${viewport.width}x${viewport.height}.png`)})
    }
  }
})

for (const reducedMotion of ['no-preference','reduce'] as const) {
  test(`opening money rejection keeps the full CTA and error reachable without page scrolling (${reducedMotion})`, async ({page},testInfo) => {
    await page.setViewportSize({width:568,height:320})
    await page.emulateMedia({reducedMotion})
    await page.addInitScript(c=>{(window as Window & {__retailTestConfig?:unknown}).__retailTestConfig=c},{...retailConfig,ownerStart:50})
    await page.goto('/')
    await expect(page.getByTestId('owner')).toHaveText('50')
    const opener=page.getByRole('button',{name:/^Открыть ларёк \(\d+(?:[.,]\d+)? KRD\)$/})
    await opener.focus()
    await page.keyboard.press('Enter')
    await submitOpening(page)
    await expect(page.locator('#open-feedback')).toContainText('Недостаточно денег')
    await page.locator('#open-feedback').scrollIntoViewIfNeeded()
    await expect.poll(()=>openingDialog(page).evaluate(el=>{
      const anchor=el.getBoundingClientRect(), error=el.querySelector('#open-feedback')!.getBoundingClientRect()
      return error.top>=anchor.top&&error.bottom<=anchor.bottom+.5
    })).toBe(true)
    const confirm=openingDialog(page).getByRole('button',{name:/^Открыть ·/})
    await confirm.scrollIntoViewIfNeeded()
    await expect.poll(()=>openingDialog(page).evaluate(el=>el.contains(document.activeElement))).toBe(true)
    await tabTo(page,confirm)
    await expect.poll(()=>confirm.evaluate(el=>{
      const button=el.getBoundingClientRect()
      return button.top>=0&&button.bottom<=innerHeight+.5&&button.height>=44
    })).toBe(true)
    await expect(confirm).toBeFocused()
    await expect(confirm).toBeEnabled()
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight&&scrollY===0)).toBe(true)
    expect((await stored(page)).owner).toBe(50)
    await page.screenshot({path:testInfo.outputPath('money-rejection-full-cta.png')})
    await page.keyboard.press('Escape')
    await expect(openingDialog(page)).toHaveCount(0)
    await expect(opener).toBeFocused()
    expect((await opener.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  })
}

// Reload first mounts with a default camera frame. Wait for ResizeObserver,
// Vue's camera update and the resulting header layout before taking either side
// of the exact four-phase comparison. Three unchanged frames also detect a late
// second layout pass without relying on a machine-specific timeout.
async function settledSceneGeometry(page:Page) {
  return page.getByTestId('store-scene').evaluate(async scene=>{
    const measure=()=>({
      viewBox:scene.querySelector('svg')!.getAttribute('viewBox'),
      scene:scene.getBoundingClientRect().toJSON(),
      building:scene.querySelector('[data-testid="scene-selected-building"]')!.getBoundingClientRect().toJSON(),
      cash:scene.querySelector('[data-testid="cash-scene-launcher"]')!.getBoundingClientRect().toJSON(),
    })
    let previous='', unchanged=0
    for(let frame=0;frame<30;frame++) {
      await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()))
      const geometry=measure(), serialized=JSON.stringify(geometry)
      unchanged=serialized===previous?unchanged+1:0
      if(unchanged>=3)return geometry
      previous=serialized
    }
    throw new Error('Scene camera and controls did not settle within 30 animation frames')
  })
}

test('four phases change lighting without moving scene objects or cash controls',async({page})=>{
  await start(page,true)
  await seedScene(page,'store',3)
  for(const viewport of [{width:1440,height:900},{width:390,height:844},{width:568,height:320}]) {
    await page.setViewportSize(viewport)
    const state=await stored(page)
    let before:Awaited<ReturnType<typeof settledSceneGeometry>>|undefined
    const backgrounds=new Set<string>()
    for(const [hour,phase] of [[7,'morning'],[12,'day'],[19,'evening'],[22,'night']] as const) {
      state.hour=hour
      await seed(page,state)
      await expect(page.getByTestId('store-scene')).toHaveAttribute('data-time-of-day',phase)
      await expect(page.locator('[data-scene-layer="background"]')).toHaveAttribute('data-palette',phase)
      await expect(page.getByTestId('scene-sun')).toHaveCount(hour>=6&&hour<18?1:0)
      await expect(page.getByTestId('scene-moon')).toHaveCount(hour>=6&&hour<18?0:1)
      const actions=page.getByRole('navigation',{name:'Действия магазина'}).getByRole('button')
      await expect(actions).toHaveCount(3)
      for(const action of await actions.all()){
        await expect(action).toHaveClass(/q-btn--outline/)
        await expect(action.locator('.q-icon').first()).toBeVisible()
      }
      backgrounds.add(await page.locator('[data-scene-layer="background"] > rect').first().evaluate(el=>getComputedStyle(el).fill))
      const geometry=await settledSceneGeometry(page)
      if(before)expect(geometry).toEqual(before)
      else before=geometry
      await expect(page.getByTestId('scene-visitor')).toHaveCount(0)
      await expect(page.getByTestId('scene-sale')).toHaveCount(0)
      await expect.poll(()=>sceneGeometry(page)).toMatchObject({onlySelected:true,buildingInside:true,cashInside:true,overflow:false})
      expect(await stored(page)).toEqual(state)
    }
    expect(backgrounds.size).toBe(4)
  }
})

test('sun and moon follow the visible scene arc across sunrise, sunset and midnight',async({page})=>{
  await start(page,true)
  await seedScene(page,'store')
  for(const viewport of [{width:1440,height:900},{width:390,height:844},{width:1200,height:320}]){
    await page.setViewportSize(viewport)
    const state=await stored(page)
    const positions=new Map<number,{x:number;y:number}>()
    for(const hour of [6,12,17+59/60,18,23+59/60,0,1/60,5+59/60]){
      state.hour=hour
      await seed(page,state)
      const body=hour>=6&&hour<18?'sun':'moon'
      await expect(page.getByTestId(`scene-${body}`)).toHaveCount(1)
      const composition=await worldComposition(page)
      if(hour===6||hour===18)expect(composition.light.right).toBeLessThan(composition.bounds.left)
      else if(hour===17+59/60||hour===5+59/60)expect(composition.light.left).toBeGreaterThan(composition.bounds.right)
      else expect(composition.lightInside).toBe(true)
      positions.set(hour,await page.getByTestId('scene-celestial').evaluate(el=>{
        // SVGTransform matrices use float32; preserve the serialized coordinates
        // for the existing strict geometric precision checks.
        const values=/^translate\(([-+\d.e]+) ([-+\d.e]+)\)$/.exec(el.getAttribute('transform')!)!
        return {x:Number(values[1]),y:Number(values[2])}
      }))
      expect(await stored(page)).toEqual(state)
    }
    const dawn=positions.get(6)!,noon=positions.get(12)!,dusk=positions.get(17+59/60)!
    const roofY=await page.getByTestId('scene-selected-building').evaluate(el=>(el as unknown as SVGGraphicsElement).getBBox().y)
    const visibleHeight=await page.getByTestId('store-scene').locator('svg').first().evaluate(el=>Number(el.getAttribute('viewBox')!.split(/\s+/)[3]))
    expect(dawn.y).toBeCloseTo(roofY+visibleHeight/5,5)
    expect(dawn.x).toBeLessThan(noon.x)
    expect(noon.x).toBeLessThan(dusk.x)
    expect(noon.y).toBeLessThan(dawn.y)
    expect(noon.y).toBeLessThan(dusk.y)
    expect(positions.get(18)).toEqual(dawn)
    expect(positions.get(0)).toEqual(noon)
    expect(positions.get(23+59/60)!.x).toBeLessThan(positions.get(0)!.x)
    expect(positions.get(0)!.x).toBeLessThan(positions.get(1/60)!.x)
    expect(positions.get(5+59/60)!.x).toBeCloseTo(dusk.x,8)
  }
})

test('celestial colors stay fixed while ambient lighting still affects only the scenery',async({page})=>{
  const active:GameConfig={...retailConfig,dayPhase:{boundaries:{morning:360,day:600,evening:840,night:1320}}}
  await start(page,true,active)
  await seedScene(page,'store')
  const state=await stored(page)
  const colors=new Map<string,string>()
  for(const [hour,phase,body,expected] of [
    [7,'morning','sun','rgb(255, 213, 79)'],
    [12,'day','sun','rgb(255, 213, 79)'],
    [16,'evening','sun','rgb(255, 213, 79)'],
    [19,'evening','moon','rgb(255, 236, 179)'],
    [23,'night','moon','rgb(255, 236, 179)'],
  ] as const){
    state.hour=hour
    await seed(page,state)
    await expect(page.getByTestId('store-scene')).toHaveAttribute('data-time-of-day',phase)
    const color=await page.getByTestId(`scene-${body}`).evaluate(el=>{
      for(let node:Element|null=el;node&&node.tagName.toLowerCase()!=='svg';node=node.parentElement){
        if(getComputedStyle(node).filter!=='none')throw new Error('Ambient filter reached celestial body')
      }
      return getComputedStyle(el).fill
    })
    expect(color).toBe(expected)
    if(colors.has(body))expect(color).toBe(colors.get(body))
    colors.set(body,color)
    for(const layer of ['locations','landscape']){
      const element=page.locator(`[data-scene-layer="${layer}"]`)
      if(phase==='day')await expect(element).not.toHaveAttribute('filter',/./)
      else await expect(element).toHaveAttribute('filter','url(#svg-scene-lighting)')
    }
    // Lighting lives in isolated filter inputs, with no full-scene veil above the light.
    await expect(page.getByTestId('store-scene').locator('svg.svg-scene-art > rect')).toHaveCount(0)
    expect(await stored(page)).toEqual(state)
  }
})

test('celestial interpolation changes only SVG between committed minutes and respects reduced motion',async({page})=>{
  const active:GameConfig={...retailConfig,retail:{...retailConfig.retail!,time:{...retailConfig.retail!.time,dayRealSecondsPerHour:30,nightRealSecondsPerHour:30}}}
  const epoch=new Date('2026-12-11T09:00:00Z')
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.clock.install({time:epoch})
  await page.clock.pauseAt(epoch)
  await start(page,true,active)
  await seedScene(page,'store')
  const x=()=>page.getByTestId('scene-celestial').evaluate(el=>Number(/^translate\(([-+\d.e]+) /.exec(el.getAttribute('transform')!)![1]))
  const before=await x()
  await page.clock.runFor(500)
  await expect.poll(async()=>(await stored(page)).minute).toBe(601)
  const committed=await stored(page)
  await page.clock.runFor(200)
  const midway=await x()
  expect(midway).toBeGreaterThan(before)
  expect(await stored(page)).toEqual(committed)
  await page.clock.runFor(100)
  expect(await x()).toBeGreaterThan(midway)
  expect(await stored(page)).toEqual(committed)
  await page.emulateMedia({reducedMotion:'reduce'})
  await expect.poll(()=>page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true)
  await page.clock.runFor(0)
  // Media emulation changes matchMedia before its change listener/Vue render.
  // Wait for the accepted committed target without advancing animation time;
  // an unhandled reduced-motion change cannot satisfy this while clocks pause.
  const frame=(await page.locator('.svg-scene-art').boundingBox())!
  const target=sceneCelestialBody(sceneCamera(frame.width,frame.height,'store'),'store',committed.hour).x
  await expect.poll(x).toBe(target)
  const snapped=await x()
  await page.clock.runFor(100)
  expect(await x()).toBe(snapped)
  expect(await stored(page)).toEqual(committed)
})

const defaultPhaseCases:[number,DayPhase][]=[
  [0,'night'],[359,'night'],[360,'morning'],[361,'morning'],[599,'morning'],
  [600,'day'],[601,'day'],[1079,'day'],[1080,'evening'],[1081,'evening'],
  [1319,'evening'],[1320,'night'],[1321,'night'],[1439,'night'],
]
const customPhaseConfig:GameConfig={...retailConfig,dayPhase:{boundaries:{morning:317,day:601,evening:1111,night:1333}}}
const customPhaseCases:[number,DayPhase][]=[
  [0,'night'],[316,'night'],[317,'morning'],[318,'morning'],[600,'morning'],
  [601,'day'],[602,'day'],[1110,'day'],[1111,'evening'],[1112,'evening'],
  [1332,'evening'],[1333,'night'],[1334,'night'],[1439,'night'],
]

test('phase contract accepts every minute exactly once and rejects invalid configured boundaries',()=>{
  for(const [active,cases,expectedCounts] of [
    [retailConfig,defaultPhaseCases,{morning:240,day:480,evening:240,night:480}],
    [customPhaseConfig,customPhaseCases,{morning:284,day:510,evening:222,night:424}],
  ] as const) {
    for(const [minute,phase] of cases)expect(dayPhaseAt(active,minute/60),String(minute)).toBe(phase)
    const counts:Record<DayPhase,number>={morning:0,day:0,evening:0,night:0}
    for(let minute=0;minute<1440;minute++)counts[dayPhaseAt(active,minute/60)]++
    expect(counts).toEqual(expectedCounts)
  }
  for(const boundaries of [
    {morning:-1,day:600,evening:1080,night:1320},
    {morning:360,day:360,evening:1080,night:1320},
    {morning:360,day:600,evening:600,night:1320},
    {morning:360,day:600,evening:1080.5,night:1320},
    {morning:360,day:600,evening:1080,night:1440},
    {morning:360,day:600,evening:1080,night:NaN},
  ])expect(()=>dayPhaseAt({...retailConfig,dayPhase:{boundaries}},12)).toThrow('границы')
  for(const hour of [-1,24,NaN,Infinity])expect(()=>dayPhaseAt(retailConfig,hour)).toThrow('время')
})

for(const [label,active,cases] of [['default',retailConfig,defaultPhaseCases],['custom',customPhaseConfig,customPhaseCases]] as const) {
  test(`scene uses ${label} minute boundaries including midnight and both sides of every phase`,async({page})=>{
    await start(page,true,active)
    await seedScene(page,'kiosk',2)
    const state=await stored(page)
    for(const [minute,phase] of cases) {
      state.hour=minute/60
      await seed(page,state)
      await expect(page.getByTestId('store-scene'),String(minute)).toHaveAttribute('data-time-of-day',phase)
      await expect(page.locator('[data-scene-layer="background"]')).toHaveAttribute('data-palette',phase)
      await expect(page.locator('[data-scene-layer="locations"] > [data-location-id]')).toHaveCount(1)
      await expect(page.getByTestId('scene-selected-building')).toHaveAttribute('data-location-id',state.selectedLocationId)
      expect(await stored(page)).toEqual(state)
    }
  })
}
