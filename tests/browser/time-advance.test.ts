import { expect, test, type Page } from '@playwright/test'
import { applyAction } from '../../src/game-core/actions'
import { demoConfig, type GameConfig } from '../../src/game-core/game-config'
import { newGame } from '../../src/game-core/game-state'
import { instrumentStorage, seed, stored } from './audit-helpers'

const config:GameConfig = {
  ...demoConfig, expenses:{ kiosk:[], store:[] },
  retail:{ ...demoConfig.retail!,
    products:demoConfig.retail!.products.map(product => ({ ...product, demand:1, priceSensitivity:0 })),
    customersPerDay:{ kiosk:2, store:2 }, visitorVariation:0,
    time:{ ...demoConfig.retail!.time, dayRealSecondsPerHour:3600000, nightRealSecondsPerHour:3600000 },
  },
}
async function setupTime(page:Page) {
  await page.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig = value }, config)
  await page.goto('/')
  await expect(page.getByTestId('owner')).toHaveText('1000')
  let state = newGame(config.ownerStart, { initialMinute:510, randomSeed:1 })
  state = applyAction(state, { type:'open' }, config)
  state = applyAction(state, { type:'transfer', direction:'in', amount:400 }, config)
  state = applyAction(state, { type:'order-products', lines:[{ productId:'water', quantity:2 }, { productId:'juice', quantity:3 }], arrivalDay:1 }, config)
  await seed(page, state)
  await expect(page.getByTestId('game-clock')).toContainText('08:30')
  return state
}
async function openTime(page:Page) {
  const launcher = page.getByTestId('game-clock')
  await launcher.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name:'Перемотка времени', exact:true })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel('Количество дней')).toBeFocused()
  return dialog
}

for (const viewport of [{ width:1440, height:900 }, { width:390, height:500 }]) {
  test(`перемотка: отмена, Escape, единый учёт и 08:30 после reload ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const state = await setupTime(page)
    const before = await stored(page)
    let dialog = await openTime(page)
    await expect(dialog.getByLabel('Количество дней')).toHaveValue('1')
    await dialog.getByLabel('Количество дней').fill('2')
    await dialog.getByRole('button', { name:'Отмена', exact:true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId('game-clock')).toBeFocused()
    expect(await stored(page)).toEqual(before)
    dialog = await openTime(page)
    await expect(dialog.getByLabel('Количество дней')).toHaveValue('1')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId('game-clock')).toBeFocused()
    expect(await stored(page)).toEqual(before)

    dialog = await openTime(page)
    await dialog.getByLabel('Количество дней').fill('2')
    await expect(dialog.getByTestId('time-advance-target')).toContainText('день 2, 08:30')
    await dialog.getByRole('button', { name:'Подтвердить перемотку', exact:true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId('game-clock')).toContainText('День 2 · 08:30')
    await expect(page.getByTestId('game-clock')).toBeFocused()
    const after = await stored(page)
    expect(after).toEqual(applyAction(state, { type:'advance-days', days:2 }, config))
    expect(after.entries.some((entry:any) => entry.kind === 'Продажа')).toBe(true)
    expect(after.location.orders[0].status).toBe('delivered')
    await expect(page.getByTestId('scene-sale')).toHaveCount(0)
    await expect(page.getByText(/^Покупка:/)).toHaveCount(0)
    expect(await page.evaluate(() => ({ x:document.documentElement.scrollWidth > innerWidth, y:document.documentElement.scrollHeight > innerHeight }))).toEqual({ x:false, y:false })
    await page.reload()
    await expect(page.getByTestId('game-clock')).toContainText('День 2 · 08:30')
    expect(await stored(page)).toEqual(after)
    await expect(page.getByTestId('scene-sale')).toHaveCount(0)
  })
}

test('ошибка сохранения перемотки оставляет диалог и исходную экономику', async ({ page }) => {
  await instrumentStorage(page)
  await setupTime(page)
  const before = await stored(page)
  const dialog = await openTime(page)
  await dialog.getByLabel('Количество дней').fill('2')
  await page.evaluate(() => { (window as Window & { __storageFault?:boolean }).__storageFault = true })
  await dialog.getByRole('button', { name:'Подтвердить перемотку', exact:true }).click()
  await expect(dialog.getByRole('alert')).toContainText('Не удалось сохранить игру')
  await expect(dialog.getByLabel('Количество дней')).toHaveValue('2')
  await expect(page.getByTestId('game-clock')).toContainText('День 0 · 08:30')
  expect(await stored(page)).toEqual(before)
  await expect(page.getByText(/^Покупка:/)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('game-clock')).toBeFocused()
})

test('скрытое состояние живой сессии и задержанные тики; закрытая страница не проигрывает пропущенный период', async ({ page, context }) => {
  const liveConfig = { ...config, retail:{ ...config.retail!, customersPerDay:{ kiosk:0, store:0 }, time:{ ...config.retail!.time, dayRealSecondsPerHour:3600, nightRealSecondsPerHour:900 } } }
  const epoch = new Date('2026-12-10T09:00:00Z')
  await page.clock.install({ time:epoch })
  await page.clock.pauseAt(epoch)
  await page.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig = value }, liveConfig)
  await page.goto('/')
  await expect(page.getByTestId('game-clock')).toContainText('08:30')
  const foreground = await context.newPage()
  await foreground.goto('about:blank')
  await foreground.bringToFront()
  // Headless shell has no real background tabs; Playwright emulates focus.
  // Exercise the visibility contract explicitly, and fastForward coalesces
  // delayed timers. Actual browser throttling is a separate manual check.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable:true, get:() => 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  expect(await page.evaluate(() => document.visibilityState)).toBe('hidden')
  await page.clock.fastForward(15000)
  await expect(page.getByTestId('game-clock')).toContainText('08:31')
  await page.bringToFront()
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable:true, get:() => 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await foreground.close()
  const beforeClose = await stored(page)
  await page.goto('about:blank')
  await page.clock.fastForward(3600000)
  await page.goto('/')
  await expect(page.getByTestId('game-clock')).toContainText('08:31')
  expect(await stored(page)).toEqual(beforeClose)
  await page.clock.fastForward(15000)
  await expect(page.getByTestId('game-clock')).toContainText('08:32')
})
