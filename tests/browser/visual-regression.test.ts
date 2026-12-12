import { expect, test, type Page } from '@playwright/test'
import { applyAction } from '../../src/game-core/actions'
import { type GameConfig } from '../../src/game-core/game-config'
import { contractDemoConfig as demoConfig } from '../fixtures/retail-contract-config'
import { newGame } from '../../src/game-core/game-state'
import { setup, seed, stored } from './audit-helpers'
import { openInitialLocation, openHud, closeHud } from './hud-helpers'

async function settledScene(page:Page) {
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // Notify is intentionally transient. Its progress bar, timeout and placement
  // must not become part of the stable HUD baseline or its visual review.
  await expect(page.locator('#q-notify .q-notification')).toHaveCount(0)
  // The scene now owns interactive HUD controls, including its top-left select.
  // Close a real select portal through Escape instead of clicking a coordinate
  // that can open it, then remove only focus/hover from the stable screenshot.
  const listboxes=page.getByRole('listbox')
  if(await listboxes.count())await page.keyboard.press('Escape')
  await expect(listboxes).toHaveCount(0)
  await expect(page.locator('.q-menu:visible')).toHaveCount(0)
  await page.evaluate(() => { if(document.activeElement instanceof HTMLElement)document.activeElement.blur() })
  await page.mouse.move(0,0)
  await expect(page.getByRole('tooltip')).toHaveCount(0)
  await page.evaluate(() => scrollTo(0,0))
}

// Existing expected PNG comparisons remain strict and are reviewed separately.
for (const width of [1440,390]) {
  test(`визуальная регрессия торгового состояния ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height:900 })
    await setup(page)
    await openInitialLocation(page)
    await openHud(page,'Торговля')
    await page.getByRole('button',{name:'Пополнить кассу'}).click()
    await openHud(page,'Торговля')
    await page.getByRole('button',{name:'Подтвердить заказ'}).click()
    await openHud(page,'Торговля')
    await page.getByRole('button',{name:'Перейти к следующему дню'}).click()
    await openHud(page,'Торговля')
    await page.getByRole('button',{name:'Начать торговый день'}).click()
    await openHud(page,'Торговля')
    await page.getByRole('button',{name:'Продать',exact:true}).click()
    await expect(page.getByTestId('cash')).toHaveText('500')
    await closeHud(page)
    await settledScene(page)
    await expect(page).toHaveScreenshot(`trade-${width}.png`,{fullPage:true,animations:'disabled',caret:'hide',maxDiffPixels:0})
  })
}

const config:GameConfig={
  ...demoConfig, expenses:{kiosk:[],store:[]},
  retail:{...demoConfig.retail!,customersPerDay:{kiosk:0,store:0},time:{...demoConfig.retail!.time,dayRealSecondsPerHour:3600000,nightRealSecondsPerHour:3600000}},
}
for (const viewport of [{width:1440,height:900},{width:390,height:844},{width:320,height:400},{width:568,height:320}]) {
  test(`retail HUD: адаптивные действия и одна касса ${viewport.width}×${viewport.height}`, async ({page},testInfo) => {
    await page.setViewportSize(viewport)
    await page.addInitScript(settings=>{(window as Window&{__retailTestConfig?:unknown}).__retailTestConfig=settings},config)
    await page.goto('/')
    await expect(page.getByTestId('owner')).toHaveText('1000')
    let state=applyAction(newGame(1000,{initialMinute:510,randomSeed:1}),{type:'open',name:'Центр'},config)
    state=applyAction(state,{type:'transfer',direction:'in',amount:100.5},config)
    state=applyAction(state,{type:'order-products',lines:[{productId:'water',quantity:3}],arrivalDay:1},config)
    await seed(page,state)
    await settledScene(page)
    const scene=page.getByTestId('store-scene')
    const actions=scene.getByRole('navigation',{name:'Действия магазина'})
    await expect(actions).toBeVisible()
    const buttons=actions.getByRole('button')
    await expect(buttons).toHaveCount(3)
    for (const [index,name] of ['Касса','Товары','Статистика'].entries()) await expect(buttons.nth(index)).toHaveAccessibleName(name)
    const cash=page.getByRole('button',{name:'Касса',exact:true})
    await expect(cash).toHaveCount(1)
    await expect(page.getByTestId('cash-scene-launcher')).toHaveCount(1)
    await expect(cash.getByTestId('cash-scene-available')).toHaveText('85.5 KRD')
    await expect(cash).not.toContainText(/резерв/i)
    const boxes=await buttons.evaluateAll(elements=>elements.map(element=>{
      const box=element.getBoundingClientRect()
      return {x:box.x,y:box.y,right:box.right,bottom:box.bottom,width:box.width,height:box.height}
    }))
    const sceneBox=(await scene.boundingBox())!
    const row=await actions.evaluate(element=>getComputedStyle(element).flexDirection==='row')
    for (const [index,box] of boxes.entries()) {
      expect(box.width).toBeGreaterThanOrEqual(44)
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(box.x).toBeGreaterThanOrEqual(sceneBox.x)
      expect(box.right).toBeLessThanOrEqual(sceneBox.x+sceneBox.width+1)
      expect(box.y).toBeGreaterThanOrEqual(sceneBox.y-1)
      expect(box.bottom).toBeLessThanOrEqual(sceneBox.y+sceneBox.height+1)
      if(row){
        expect(Math.abs(box.y-boxes[0]!.y)).toBeLessThanOrEqual(1)
        if(index)expect(box.x).toBeGreaterThanOrEqual(boxes[index-1]!.right)
      }else{
        expect(box.x).toBeGreaterThanOrEqual(sceneBox.x+sceneBox.width/2)
        expect(Math.abs(box.x-boxes[0]!.x)).toBeLessThanOrEqual(1)
        expect(Math.abs(box.width-boxes[0]!.width)).toBeLessThanOrEqual(1)
        if(index)expect(box.y).toBeGreaterThanOrEqual(boxes[index-1]!.bottom)
      }
    }
    expect(await page.evaluate(()=>[document.documentElement.scrollWidth>innerWidth,document.documentElement.scrollHeight>innerHeight,document.body.scrollWidth>innerWidth,document.body.scrollHeight>innerHeight,scrollX,scrollY])).toEqual([false,false,false,false,0,0])
    expect(await stored(page)).toEqual(state)
    // Keep the reviewed geometry as an attachment alongside the strict image.
    const path=testInfo.outputPath(`retail-hud-${viewport.width}x${viewport.height}.png`)
    await page.screenshot({path,fullPage:true,animations:'disabled',caret:'hide'})
    await testInfo.attach('retail-hud-review',{path,contentType:'image/png'})
    await testInfo.attach('retail-hud-geometry',{body:JSON.stringify({viewport,scene:sceneBox,buttons:boxes}),contentType:'application/json'})
    await expect(page).toHaveScreenshot(`retail-hud-${viewport.width}x${viewport.height}.png`,{fullPage:true,animations:'disabled',caret:'hide',maxDiffPixels:0})
  })
}
