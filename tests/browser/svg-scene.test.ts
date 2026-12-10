import { expect, test, type Page } from '@playwright/test'
import { config, instrumentStorage, stored, seed } from './audit-helpers'
import { closeHud, openHud, selectQuasar } from './hud-helpers'
import { demoConfig, type GameConfig } from '../../src/game-core/game-config'
import { applyAction } from '../../src/game-core/actions'
import { newGame } from '../../src/game-core/game-state'

const retailConfig:GameConfig = {...demoConfig, expenses:{kiosk:[],store:[]}, retail:{...demoConfig.retail!, customersPerDay:{kiosk:0,store:0}, time:{...demoConfig.retail!.time, dayRealSecondsPerHour:3600000, nightRealSecondsPerHour:3600000}}}

async function start(page: Page, modern = false) {
  await page.addInitScript(c => { (window as Window & {__retailTestConfig?:unknown}).__retailTestConfig = c }, modern ? retailConfig : config)
  await page.goto('/')
  await expect(page.getByTestId('owner')).toHaveText('1000')
}
async function stockForSale(page: Page) {
  await page.getByRole('button',{name:'Открыть ларёк',exact:true}).click()
  await openHud(page,'Торговля')
  await page.getByRole('button',{name:'Пополнить кассу',exact:true}).click()
  await page.getByRole('button',{name:'Подтвердить заказ',exact:true}).click()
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
  await expect(page.getByTestId('scene-status')).toContainText('Продано 10')
  const sold = await stored(page)
  expect(sold.location.cash).toBe(before.location.cash + 200)
  expect(sold.location.lots.reduce((sum:number,lot:{quantity:number})=>sum+lot.quantity,0)).toBe(10)
  expect(sold.entries.filter((entry:{kind:string})=>entry.kind==='Продажа')).toHaveLength(1)
  await expect(page.getByTestId('scene-sale')).toHaveCount(1)
  await expect.poll(()=>observedSales(page)).toHaveLength(1)
  await expect(page.getByTestId('scene-sale')).toHaveCount(0)
  await page.getByLabel('Количество чая').last().fill('99')
  await page.getByRole('button',{name:'Продать',exact:true}).click()
  await expect(page.getByRole('status')).toContainText('Недостаточно товара')
  expect(await stored(page)).toEqual(sold)
  await expect(page.getByTestId('scene-sale')).toHaveCount(0)
  expect(await observedSales(page)).toHaveLength(1)
  await closeHud(page)
  await page.reload()
  await expect(page.getByTestId('scene-status')).toContainText('Продано 10')
  await expect(page.getByTestId('scene-sale')).toHaveCount(0)
  expect(await stored(page)).toEqual(sold)
  for (const area of ['Настройки','Автозаказ','Прогноз','Итоги','Журнал'] as const) {
    await openHud(page,area,true)
    await closeHud(page)
    await expect(page.getByRole('button',{name:area,exact:true})).toBeFocused()
  }
})

test(`SVG: fits narrow and short screens without scene input interception`, async ({page}) => {
  await start(page)
  await page.getByRole('button',{name:'Открыть ларёк',exact:true}).click()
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
  await expect(page.getByTestId('store-scene').locator('[aria-live]')).toHaveCount(0)
  // Scene art stays decorative; the new cash card is the only interactive scene control.
  await expect(page.getByTestId('store-scene').locator('button,input,[tabindex]')).toHaveCount(1)
  await page.getByTestId('cash-scene-launcher').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog',{name:'Касса · Точка 1',exact:true})).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('cash-scene-launcher')).toBeFocused()
})

test('old scene URLs and saved visual settings preserve the game', async ({page}) => {
  await start(page)
  await expect(page.locator('svg.svg-scene-art')).toBeVisible()
  await page.getByRole('button',{name:'Открыть ларёк',exact:true}).click()
  const snapshot = {...await stored(page), settings:{scene:'html'}}
  await seed(page,snapshot)
  for (const url of ['/', '/?scene=html', '/#/?scene=html']) {
    await page.goto(url)
    await expect(page.getByTestId('scene-selected-building')).toBeVisible()
    await expect(page.getByTestId('scene-sale')).toHaveCount(0)
    await openHud(page,'Настройки')
    await expect(page.getByText('Вариант сцены',{exact:true})).toHaveCount(0)
    await closeHud(page)
    expect(await stored(page)).toEqual(snapshot)
  }
})

test('SVG layers follow kiosk, store and actual network locations at two sizes', async ({page},testInfo) => {
  await start(page)
  await expect(page.getByTestId('scene-empty')).toBeVisible()
  await expect(page.locator('[data-scene-layer="background"]')).toHaveCount(1)
  await expect(page.locator('[data-scene-layer="locations"]')).toHaveCount(1)
  await expect(page.locator('[data-scene-layer="transaction"]')).toHaveCount(1)
  await page.getByRole('button',{name:'Открыть ларёк',exact:true}).click()
  for (const level of ['kiosk','store'] as const) {
    if (level === 'store') {
      await openHud(page,'Торговля')
      await page.getByRole('button',{name:'Пополнить кассу',exact:true}).click()
      await openHud(page,'Настройки')
      await page.getByRole('button',{name:/Улучшить до магазина/}).click()
      await closeHud(page)
    }
    await expect(page.getByTestId('scene-selected-building').locator(`[data-building="${level}"]`)).toHaveCount(1)
    await expect(page.getByTestId('scene-network')).toHaveCount(0)
    for (const viewport of [{width:1440,height:900},{width:390,height:844}]) {
      await page.setViewportSize(viewport)
      await page.screenshot({path:testInfo.outputPath(`${level}-${viewport.width}.png`)})
    }
  }
  await openHud(page,'Настройки')
  await page.getByRole('button',{name:/Открыть ещё точку/}).click()
  await closeHud(page)
  await expect(page.getByTestId('scene-network')).toHaveText('Сеть · 2 точки')
  await expect(page.locator('[data-scene-layer="locations"] > [data-location-id]')).toHaveCount(2)
  await openHud(page,'Настройки')
  await page.getByRole('button',{name:/Открыть ещё точку/}).click()
  await closeHud(page)
  await expect(page.getByTestId('scene-network')).toHaveText('Сеть · 3 точки')
  await expect(page.locator('[data-scene-layer="locations"] > [data-location-id]')).toHaveCount(3)
  for (const neighbor of await page.locator('[data-scene-layer="locations"] > [data-location-id]:not([data-testid])').all()) {
    await expect(neighbor).not.toHaveAttribute('transform', /scale/)
    await expect(neighbor).toHaveCSS('opacity','1')
  }
  await selectQuasar(page,page.getByLabel('Выбранная точка'),{label:'Точка 1 · Магазин'})
  await expect(page.getByTestId('scene-selected-building').locator('[data-building="store"]')).toHaveCount(1)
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

test('batch simulation coalesces its sales without a queue or replay on reload', async ({page}) => {
  await start(page)
  await stockForSale(page)
  await observeSales(page)
  await openHud(page,'Автозаказ')
  await page.getByLabel('Игровых дней').fill('3')
  await page.getByLabel('Покупателей в день').fill('2')
  await page.getByRole('button',{name:'Создать поток покупок',exact:true}).click()
  await expect(page.getByRole('status')).toContainText('Игровые дни смоделированы')
  const snapshot = await stored(page)
  expect(snapshot.entries.filter((entry:{kind:string})=>entry.kind==='Продажа').length).toBeGreaterThan(1)
  await expect.poll(()=>observedSales(page)).toHaveLength(1)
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
  await expect(page.getByRole('status')).toContainText('сохран')
  await expect(page.getByTestId('scene-sale')).toHaveCount(0)
  expect(await observedSales(page)).toHaveLength(0)
  expect(await stored(page)).toEqual(before)
})

for (const viewport of [{width:1440,height:900},{width:320,height:568}]) {
  test(`keyboard settings retain focus and saved progress at ${viewport.width}×${viewport.height}`, async ({page}) => {
    await page.setViewportSize(viewport)
    await start(page)
    await page.getByRole('button',{name:'Открыть ларёк',exact:true}).click()
    const before = await stored(page)
    const settings = page.getByRole('dialog',{name:'Настройки точки',exact:true})
    await openHud(page,'Настройки',true)
    await expect(settings).toBeVisible()
    await page.keyboard.press('Tab')
    await expect.poll(() => settings.evaluate(el=>el.contains(document.activeElement))).toBe(true)
    await closeHud(page)
    await expect(page.getByRole('button',{name:'Настройки',exact:true})).toBeFocused()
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
    const neighbors=[...scene.querySelectorAll('[data-scene-layer="locations"] > [data-location-id]:not([data-testid])')].map(e=>e.getBoundingClientRect())
    const inside=(r:DOMRect)=>r.left>=area.left-.5&&r.right<=area.right+.5&&r.top>=area.top-.5&&r.bottom<=area.bottom+.5
    const visibleNeighbors=neighbors.every(n=>Math.min(n.right,art.right)-Math.max(n.left,art.left)>selected.width*.2)
    return {sceneHeight:area.height,selectedWidth:selected.width,selectedHeight:selected.height,fill:Math.abs(art.left-area.left)<1&&Math.abs(art.right-area.right)<1&&Math.abs(art.top-area.top)<1&&Math.abs(art.bottom-area.bottom)<1,buildingInside:inside(selected),cashInside:inside(cash),cashHeight:cash.height,visibleNeighbors,overflow:document.documentElement.scrollWidth>innerWidth||document.documentElement.scrollHeight>innerHeight}
  })
}

test('SVG framing fills the block, keeps network facades useful and resizes continuously', async ({page}) => {
  await start(page,true)
  await seedScene(page,'store',3)
  for (const viewport of [{width:320,height:568},{width:390,height:844},{width:844,height:390},{width:1440,height:900}]) {
    await page.setViewportSize(viewport)
    await expect.poll(()=>sceneGeometry(page),{message:JSON.stringify(viewport)}).toMatchObject({fill:true,buildingInside:true,cashInside:true,visibleNeighbors:true,overflow:false})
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

for (const viewport of [{width:844,height:390},{width:667,height:375},{width:568,height:320},{width:598,height:400},{width:599,height:400},{width:600,height:400},{width:599,height:399},{width:599,height:401},{width:479,height:400},{width:399,height:400},{width:320,height:400},{width:599,height:500},{width:599,height:501}]) {
  test(`empty SVG plot and opening feedback remain usable at ${viewport.width}×${viewport.height}`, async ({page},testInfo) => {
    await page.setViewportSize(viewport)
    await instrumentStorage(page)
    await start(page,true)
    const opener=page.getByRole('button',{name:'Открыть ларёк',exact:true})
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
    const feedback=page.locator('#open-feedback')
    await expect(feedback).toContainText('Не выполнено')
    await expect(page.getByTestId('scene-empty')).toBeVisible()
    expect(await stored(page)).toEqual(before)
    // Opening feedback may scroll only inside its bounded scene anchor.
    await feedback.scrollIntoViewIfNeeded()
    const bounds=await feedback.boundingBox(), scene=await page.getByTestId('store-scene').boundingBox()
    expect(bounds!.y).toBeGreaterThanOrEqual(scene!.y)
    expect(bounds!.y+bounds!.height).toBeLessThanOrEqual(scene!.y+scene!.height+.5)
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight&&scrollY===0)).toBe(true)
    await page.screenshot({path:testInfo.outputPath('opening-error-landscape.png')})
    await opener.scrollIntoViewIfNeeded()
    await opener.focus()
    await expect(opener).toBeFocused()
    await expect(opener).toBeEnabled()
    await page.evaluate(()=>{(window as Window & {__storageFault?:boolean}).__storageFault=false})
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('scene-selected-building')).toBeVisible()
  })
}

test('short landscape SVG keeps kiosk, store and full-store network readable', async ({page},testInfo) => {
  await start(page,true)
  for(const [stage,level,count] of [['kiosk','kiosk',1],['store','store',1],['store-network','store',3]] as const) {
    await seedScene(page,level,count)
    await expect(page.getByTestId('scene-selected-building').locator('[data-building]')).toHaveAttribute('data-building',level)
    for (const viewport of [{width:568,height:320},{width:667,height:375},{width:844,height:390},{width:599,height:400},{width:844,height:499}]) {
      await page.setViewportSize(viewport)
      await expect.poll(async()=>{const g=await sceneGeometry(page);return g.sceneHeight>60&&g.selectedWidth>70&&g.selectedHeight>45&&g.fill&&g.buildingInside&&g.cashInside&&g.cashHeight>=44&&g.visibleNeighbors&&!g.overflow}).toBe(true)
      await page.getByTestId('cash-scene-launcher').click()
      await expect(page.getByRole('dialog',{name:'Касса · Точка 1',exact:true})).toBeVisible()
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
    const opener=page.getByRole('button',{name:'Открыть ларёк',exact:true})
    await opener.focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('#open-feedback')).toContainText('Недостаточно денег')
    await page.locator('#open-feedback').scrollIntoViewIfNeeded()
    await expect.poll(()=>page.getByTestId('scene-opening-anchor').evaluate(el=>{
      const anchor=el.getBoundingClientRect(), error=el.querySelector('#open-feedback')!.getBoundingClientRect()
      return error.top>=anchor.top&&error.bottom<=anchor.bottom+.5
    })).toBe(true)
    await opener.scrollIntoViewIfNeeded()
    await expect.poll(()=>opener.evaluate(el=>{
      const button=el.getBoundingClientRect(), anchor=el.closest('[data-testid="scene-opening-anchor"]')!.getBoundingClientRect()
      return button.top>=anchor.top&&button.bottom<=anchor.bottom+.5&&button.height>=44
    })).toBe(true)
    await expect(opener).toBeFocused()
    await expect(opener).toBeEnabled()
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight&&scrollY===0)).toBe(true)
    expect((await stored(page)).owner).toBe(50)
    await page.screenshot({path:testInfo.outputPath('money-rejection-full-cta.png')})
  })
}

// Reload first mounts with a default camera frame. Wait for ResizeObserver,
// Vue's camera update and the resulting header layout before taking either side
// of the exact day/night comparison. Three unchanged frames also detect a late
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

test('day and night change lighting without moving scene objects or cash controls',async({page})=>{
  await start(page,true)
  await seedScene(page,'store',3)
  for(const viewport of [{width:1440,height:900},{width:390,height:844},{width:568,height:320}]) {
    await page.setViewportSize(viewport)
    const state=await stored(page)
    state.hour=12
    await seed(page,state)
    await expect(page.getByTestId('store-scene')).toHaveAttribute('data-time-of-day','day')
    await expect(page.getByTestId('scene-sun')).toHaveCount(1)
    const before=await settledSceneGeometry(page)
    state.hour=22
    await seed(page,state)
    await expect(page.getByTestId('store-scene')).toHaveAttribute('data-time-of-day','night')
    await expect(page.getByTestId('scene-moon')).toHaveCount(1)
    expect(await settledSceneGeometry(page)).toEqual(before)
    await expect(page.getByTestId('scene-visitor')).toHaveCount(0)
  }
})
