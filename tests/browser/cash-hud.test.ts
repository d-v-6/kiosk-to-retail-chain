import { expect, test, type Locator, type Page } from '@playwright/test'
import { applyAction, type Action } from '../../src/game-core/actions'
import { demoConfig, type GameConfig } from '../../src/game-core/game-config'
import { newGame } from '../../src/game-core/game-state'
import { instrumentStorage, seed, stored } from './audit-helpers'

// Freeze economic progress through the public config, rather than disabling the
// clock: cash/focus assertions must not race a real minute or customer visit.
const config:GameConfig = {
  ...demoConfig,
  expenses:{ kiosk:[], store:[] },
  retail:{
    ...demoConfig.retail!,
    customersPerDay:{ kiosk:0, store:0 },
    time:{ ...demoConfig.retail!.time, dayRealSecondsPerHour:360000, nightRealSecondsPerHour:360000 },
  },
}
async function setupCash(page:Page, funded = true) {
  await page.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig = value }, config)
  await page.goto('/')
  await expect(page.getByTestId('owner')).toHaveText('1000')
  if (!funded) return
  let state = newGame(config.ownerStart)
  for (const action of [
    { type:'open' },
    { type:'transfer', direction:'in', amount:400 },
    { type:'order-products', lines:[{ productId:'water', quantity:2 }, { productId:'juice', quantity:3 }], arrivalDay:1 },
  ] satisfies Action[]) state = applyAction(state, action, config)
  await seed(page, state)
}
async function noPageOverflow(page:Page) {
  const size = await page.evaluate(() => ({
    width:innerWidth, height:innerHeight,
    htmlWidth:document.documentElement.scrollWidth, htmlHeight:document.documentElement.scrollHeight,
    bodyWidth:document.body.scrollWidth, bodyHeight:document.body.scrollHeight,
    x:scrollX, y:scrollY,
  }))
  expect(size.x).toBe(0)
  expect(size.y).toBe(0)
  expect(size.htmlWidth).toBeLessThanOrEqual(size.width)
  expect(size.bodyWidth).toBeLessThanOrEqual(size.width)
  expect(size.htmlHeight).toBeLessThanOrEqual(size.height)
  expect(size.bodyHeight).toBeLessThanOrEqual(size.height)
}
async function openCash(page:Page, launcher:Locator) {
  await expect(launcher).toBeVisible()
  await launcher.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name:'Касса · Точка 1', exact:true })
  await expect(dialog).toBeVisible()
  await expect.poll(() => dialog.evaluate(el => el.contains(document.activeElement))).toBe(true)
  return dialog
}
async function balances(dialog:Locator, total:number, available:number, reserved:number) {
  await expect(dialog.getByTestId('cash-dialog-total')).toHaveText(`${total} KRD`)
  await expect(dialog.getByTestId('cash-dialog-available')).toHaveText(`${available} KRD`)
  await expect(dialog.getByTestId('cash-dialog-reserved')).toHaveText(`${reserved} KRD`)
}

for (const viewport of [{ width:1440, height:900 }, { width:390, height:844 }, { width:320, height:400 }, { width:568, height:320 }]) {
  test(`касса: оба входа, вложенные формы, резерв и восстановление ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await setupCash(page)
    await noPageOverflow(page)
    const sceneLauncher = page.getByTestId('cash-scene-launcher')
    await expect(sceneLauncher).toHaveRole('button')
    // Amounts describe the single card, rather than becoming extra actions.
    await expect(sceneLauncher.getByRole('button')).toHaveCount(0)
    let cash = await openCash(page, sceneLauncher)
    await balances(cash, 400, 366, 34)
    const before = await stored(page)
    const withdraw = cash.getByRole('button', { name:'Забрать себе', exact:true })
    await withdraw.click()
    let form = page.getByRole('dialog', { name:'Забрать себе', exact:true })
    await expect(form.getByLabel('Сумма перевода')).toBeFocused()
    await form.getByLabel('Сумма перевода').fill('367')
    await form.getByRole('button', { name:'Забрать себе', exact:true }).click()
    await expect(form).toContainText('Доступно для перевода: 366 KRD')
    await expect(form.getByLabel('Сумма перевода')).toHaveValue('367')
    expect(await stored(page)).toEqual(before)
    await noPageOverflow(page)
    await page.keyboard.press('Escape')
    await expect(form).toHaveCount(0)
    await expect(cash).toBeVisible()
    await expect(withdraw).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(cash).toHaveCount(0)
    await expect(sceneLauncher).toBeFocused()

    const bottomLauncher = page.getByRole('navigation', { name:'Действия магазина' }).getByRole('button', { name:'Касса', exact:true })
    cash = await openCash(page, bottomLauncher)
    await balances(cash, 400, 366, 34)
    await cash.getByRole('button', { name:'Пополнить кассу', exact:true }).click()
    form = page.getByRole('dialog', { name:'Пополнить кассу', exact:true })
    await form.getByLabel('Сумма перевода').fill('25')
    await form.getByRole('button', { name:'Пополнить кассу', exact:true }).click()
    await expect.poll(async () => (await stored(page)).location.cash).toBe(425)
    await balances(cash, 425, 391, 34)
    await page.keyboard.press('Escape')
    await expect(cash.getByRole('button', { name:'Пополнить кассу', exact:true })).toBeFocused()
    await cash.getByRole('button', { name:'Забрать себе', exact:true }).click()
    form = page.getByRole('dialog', { name:'Забрать себе', exact:true })
    await form.getByLabel('Сумма перевода').fill('10')
    await form.getByRole('button', { name:'Забрать себе', exact:true }).click()
    await expect.poll(async () => (await stored(page)).location.cash).toBe(415)
    await balances(cash, 415, 381, 34)
    const committed = await stored(page)
    expect(committed.owner).toBe(485)
    expect(committed.location.reserved).toBe(34)
    expect(committed.location.orders).toEqual(before.location.orders)
    expect(committed.entries.slice(before.entries.length).map((entry:any) => entry.cashDelta)).toEqual([25, -10])
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(bottomLauncher).toBeFocused()
    await noPageOverflow(page)
    await page.reload()
    await openCash(page, page.getByTestId('cash-scene-launcher'))
    await balances(cash, 415, 381, 34)
    expect(await stored(page)).toEqual(committed)
    await noPageOverflow(page)
  })
}

test('кнопка открытия на сцене доступна на коротком экране; новая касса пуста', async ({ page }) => {
  await page.setViewportSize({ width:320, height:400 })
  await setupCash(page, false)
  const scene = page.getByTestId('store-scene')
  const open = page.getByRole('button', { name:'Открыть ларёк', exact:true })
  await expect(open).toBeVisible()
  await expect(scene).toContainText(/100\s*KRD/)
  const [sceneBox, buttonBox] = await Promise.all([scene.boundingBox(), open.boundingBox()])
  expect(sceneBox).not.toBeNull()
  expect(buttonBox).not.toBeNull()
  expect(buttonBox!.x).toBeGreaterThanOrEqual(sceneBox!.x)
  expect(buttonBox!.y).toBeGreaterThanOrEqual(sceneBox!.y)
  expect(buttonBox!.x + buttonBox!.width).toBeLessThanOrEqual(sceneBox!.x + sceneBox!.width)
  expect(buttonBox!.y + buttonBox!.height).toBeLessThanOrEqual(sceneBox!.y + sceneBox!.height)
  await noPageOverflow(page)
  await open.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('scene-level')).toHaveText('Ларёк')
  expect((await stored(page)).owner).toBe(900)
  const cash = await openCash(page, page.getByTestId('cash-scene-launcher'))
  await balances(cash, 0, 0, 0)
  await noPageOverflow(page)
})

test('ошибка записи перевода сохраняет вложенную форму и подтверждённые деньги', async ({ page }) => {
  await instrumentStorage(page)
  await setupCash(page)
  const cash = await openCash(page, page.getByTestId('cash-scene-launcher'))
  await cash.getByRole('button', { name:'Пополнить кассу', exact:true }).click()
  const form = page.getByRole('dialog', { name:'Пополнить кассу', exact:true })
  await form.getByLabel('Сумма перевода').fill('25')
  const before = await stored(page)
  await page.evaluate(() => { (window as Window & { __storageFault?:boolean }).__storageFault = true })
  await form.getByRole('button', { name:'Пополнить кассу', exact:true }).click()
  await expect(form.getByRole('alert')).toContainText('Не удалось сохранить игру')
  await expect(form.getByLabel('Сумма перевода')).toHaveValue('25')
  await balances(cash, 400, 366, 34)
  expect(await stored(page)).toEqual(before)
  await page.evaluate(() => { (window as Window & { __storageFault?:boolean }).__storageFault = false })
  await form.getByRole('button', { name:'Пополнить кассу', exact:true }).click()
  await expect.poll(async () => (await stored(page)).location.cash).toBe(425)
  await balances(cash, 425, 391, 34)
})
