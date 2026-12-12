import { expect, test, type Locator, type Page } from '@playwright/test'
import { applyAction } from '../../src/game-core/actions'
import { type GameConfig } from '../../src/game-core/game-config'
import { contractDemoConfig as demoConfig } from '../fixtures/retail-contract-config'
import { newGame } from '../../src/game-core/game-state'
import { seed, stored } from './audit-helpers'
import { waitForDialogGeometry } from './dialog-geometry'

const config:GameConfig = {
  ...demoConfig, expenses:{ kiosk:[], store:[] },
  retail:{ ...demoConfig.retail!, customersPerDay:{ kiosk:0, store:0 },
    time:{ ...demoConfig.retail!.time, dayRealSecondsPerHour:3600000, nightRealSecondsPerHour:3600000 } },
}

async function hoverVisiblePart(page:Page, region:Locator, parent:Locator) {
  await waitForDialogGeometry(region)
  const outer = await parent.boundingBox()
  const inner = await region.boundingBox()
  expect(outer).not.toBeNull()
  expect(inner).not.toBeNull()
  const top = Math.max(outer!.y, inner!.y)
  const bottom = Math.min(outer!.y + outer!.height, inner!.y + inner!.height)
  expect(bottom - top).toBeGreaterThan(10)
  await page.mouse.move(inner!.x + Math.min(40, inner!.width / 2), (top + bottom) / 2)
}

for (const viewport of [{ width:1280, height:500 }, { width:390, height:500 }]) {
  test(`table edges hand wheel scrolling to the dialog ${viewport.width}×${viewport.height}`, async ({page}) => {
    await page.setViewportSize(viewport)
    await page.addInitScript(settings => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig=settings }, config)
    await page.goto('/')
    await expect(page.getByTestId('owner')).toHaveText('1000')
    let state = applyAction(newGame(config.ownerStart), { type:'open', name:'Точка 1' }, config)
    for (let index=0; index<40; index++) {
      state = applyAction(state, { type:'create-replenishment-rule', locationId:state.selectedLocationId!, productId:'water', hour:10, minimum:10, quantity:index+1, active:true }, config)
    }
    await seed(page, state)
    const before = await stored(page)
    await page.getByRole('button', { name:'Товары', exact:true }).click()
    await page.getByRole('button', { name:'Настроить автозаказ', exact:true }).click()
    const dialog = page.getByRole('dialog', { name:'Автозаказ · Точка 1', exact:true })
    const parent = dialog.locator('.hud-dialog > .scroll')
    const region = dialog.locator('.dialog-data-table .q-table__middle').first()
    await expect.poll(() => region.evaluate(element => element.scrollHeight - element.clientHeight)).toBeGreaterThan(100)
    await expect.poll(() => parent.evaluate(element => element.scrollHeight - element.clientHeight)).toBeGreaterThan(40)
    expect(await region.evaluate(element => getComputedStyle(element).overscrollBehaviorY)).toBe('auto')
    expect(await parent.evaluate(element => getComputedStyle(element).overscrollBehaviorY)).toBe('contain')

    // Inside the table, a real wheel first scrolls the virtual rows themselves.
    await hoverVisiblePart(page, region, parent)
    await page.mouse.wheel(0, 100)
    await expect.poll(() => region.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
    expect(await parent.evaluate(element => element.scrollTop)).toBe(0)

    // At its bottom, the same wheel target must scroll the enclosing dialog.
    await region.evaluate(element => { element.scrollTop = element.scrollHeight })
    await hoverVisiblePart(page, region, parent)
    await page.mouse.wheel(0, 180)
    await expect.poll(() => parent.evaluate(element => element.scrollTop)).toBeGreaterThan(0)

    // At the table's top, upward scrolling returns to the start of the dialog.
    await parent.evaluate(element => { element.scrollTop = Math.min(60, element.scrollHeight - element.clientHeight) })
    await region.evaluate(element => { element.scrollTop = 0 })
    await hoverVisiblePart(page, region, parent)
    await page.mouse.wheel(0, -180)
    await expect.poll(() => parent.evaluate(element => element.scrollTop)).toBe(0)
    await page.mouse.wheel(0, -180)
    expect(await page.evaluate(() => ({ x:scrollX, y:scrollY, top:document.scrollingElement?.scrollTop }))).toEqual({ x:0, y:0, top:0 })

    // The bottom boundary also stays inside the top dialog, away from the page.
    await parent.evaluate(element => { element.scrollTop = element.scrollHeight })
    const bounds = await parent.boundingBox()
    await page.mouse.move(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height - 10)
    await page.mouse.wheel(0, 300)
    expect(await page.evaluate(() => ({ x:scrollX, y:scrollY, top:document.scrollingElement?.scrollTop }))).toEqual({ x:0, y:0, top:0 })
    expect(await stored(page)).toEqual(before)
    await dialog.getByRole('button', { name:'Закрыть', exact:true }).click()
    await expect(dialog).toHaveCount(0)
    await page.reload()
    expect(await stored(page)).toEqual(before)
  })
}
