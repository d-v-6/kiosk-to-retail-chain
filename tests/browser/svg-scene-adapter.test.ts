import { expect, test, type Page } from '@playwright/test'
import { config, instrumentStorage, stored, tabTo } from './audit-helpers'
import { closeHud, openHud, selectQuasar } from './hud-helpers'

async function start(page: Page, adapter: 'html' | 'svg') {
  await page.addInitScript(c => { (window as Window & {__retailTestConfig?:unknown}).__retailTestConfig = c }, config)
  await page.goto(`/#/?scene=${adapter}`)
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

for (const adapter of ['html','svg'] as const) {
  test(`${adapter}: complete trade, rejection, reload and HUD operations stay intact`, async ({page}) => {
    await start(page,adapter)
    await stockForSale(page)
    if (adapter === 'svg') await observeSales(page)
    const before = await stored(page)
    await page.getByRole('button',{name:'Продать',exact:true}).click()
    await expect(page.getByTestId('scene-status')).toContainText('Продано 10')
    const sold = await stored(page)
    expect(sold.location.cash).toBe(before.location.cash + 200)
    expect(sold.location.lots.reduce((sum:number,lot:{quantity:number})=>sum+lot.quantity,0)).toBe(10)
    expect(sold.entries.filter((entry:{kind:string})=>entry.kind==='Продажа')).toHaveLength(1)
    if (adapter === 'svg') {
      await expect(page.getByTestId('scene-sale')).toHaveCount(1)
      await expect.poll(()=>observedSales(page)).toHaveLength(1)
      await expect(page.getByTestId('scene-sale')).toHaveCount(0)
    }
    await page.getByLabel('Количество чая').last().fill('99')
    await page.getByRole('button',{name:'Продать',exact:true}).click()
    await expect(page.getByRole('status')).toContainText('Недостаточно товара')
    expect(await stored(page)).toEqual(sold)
    await expect(page.getByTestId('scene-sale')).toHaveCount(0)
    if (adapter === 'svg') expect(await observedSales(page)).toHaveLength(1)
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

  test(`${adapter}: fits narrow and short screens without scene input interception`, async ({page}) => {
    await start(page,adapter)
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
    if (adapter === 'svg') {
      await expect(page.locator('.svg-scene-art')).toHaveAttribute('aria-hidden','true')
      await expect(page.locator('.svg-scene-art')).toHaveCSS('pointer-events','none')
      await expect(page.getByTestId('store-scene').locator('[aria-live]')).toHaveCount(0)
      await expect(page.getByTestId('store-scene').locator('button,input,[tabindex]')).toHaveCount(0)
    }
  })
}

test('original scene is the default; runtime switching preserves the exact saved game', async ({page}) => {
  await page.addInitScript(c => { (window as Window & {__retailTestConfig?:unknown}).__retailTestConfig = c }, config)
  await page.goto('/')
  await expect(page.locator('.store-scene')).toBeVisible()
  await page.getByRole('button',{name:'Открыть ларёк',exact:true}).click()
  const before = await stored(page)
  await openHud(page,'Настройки')
  await selectQuasar(page,page.getByLabel('Вариант сцены'),{label:'Рисованная SVG-сцена'})
  await expect(page.getByTestId('store-scene')).toHaveAttribute('data-scene-adapter','svg')
  expect(await stored(page)).toEqual(before)
  await expect(page.getByRole('dialog',{name:'Настройки точки'})).toBeVisible()
  await closeHud(page)
  await page.reload()
  await expect(page.getByTestId('store-scene')).toHaveAttribute('data-scene-adapter','svg')
  await expect(page.getByTestId('scene-sale')).toHaveCount(0)
  await openHud(page,'Настройки')
  await selectQuasar(page,page.getByLabel('Вариант сцены'),{label:'Прежняя сцена'})
  await expect(page.locator('.store-scene')).toBeVisible()
  expect(await stored(page)).toEqual(before)
})

test('SVG layers follow kiosk, store and actual network locations at two sizes', async ({page},testInfo) => {
  await start(page,'svg')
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
  await start(page,'svg')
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

test('batch simulation coalesces its sales without a queue or replay on switching', async ({page}) => {
  await start(page,'svg')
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
  await openHud(page,'Настройки')
  await selectQuasar(page,page.getByLabel('Вариант сцены'),{label:'Прежняя сцена'})
  await expect(page.locator('.store-scene')).toBeVisible()
  await expect(page.locator('.q-menu')).toHaveCount(0)
  await selectQuasar(page,page.getByLabel('Вариант сцены'),{label:'Рисованная SVG-сцена'})
  await expect(page.getByTestId('store-scene')).toHaveAttribute('data-scene-adapter','svg')
  await expect(page.getByTestId('scene-sale')).toHaveCount(0)
  expect(await stored(page)).toEqual(snapshot)
})

test('a rejected persistence write cannot show a completed sale', async ({page}) => {
  await instrumentStorage(page)
  await start(page,'svg')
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
  test(`keyboard scene switching retains settings and focus at ${viewport.width}×${viewport.height}`, async ({page}) => {
    await page.setViewportSize(viewport)
    await start(page,'html')
    await page.getByRole('button',{name:'Открыть ларёк',exact:true}).click()
    const before = await stored(page)
    const settings = page.getByRole('dialog',{name:'Настройки точки',exact:true})
    for (const adapter of ['svg','html'] as const) {
      await openHud(page,'Настройки',true)
      const selector = page.getByLabel('Вариант сцены')
      await tabTo(page,selector)
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press(adapter === 'svg' ? 'End' : 'Home')
      await page.keyboard.press('Enter')
      await expect(page).toHaveURL(new RegExp(`scene=${adapter}`))
      await expect(page.locator(adapter === 'svg' ? '.svg-store-scene' : '.store-scene')).toBeVisible()
      // A route-dismiss transition used to close the parent dialog after 300ms.
      // Waiting for focus to return from the select exercises the completed close.
      await expect(selector).toBeFocused()
      await expect(page.locator('.q-menu')).toHaveCount(0)
      await expect(settings).toBeVisible()
      await page.keyboard.press('Tab')
      await expect.poll(() => settings.evaluate(el=>el.contains(document.activeElement))).toBe(true)
      await closeHud(page)
      await expect(page.getByRole('button',{name:'Настройки',exact:true})).toBeFocused()
      expect(await stored(page)).toEqual(before)
    }
  })
}

test('SVG framing fills the block, keeps network facades useful and resizes continuously', async ({page}) => {
  await start(page,'svg')
  await page.getByRole('button',{name:'Открыть ларёк',exact:true}).click()
  await openHud(page,'Торговля')
  await page.getByRole('button',{name:'Пополнить кассу',exact:true}).click()
  await openHud(page,'Настройки')
  await page.getByRole('button',{name:/Улучшить до магазина/}).click()
  for (let i=0;i<2;i++) await page.getByRole('button',{name:/Открыть ещё точку/}).click()
  await closeHud(page)
  await selectQuasar(page,page.getByLabel('Выбранная точка'),{label:'Точка 1 · Магазин'})
  for (const viewport of [{width:320,height:568},{width:390,height:844},{width:844,height:390},{width:1440,height:900}]) {
    await page.setViewportSize(viewport)
    await expect.poll(() => page.locator('.svg-scene-art').evaluate(el => {
      const art=el.getBoundingClientRect(), scene=el.parentElement!.getBoundingClientRect()
      const selected=el.querySelector('[data-testid="scene-selected-building"]')!.getBoundingClientRect()
      const copy=el.parentElement!.querySelector('.svg-scene-copy')!.getBoundingClientRect()
      const view=(el as SVGSVGElement).viewBox.baseVal
      const clipLeft=art.left+(Number(el.querySelector('#svg-scene-foreground rect')!.getAttribute('x'))-view.x)*art.width/view.width
      const ground=el.querySelector('[data-scene-layer="background"] > rect:last-of-type')!.getBoundingClientRect()
      const neighbors=[...el.querySelectorAll('[data-scene-layer="locations"] > [data-location-id]:not([data-testid])')].map(e=>e.getBoundingClientRect())
      return Math.abs(art.left-scene.left)<1 && Math.abs(art.right-scene.right)<1 && getComputedStyle(el).padding==='0px'
        && ground.left<=scene.left && ground.right>=scene.right
        && (selected.top>=copy.bottom+4 || selected.left>=copy.right+4)
        && selected.top>=art.top && selected.bottom<art.bottom-4
        && neighbors.every(n=>Math.min(n.right,art.right)-Math.max(n.left,selected.top>=copy.bottom+4?art.left:clipLeft)>selected.width*.2)
    })).toBe(true)
  }
  for (const pair of [ [{width:631,height:900},{width:632,height:900}], [{width:390,height:614},{width:390,height:615}], [{width:390,height:650},{width:390,height:651}], [{width:900,height:500},{width:900,height:501}] ]) {
    const widths=[]
    for (const viewport of pair) {
      await page.setViewportSize(viewport)
      await expect.poll(()=>page.evaluate(()=>innerWidth)).toBe(viewport.width)
      // ResizeObserver publishes the camera after layout; wait for its next frame.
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
    await start(page,'svg')
    // Let both ResizeObservers publish their complete geometry before acceptance.
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))))
    const opener=page.getByRole('button',{name:'Открыть ларёк',exact:true})
    await expect.poll(()=>page.getByTestId('scene-empty').evaluate(el=>{
      const plot=el.getBoundingClientRect(), scene=el.closest('[data-testid="store-scene"]')!.getBoundingClientRect()
      const copy=el.closest('[data-testid="store-scene"]')!.querySelector('.svg-scene-copy')!.getBoundingClientRect()
      const button=document.querySelector('#open-location')!.getBoundingClientRect()
      return plot.width>100 && plot.height>55 && (plot.left>copy.right || plot.top>copy.bottom) && plot.right<scene.right
        && button.top>=scene.top && button.bottom<=scene.bottom && button.height>=44
    })).toBe(true)
    await page.screenshot({path:testInfo.outputPath('empty-landscape.png')})
    await page.evaluate(()=>{(window as Window & {__storageFault?:boolean}).__storageFault=true})
    await opener.focus()
    await page.keyboard.press('Enter')
    const feedback=page.locator('#open-feedback')
    await expect(feedback).toContainText('Не выполнено')
    await expect(page.getByTestId('scene-empty')).toBeVisible()
    await feedback.scrollIntoViewIfNeeded()
    const bounds=await feedback.boundingBox(), scene=await page.getByTestId('store-scene').boundingBox()
    expect(bounds!.y).toBeGreaterThanOrEqual(scene!.y)
    // Scrolling rounds to CSS pixels while banner bounds retain subpixels.
    expect(bounds!.y+bounds!.height).toBeLessThanOrEqual(scene!.y+scene!.height+.5)
    const extents=await page.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.scrollHeight,innerWidth,innerHeight])
    expect(extents[0]).toBeLessThanOrEqual(extents[2]!)
    expect(extents[1]).toBeLessThanOrEqual(extents[3]!)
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
  await start(page,'svg')
  await page.getByRole('button',{name:'Открыть ларёк',exact:true}).click()
  async function check(stage: string) {
    await expect(page.getByTestId('scene-selected-building').locator('[data-building]')).toHaveAttribute('data-building',stage==='kiosk'?'kiosk':'store')
    for (const viewport of [{width:568,height:320},{width:667,height:375},{width:844,height:390},{width:599,height:400},{width:844,height:499}]) {
      await page.setViewportSize(viewport)
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))))
      await expect.poll(()=>page.locator('.svg-scene-art').evaluate(el=>{
        const art=el.getBoundingClientRect(), selected=el.querySelector('[data-testid="scene-selected-building"]')!.getBoundingClientRect()
        const copy=el.parentElement!.querySelector('.svg-scene-copy')!.getBoundingClientRect()
        const view=(el as SVGSVGElement).viewBox.baseVal
        const clipLeft=art.left+(Number(el.querySelector('#svg-scene-foreground rect')!.getAttribute('x'))-view.x)*art.width/view.width
        const status=el.parentElement!.querySelector('[data-testid="scene-status"]')!.getBoundingClientRect()
        const network=el.parentElement!.querySelector('[data-testid="scene-network"]')?.getBoundingClientRect()
        const mask=[...el.querySelectorAll('#svg-scene-foreground>*')] as SVGGeometryElement[]
        const inside=(x:number,y:number)=>mask.some(shape=>shape.isPointInFill(new DOMPoint(x,y)))
        const continuousFacade=Array.from({length:21},(_,i)=>view.x+view.width*i/20).every(x=>inside(x,view.y+view.height*.25)===inside(x,view.y+view.height*.75))
        return continuousFacade && art.height>60 && selected.width>70 && selected.height>45 && selected.left>=clipLeft && selected.right<art.right
          && (selected.top>=copy.bottom+4 || selected.left>=copy.right+4) && status.top>=copy.top && status.bottom<=copy.bottom
          && (!network || (network.top>=copy.top && network.bottom<=copy.bottom))
          && document.documentElement.scrollWidth<=innerWidth && document.documentElement.scrollHeight<=innerHeight
      })).toBe(true)
      await page.screenshot({path:testInfo.outputPath(`${stage}-${viewport.width}x${viewport.height}.png`)})
    }
  }
  async function upgrade() {
    await openHud(page,'Торговля')
    await page.getByLabel('Сумма перевода').fill('200')
    await page.getByRole('button',{name:'Пополнить кассу',exact:true}).click()
    await openHud(page,'Настройки')
    await page.getByRole('button',{name:/Улучшить до магазина/}).click()
    await closeHud(page)
  }
  await check('kiosk')
  await upgrade()
  await check('store')
  for (let i=0;i<2;i++) {
    await openHud(page,'Настройки')
    await page.getByRole('button',{name:/Открыть ещё точку/}).click()
    await closeHud(page)
    await upgrade()
  }
  await selectQuasar(page,page.getByLabel('Выбранная точка'),{label:'Точка 1 · Магазин'})
  await expect(page.getByTestId('scene-network')).toHaveText('Сеть · 3 точки')
  await check('store-network')
})


for (const reducedMotion of ['no-preference','reduce'] as const) {
  test(`opening money rejection keeps the full CTA and error visible after scrolling (${reducedMotion})`, async ({page},testInfo) => {
    await page.setViewportSize({width:568,height:320})
    await page.emulateMedia({reducedMotion})
    await page.addInitScript(c=>{(window as Window & {__retailTestConfig?:unknown}).__retailTestConfig=c},{...config,ownerStart:50})
    await page.goto('/#/?scene=svg')
    await expect(page.getByTestId('owner')).toHaveText('50')
    const opener=page.getByRole('button',{name:'Открыть ларёк',exact:true})
    await opener.focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('#open-feedback')).toContainText('Недостаточно денег')
    await page.locator('#open-feedback').scrollIntoViewIfNeeded()
    await expect.poll(()=>page.locator('.svg-scene-copy').evaluate(el=>{
      const copy=el.getBoundingClientRect(), button=el.querySelector('#open-location')!.getBoundingClientRect(), error=el.querySelector('#open-feedback')!.getBoundingClientRect()
      return button.top>=copy.top && button.bottom<=copy.bottom && error.top>=copy.top && error.bottom<=copy.bottom+.5 && button.height>=44
    })).toBe(true)
    await expect(opener).toBeFocused()
    await expect(opener).toBeEnabled()
    await page.screenshot({path:testInfo.outputPath('money-rejection-full-cta.png')})
  })
}
