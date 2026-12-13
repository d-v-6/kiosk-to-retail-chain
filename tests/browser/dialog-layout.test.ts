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
async function boundedDialog(page:Page, name:string) {
  const dialog = page.getByRole('dialog', { name, exact:true })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.q-dialog__inner--maximized')).toHaveCount(0)
  const card = dialog.locator('.q-dialog__inner > .q-card').first()
  await waitForDialogGeometry(card)
  const box = await card.boundingBox()
  const viewport = page.viewportSize()!
  expect(box).not.toBeNull()
  expect(box!.x).toBeGreaterThanOrEqual(23)
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width - 23)
  expect(box!.y).toBeGreaterThanOrEqual(23)
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height - 23)
  const close = card.locator(':scope > .q-card__section').first().getByRole('button', { name:'Закрыть', exact:true })
  await expect(close).toBeVisible()
  await expect(close).not.toHaveClass(/q-btn--dense/)
  const header = card.locator(':scope > .q-card__section').first()
  const alignment = await header.evaluate(element => {
    const section = element.getBoundingClientRect()
    const title = element.querySelector('h2')!.getBoundingClientRect()
    const button = element.querySelector('button')!.getBoundingClientRect()
    const card = element.closest('.q-card')!.getBoundingClientRect()
    const style = getComputedStyle(element)
    return { titleCenter:title.y + title.height / 2, headerCenter:section.y + section.height / 2, buttonCenter:button.y + button.height / 2, buttonRight:button.right, cardRight:card.right, contentRight:section.right - parseFloat(style.paddingRight) }
  })
  expect(Math.abs(alignment.titleCenter - alignment.headerCenter)).toBeLessThanOrEqual(1)
  expect(Math.abs(alignment.buttonCenter - alignment.headerCenter)).toBeLessThanOrEqual(1)
  expect(Math.abs(alignment.buttonRight - alignment.contentRight)).toBeLessThanOrEqual(1)
  expect(alignment.buttonRight).toBeLessThanOrEqual(alignment.cardRight)
  await expect(close.locator('.q-icon')).toHaveText('close')
  await expect(close).not.toContainText('Закрыть')
  const target = await close.boundingBox()
  // Explicit padding="none" removes Quasar's normal 3em button minimums.
  // With size="lg" the icon and target are ~34px, below the former42px area.
  expect(target!.width).toBeGreaterThanOrEqual(34)
  expect(target!.height).toBeGreaterThanOrEqual(34)
  expect(target!.width).toBeLessThan(42)
  expect(target!.height).toBeLessThan(42)
  expect(Math.abs(target!.width - target!.height)).toBeLessThanOrEqual(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight)).toBe(true)
  return { dialog, close }
}
async function closeDialog(surface:{dialog:Locator;close:Locator}) {
  await surface.close.click()
  await expect(surface.dialog).toHaveCount(0)
}

for (const viewport of [{ width:1440, height:900 }, { width:390, height:500 }, { width:568, height:320 }]) {
  test(`dialogs retain margins and header close actions ${viewport.width}×${viewport.height}`, async ({page}) => {
    await page.setViewportSize(viewport)
    await page.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig=value }, config)
    await page.goto('/')
    await expect(page.getByTestId('owner')).toHaveText('1000')
    await page.getByRole('button', { name:/^Открыть ларёк \(\d+(?:[.,]\d+)? KRD\)$/ }).click()
    await closeDialog(await boundedDialog(page, 'Открыть точку'))
    let state = applyAction(newGame(config.ownerStart), { type:'open', name:'Точка 1' }, config)
    state = applyAction(state, { type:'create-replenishment-rule', locationId:state.selectedLocationId!, productId:'water', hour:10, minimum:10, quantity:1, active:true }, config)
    await seed(page, state)
    const before = await stored(page)

    const menuLauncher = page.getByRole('button', { name:'Меню', exact:true })
    await menuLauncher.click()
    const menu = await boundedDialog(page, 'Меню')
    await menu.dialog.getByRole('button', { name:'Начать сначала', exact:true }).click()
    await closeDialog(await boundedDialog(page, 'Начать игру сначала?'))
    await expect(menu.dialog.getByRole('button', { name:'Начать сначала', exact:true })).toBeFocused()
    await closeDialog(menu)
    await expect(menuLauncher).toBeFocused()

    const cashLauncher = page.getByRole('button', { name:'Касса', exact:true })
    await cashLauncher.click()
    const cash = await boundedDialog(page, 'Точка 1')
    for (const name of ['Пополнить кассу','Забрать себе']) {
      const opener = cash.dialog.getByRole('button', { name, exact:true })
      await opener.click()
      await closeDialog(await boundedDialog(page, name))
      await expect(opener).toBeFocused()
    }
    await closeDialog(cash)
    // Pointer refocus can land on QBtn's internal focus helper. It must still
    // belong to this exact launcher and activate it with the keyboard.
    await expect.poll(() => cashLauncher.evaluate(element => element.contains(document.activeElement))).toBe(true)
    await page.keyboard.press('Enter')
    const reopenedCash = await boundedDialog(page, 'Точка 1')
    await page.keyboard.press('Escape')
    await expect(reopenedCash.dialog).toHaveCount(0)
    await expect(cashLauncher).toBeFocused()

    await page.getByRole('button', { name:'Товары', exact:true }).click()
    const products = await boundedDialog(page, 'Товары · Точка 1')
    await products.dialog.getByRole('row').filter({ hasText:'Вода' }).click()
    const detail = await boundedDialog(page, 'Вода · Точка 1')
    await detail.dialog.getByRole('button', { name:'Заказать товар', exact:true }).click()
    await closeDialog(await boundedDialog(page, 'Заказ · Вода'))
    await closeDialog(detail)
    await products.dialog.getByRole('button', { name:'Заказать товары', exact:true }).click()
    await closeDialog(await boundedDialog(page, 'Заказ товаров · Точка 1'))
    await products.dialog.getByRole('button', { name:'Настроить автозаказ', exact:true }).click()
    const automation = await boundedDialog(page, 'Автозаказ · Точка 1')
    await automation.dialog.getByRole('button', { name:'Добавить правило', exact:true }).click()
    await closeDialog(await boundedDialog(page, 'Новое правило автозаказа'))
    await automation.dialog.getByRole('button', { name:'Удалить правило: Вода', exact:true }).click()
    await closeDialog(await boundedDialog(page, 'Удалить правило автозаказа?'))
    await closeDialog(automation)
    await closeDialog(products)

    await page.getByRole('button', { name:'Статистика', exact:true }).click()
    await closeDialog(await boundedDialog(page, 'Статистика'))
    await page.locator('#time-launcher').click()
    await closeDialog(await boundedDialog(page, 'Перемотка времени'))
    await expect(page.locator('#time-launcher')).toBeFocused()
    expect(await stored(page)).toEqual(before)
    await page.reload()
    expect(await stored(page)).toEqual(before)
  })
}
