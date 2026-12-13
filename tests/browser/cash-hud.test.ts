import { expect, test, type Locator, type Page } from '@playwright/test'
import { applyAction, type Action } from '../../src/game-core/actions'
import { type GameConfig } from '../../src/game-core/game-config'
import { contractDemoConfig as demoConfig } from '../fixtures/retail-contract-config'
import { newGame } from '../../src/game-core/game-state'
import { instrumentStorage, seed, stored } from './audit-helpers'
import { cashDialog, closeHud, openAnotherLocation, openInitialLocation, selectQuasar } from './hud-helpers'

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
  const dialog = cashDialog(page)
  await expect(dialog).toBeVisible()
  await expect(dialog).toHaveAccessibleName((await stored(page)).location.name)
  await expect.poll(() => dialog.evaluate(el => el.contains(document.activeElement))).toBe(true)
  return dialog
}
async function balances(dialog:Locator, total:number, available:number, reserved:number) {
  await expect(dialog.getByTestId('cash-dialog-total')).toHaveText(`${total} KRD`)
  await expect(dialog.getByTestId('cash-dialog-available')).toHaveText(`${available} KRD`)
  await expect(dialog.getByTestId('cash-dialog-reserved')).toHaveText(`${reserved} KRD`)
}
async function cashLayout(page:Page, cash:Locator, desktop:boolean) {
  const rows = await cash.locator('.q-list > .q-item').allTextContents()
  expect(rows).toHaveLength(3)
  expect(rows[0]).toMatch(/^Доступно/)
  expect(rows[1]).toMatch(/^Зарезервировано/)
  expect(rows[2]).toMatch(/^Итого/)
  await expect(cash.getByText(/Личный счёт|Зарезервированные деньги|Резерв недоступен/)).toHaveCount(0)
  const totalWeight = await cash.getByTestId('cash-dialog-total').evaluate(element => Number(getComputedStyle(element).fontWeight))
  expect(totalWeight).toBeGreaterThanOrEqual(600)
  const [deposit, withdraw, card] = await Promise.all([
    cash.getByRole('button', { name:'Пополнить кассу', exact:true }).boundingBox(),
    cash.getByRole('button', { name:'Забрать себе', exact:true }).boundingBox(),
    cash.locator('.q-card').first().boundingBox(),
  ])
  expect(deposit).not.toBeNull(); expect(withdraw).not.toBeNull(); expect(card).not.toBeNull()
  expect(Math.abs((deposit!.y + deposit!.height / 2) - (withdraw!.y + withdraw!.height / 2))).toBeLessThanOrEqual(2)
  expect(Math.abs(deposit!.width - withdraw!.width)).toBeLessThanOrEqual(2)
  expect(withdraw!.x).toBeGreaterThanOrEqual(deposit!.x + deposit!.width)
  for (const button of [deposit!, withdraw!]) {
    expect(button.height).toBeGreaterThanOrEqual(44)
    expect(button.x).toBeGreaterThanOrEqual(0)
    expect(button.x + button.width).toBeLessThanOrEqual(await page.evaluate(() => innerWidth))
    expect(button.y + button.height).toBeLessThanOrEqual(await page.evaluate(() => innerHeight))
  }
  if (desktop) {
    const viewport = await page.evaluate(() => ({ width:innerWidth, height:innerHeight }))
    expect(card!.width).toBeLessThan(viewport.width * 0.6)
    expect(card!.height).toBeLessThan(viewport.height * 0.6)
  }
}
async function transferLayout(form:Locator, direction:'in'|'out') {
  await expect(form.getByText(direction === 'in' ? 'Перевод с личного счёта в кассу выбранной точки.' : 'Перевод доступных денег из кассы на личный счёт.', { exact:true })).toBeVisible()
  await expect(form.getByText(/^Доступно(?: для перевода)?:/)).toHaveCount(0)
  await expect(form.getByLabel('Сумма перевода')).toHaveAttribute('type', 'text')
  await expect(form.getByLabel('Сумма перевода')).toHaveAttribute('inputmode', 'decimal')
}

for (const viewport of [{ width:1440, height:900 }, { width:390, height:844 }, { width:320, height:400 }, { width:568, height:320 }]) {
  test(`касса: единый вход pointer/keyboard, вложенные формы, резерв и восстановление ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await setupCash(page)
    await noPageOverflow(page)
    const sceneLauncher = page.getByTestId('cash-scene-launcher')
    await expect(sceneLauncher).toHaveRole('button')
    await expect(page.getByRole('button',{name:'Касса',exact:true})).toHaveCount(1)
    // Amounts describe the single card, rather than becoming extra actions.
    await expect(sceneLauncher.getByRole('button')).toHaveCount(0)
    await expect(sceneLauncher).toContainText('366 KRD')
    await expect(sceneLauncher).not.toContainText(/Резерв|Зарезервировано/)
    await expect(sceneLauncher.getByTestId('cash-scene-reserved')).toHaveCount(0)
    await sceneLauncher.click()
    let cash=cashDialog(page)
    await expect(cash).toBeVisible()
    await expect.poll(()=>cash.evaluate(el=>el.contains(document.activeElement))).toBe(true)
    await balances(cash, 400, 366, 34)
    await cashLayout(page, cash, viewport.width >= 1024)
    const before = await stored(page)
    const withdraw = cash.getByRole('button', { name:'Забрать себе', exact:true })
    await withdraw.click()
    let form = page.getByRole('dialog', { name:'Забрать себе', exact:true })
    await expect(form.getByLabel('Сумма перевода')).toBeFocused()
    await transferLayout(form, 'out')
    for (const key of ['Tab','Tab','Shift+Tab']) {
      await page.keyboard.press(key)
      // Chromium can move Tab to its own chrome (document.hasFocus=false).
      // No page control behind the modal may receive focus. Reverse the native
      // key from chrome and require focus to return inside the active dialog.
      await expect.poll(() => form.evaluate(element => !document.hasFocus() || element.contains(document.activeElement))).toBe(true)
      if (!await page.evaluate(() => document.hasFocus())) {
        await page.keyboard.press(key === 'Tab' ? 'Shift+Tab' : 'Tab')
        await expect.poll(() => form.evaluate(element => document.hasFocus() && element.contains(document.activeElement))).toBe(true)
      }
    }
    await form.getByLabel('Сумма перевода').fill('366.000001')
    await form.getByRole('button', { name:'Забрать себе', exact:true }).click()
    await expect(form).toContainText('Доступно для перевода: 366 KRD')
    await expect(form.getByLabel('Сумма перевода')).toHaveValue('366.000001')
    expect(await stored(page)).toEqual(before)
    await noPageOverflow(page)
    await page.keyboard.press('Escape')
    await expect(form).toHaveCount(0)
    await expect(cash).toBeVisible()
    await expect(withdraw).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(cash).toHaveCount(0)
    await expect(sceneLauncher).toBeFocused()

    const columnLauncher = page.getByRole('navigation', { name:'Действия магазина' }).getByRole('button', { name:'Касса', exact:true })
    await expect(columnLauncher).toHaveAttribute('data-testid','cash-scene-launcher')
    cash = await openCash(page, columnLauncher)
    await balances(cash, 400, 366, 34)
    await cash.getByRole('button', { name:'Пополнить кассу', exact:true }).click()
    form = page.getByRole('dialog', { name:'Пополнить кассу', exact:true })
    await transferLayout(form, 'in')
    await form.getByLabel('Сумма перевода').fill('6.500000')
    await form.getByRole('button', { name:'Пополнить кассу', exact:true }).click()
    await expect(form).toHaveCount(0)
    await expect(page.locator('#q-notify').getByText('Касса пополнена', { exact:true })).toBeVisible()
    await expect.poll(async () => (await stored(page)).location.cash).toBe(406.5)
    await balances(cash, 406.5, 372.5, 34)
    await expect(cash.getByRole('button', { name:'Пополнить кассу', exact:true })).toBeFocused()
    await cash.getByRole('button', { name:'Забрать себе', exact:true }).click()
    form = page.getByRole('dialog', { name:'Забрать себе', exact:true })
    await form.getByLabel('Сумма перевода').fill('0.5')
    await form.getByRole('button', { name:'Забрать себе', exact:true }).click()
    await expect(form).toHaveCount(0)
    await expect(page.locator('#q-notify').getByText('Деньги переведены владельцу', { exact:true })).toBeVisible()
    await expect(cash.getByRole('button', { name:'Забрать себе', exact:true })).toBeFocused()
    await expect.poll(async () => (await stored(page)).location.cash).toBe(406)
    await balances(cash, 406, 372, 34)
    const committed = await stored(page)
    expect(committed.owner).toBe(494)
    expect(committed.location.reserved).toBe(34)
    expect(committed.location.orders).toEqual(before.location.orders)
    expect(committed.entries.slice(before.entries.length).map((entry:any) => entry.cashDelta)).toEqual([6.5, -0.5])
    await expect(cash.getByText('Касса пополнена', { exact:true })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(columnLauncher).toBeFocused()
    await noPageOverflow(page)
    await page.reload()
    await openCash(page, page.getByTestId('cash-scene-launcher'))
    await balances(cash, 406, 372, 34)
    expect(await stored(page)).toEqual(committed)
    await noPageOverflow(page)
  })
}

test('кнопка открытия на сцене доступна на коротком экране; новая касса пуста', async ({ page }) => {
  await page.setViewportSize({ width:320, height:400 })
  await setupCash(page, false)
  const scene = page.getByTestId('store-scene')
  const open = page.getByRole('button', { name:/^Открыть ларёк \(\d+(?:[.,]\d+)? KRD\)$/ })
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
  const opening = page.getByRole('dialog', { name:'Открыть точку', exact:true })
  await expect(opening).toBeVisible()
  await opening.getByLabel('Имя точки', { exact:true }).fill('Точка 1')
  await opening.getByRole('button', { name:/Открыть.*100/ }).click()
  await expect(opening).toHaveCount(0)
  await expect(page.getByTestId('scene-selected-building').locator('[data-building="kiosk"]')).toHaveCount(1)
  expect((await stored(page)).owner).toBe(900)
  const cash = await openCash(page, page.getByTestId('cash-scene-launcher'))
  await balances(cash, 0, 0, 0)
  await noPageOverflow(page)
})

for (const direction of ['in','out'] as const) {
test(`ошибка записи перевода ${direction} сохраняет вложенную форму и подтверждённые деньги, retry закрывает её`, async ({ page }) => {
  await instrumentStorage(page)
  await setupCash(page)
  const cash = await openCash(page, page.getByTestId('cash-scene-launcher'))
  const title = direction === 'in' ? 'Пополнить кассу' : 'Забрать себе'
  const opener = cash.getByRole('button', { name:title, exact:true })
  await opener.click()
  const form = page.getByRole('dialog', { name:title, exact:true })
  await transferLayout(form, direction)
  await form.getByLabel('Сумма перевода').fill('25.5')
  const before = await stored(page)
  await page.evaluate(() => { (window as Window & { __storageFault?:boolean }).__storageFault = true })
  await form.getByRole('button', { name:title, exact:true }).click()
  await expect(form.getByRole('alert')).toContainText('Не удалось сохранить игру')
  await expect(form.getByLabel('Сумма перевода')).toHaveValue('25.5')
  await expect(form).toBeVisible()
  await balances(cash, 400, 366, 34)
  expect(await stored(page)).toEqual(before)
  await page.evaluate(() => { (window as Window & { __storageFault?:boolean }).__storageFault = false })
  await form.getByRole('button', { name:title, exact:true }).click()
  await expect(form).toHaveCount(0)
  await expect(opener).toBeFocused()
  const total = direction === 'in' ? 425.5 : 374.5
  await expect.poll(async () => (await stored(page)).location.cash).toBe(total)
  await balances(cash, total, direction === 'in' ? 391.5 : 340.5, 34)
  const committed = await stored(page)
  expect(committed.owner).toBe(direction === 'in' ? 474.5 : 525.5)
  expect(committed.entries).toHaveLength(before.entries.length + 1)
  expect(committed.location.orders).toEqual(before.location.orders)
  await page.reload()
  expect(await stored(page)).toEqual(committed)
})
}

for (const viewport of [{ width:1440, height:900 }, { width:320, height:400 }]) {
  for (const direction of ['in','out'] as const) {
    test(`raw деньги ${direction}: отказ до потери точности, точный 6.500000 и reload ${viewport.width}×${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await instrumentStorage(page)
      await setupCash(page)
      const cash = await openCash(page, page.getByTestId('cash-scene-launcher'))
      const title = direction === 'in' ? 'Пополнить кассу' : 'Забрать себе'
      const opener = cash.getByRole('button', { name:title, exact:true })
      await opener.click()
      const form = page.getByRole('dialog', { name:title, exact:true })
      await transferLayout(form, direction)
      const input = form.getByLabel('Сумма перевода')
      const before = await stored(page)
      const puts = await page.evaluate(() => (window as Window & { __putCount?:number }).__putCount)
      expect(typeof puts).toBe('number')
      for (const raw of ['9007199254740990.5','1.00000000000000001']) {
        await input.fill(raw)
        await form.getByRole('button', { name:title, exact:true }).click()
        await expect(form).toContainText(/непредставима|точност|не более шести/)
        await expect(input).toHaveValue(raw)
        await expect(form).toBeVisible()
        expect(await stored(page)).toEqual(before)
        expect(await page.evaluate(() => (window as Window & { __putCount?:number }).__putCount)).toBe(puts)
        await noPageOverflow(page)
      }
      await input.fill('6.500000')
      await form.getByRole('button', { name:title, exact:true }).click()
      await expect(form).toHaveCount(0)
      await expect(opener).toBeFocused()
      await expect(cash).toBeVisible()
      await balances(cash, direction === 'in' ? 406.5 : 393.5, direction === 'in' ? 372.5 : 359.5, 34)
      const committed = await stored(page)
      expect(committed.owner).toBe(direction === 'in' ? 493.5 : 506.5)
      expect(committed.location.orders).toEqual(before.location.orders)
      expect(committed.entries).toHaveLength(before.entries.length + 1)
      expect(committed.entries.at(-1)).toMatchObject({ amount:6.5, cashDelta:direction === 'in' ? 6.5 : -6.5, quantity:0, stockDelta:0 })
      await page.keyboard.press('Escape')
      await expect(page.getByTestId('cash-scene-launcher')).toBeFocused()
      await noPageOverflow(page)
      await page.reload()
      await expect(page.getByTestId('cash-scene-available')).toHaveText(`${direction === 'in' ? 372.5 : 359.5} KRD`)
      expect(await stored(page)).toEqual(committed)
      const restored = await openCash(page, page.getByTestId('cash-scene-launcher'))
      await balances(restored, direction === 'in' ? 406.5 : 393.5, direction === 'in' ? 372.5 : 359.5, 34)
    })
  }
}


test('касса относится к выбранной точке с пользовательским именем: перевод, отказ и reload не меняют другую точку', async ({ page }) => {
  await setupCash(page, false)
  const northName = 'Кофе «Север»'
  const southName = 'Кофе «Север» у парка'
  await openInitialLocation(page, false, northName)
  const northId = (await stored(page)).location.id

  async function transfer(amount:string) {
    const cash = await openCash(page, page.getByTestId('cash-scene-launcher'))
    await cash.getByRole('button', { name:'Пополнить кассу', exact:true }).click()
    const form = page.getByRole('dialog', { name:'Пополнить кассу', exact:true })
    await form.getByLabel('Сумма перевода', { exact:true }).fill(amount)
    await form.getByRole('button', { name:'Пополнить кассу', exact:true }).click()
    return { cash, form }
  }
  let operation = await transfer('120')
  await expect(operation.form).toHaveCount(0)
  await balances(operation.cash, 120, 120, 0)
  await closeHud(page)
  await openAnotherLocation(page, southName)
  const southId = (await stored(page)).location.id
  expect(southId).not.toBe(northId)
  const beforeSouthTransfer = await stored(page)
  const north = beforeSouthTransfer.locations.find((location:{id:string}) => location.id === northId)
  operation = await transfer('80')
  await expect(operation.cash).toHaveAccessibleName(southName)
  await expect(operation.form).toHaveCount(0)
  await balances(operation.cash, 80, 80, 0)
  let state = await stored(page)
  expect(state.selectedLocationId).toBe(southId)
  expect(state.locations.find((location:{id:string}) => location.id === northId)).toEqual(north)
  expect(state.entries.at(-1)).toMatchObject({ locationId:southId, amount:80, cashDelta:80 })
  expect(state.owner).toBe(beforeSouthTransfer.owner - 80)
  const south = state.locations.find((location:{id:string}) => location.id === southId)
  await closeHud(page)
  await selectQuasar(page, page.getByLabel('Выбранная точка', { exact:true }), northId)
  await expect(page.getByTestId('store-scene')).toHaveAttribute('aria-label', `Сцена: ${northName}`)
  const beforeFailure = await stored(page)
  operation = await transfer('99999')
  await expect(operation.cash).toHaveAccessibleName(northName)
  await expect(operation.form.getByRole('alert')).toContainText('Доступно для перевода')
  await expect(operation.form.getByLabel('Сумма перевода', { exact:true })).toHaveValue('99999')
  expect(await stored(page)).toEqual(beforeFailure)
  await operation.form.getByLabel('Сумма перевода', { exact:true }).fill('25.5')
  await operation.form.getByRole('button', { name:'Пополнить кассу', exact:true }).click()
  await expect(operation.form).toHaveCount(0)
  await balances(operation.cash, 145.5, 145.5, 0)
  state = await stored(page)
  expect(state.selectedLocationId).toBe(northId)
  expect(state.entries.at(-1)).toMatchObject({ locationId:northId, amount:25.5, cashDelta:25.5 })
  expect(state.owner).toBe(beforeFailure.owner - 25.5)
  expect(state.locations.find((location:{id:string}) => location.id === southId)).toEqual(south)
  const committed = state
  await page.reload()
  await openCash(page, page.getByTestId('cash-scene-launcher'))
  await expect(cashDialog(page)).toHaveAccessibleName(northName)
  expect(await stored(page)).toEqual(committed)
  await closeHud(page)
  await selectQuasar(page, page.getByLabel('Выбранная точка', { exact:true }), southId)
  await openCash(page, page.getByTestId('cash-scene-launcher'))
  await expect(cashDialog(page)).toHaveAccessibleName(southName)
  await balances(cashDialog(page), 80, 80, 0)
  expect((await stored(page)).locations.find((location:{id:string}) => location.id === northId)).toEqual(committed.locations.find((location:{id:string}) => location.id === northId))
})
