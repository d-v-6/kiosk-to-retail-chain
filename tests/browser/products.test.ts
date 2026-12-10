import { expect, test, type Page } from '@playwright/test'
import { applyAction, type Action } from '../../src/game-core/actions'
import { demoConfig, type GameConfig } from '../../src/game-core/game-config'
import { newGame } from '../../src/game-core/game-state'
import { instrumentStorage, seed, stored } from './audit-helpers'
import { selectQuasar } from './hud-helpers'

const config:GameConfig = {
  ...demoConfig,
  expenses:{ kiosk:[], store:[] },
  retail:{ ...demoConfig.retail!, customersPerDay:{ kiosk:0, store:0 }, time:{ ...demoConfig.retail!.time, dayRealSecondsPerHour:3600000, nightRealSecondsPerHour:3600000 } },
}
async function setupProducts(page:Page) {
  await page.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig = value }, config)
  await page.goto('/')
  await expect(page.getByTestId('owner')).toHaveText('1000')
  let state = newGame(config.ownerStart)
  for (const action of [
    { type:'open' }, { type:'transfer', direction:'in', amount:400 },
    { type:'open' }, { type:'transfer', direction:'in', amount:200 },
    { type:'select-location', id:'location-1' },
  ] satisfies Action[]) state = applyAction(state, action, config)
  await seed(page, state)
  await expect(page.getByTestId('cash-scene-available')).toHaveText('400 KRD')
}
async function openProducts(page:Page) {
  const launcher = page.getByRole('button', { name:'Товары', exact:true })
  await launcher.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name:'Товары · Точка 1', exact:true })
  await expect(dialog).toBeVisible()
  await expect.poll(() => dialog.evaluate(el => el.contains(document.activeElement))).toBe(true)
  return dialog
}
async function noPageOverflow(page:Page) {
  expect(await page.evaluate(() => ({
    horizontal:document.documentElement.scrollWidth > innerWidth,
    vertical:document.documentElement.scrollHeight > innerHeight,
  }))).toEqual({ horizontal:false, vertical:false })
}

for (const viewport of [{ width:1440, height:900 }, { width:390, height:500 }]) {
  test(`товары выбранной точки: заказ, наценка, отказ и восстановление ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await setupProducts(page)
    await noPageOverflow(page)
    const products = await openProducts(page)
    await expect(products.getByRole('heading', { name:'Товары · Точка 1' })).toBeVisible()
    await products.getByLabel('Поиск товаров').fill('Вода')
    await expect(products.getByLabel('Наценка: Вода, %')).toBeVisible()
    await expect(products.getByLabel('Наценка: Сок, %')).toHaveCount(0)
    await products.getByLabel('Поиск товаров').fill('')
    await products.getByLabel('Наценка: Вода, %').fill('45')
    await products.getByRole('button', { name:'Сохранить наценку: Вода', exact:true }).click()
    await expect(products.locator('#set-markup-feedback')).toContainText('Наценка сохранена')
    const afterMarkup = await stored(page)
    expect(afterMarkup.location.products.find((item:any) => item.productId === 'water')).toMatchObject({ currentMarkup:30, futureMarkup:45 })

    const orderLauncher = products.getByRole('button', { name:'Заказать товары', exact:true })
    await orderLauncher.click()
    const order = page.getByRole('dialog', { name:'Заказ товаров · Точка 1', exact:true })
    await expect(order).toBeVisible()
    await order.getByLabel('Количество: Вода').fill('1000')
    await order.getByRole('button', { name:'Подтвердить заказ', exact:true }).click()
    await expect(order.getByRole('alert')).toContainText('Недостаточно доступных денег')
    await expect(order.getByLabel('Количество: Вода')).toHaveValue('1000')
    expect(await stored(page)).toEqual(afterMarkup)
    await order.getByLabel('Количество: Вода').fill('2')
    await order.getByLabel('Количество: Сок').fill('3')
    await expect(order.getByTestId('product-order-total')).toHaveText('34 KRD')
    await order.getByRole('button', { name:'Подтвердить заказ', exact:true }).click()
    await expect(order.locator('#order-products-feedback')).toContainText('Заказ запланирован')
    const committed = await stored(page)
    expect(committed.location).toMatchObject({ cash:400, reserved:34 })
    expect(committed.location.orders).toHaveLength(1)
    expect(committed.location.orders[0]).toMatchObject({ amount:34, arrivalDay:1, lines:[{ productId:'water', quantity:2, unitPrice:5 }, { productId:'juice', quantity:3, unitPrice:8 }] })
    expect(committed.locations.find((location:any) => location.id === 'location-2')).toMatchObject({ cash:200, reserved:0, orders:[] })

    await page.keyboard.press('Escape')
    await expect(order).toHaveCount(0)
    await expect(products).toBeVisible()
    await expect(orderLauncher).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(products).toHaveCount(0)
    await expect(page.getByRole('button', { name:'Товары', exact:true })).toBeFocused()
    await noPageOverflow(page)
    await page.reload()
    await expect(page.getByTestId('cash-scene-reserved')).toHaveText('34 KRD')
    expect(await stored(page)).toEqual(committed)
    await openProducts(page)
    await expect(products.getByLabel('Наценка: Вода, %')).toHaveValue('45')
    await page.keyboard.press('Escape')
    await selectQuasar(page, page.getByLabel('Выбранная точка'), 'Точка 2')
    await page.getByRole('button', { name:'Товары', exact:true }).click()
    await expect(page.getByRole('dialog', { name:'Товары · Точка 2', exact:true }).getByLabel('Наценка: Вода, %')).toHaveValue('30')
    await noPageOverflow(page)
  })
}

test('ошибка записи заказа сохраняет форму и не публикует незафиксированный резерв', async ({ page }) => {
  await instrumentStorage(page)
  await setupProducts(page)
  const products = await openProducts(page)
  await products.getByRole('button', { name:'Заказать товары', exact:true }).click()
  const order = page.getByRole('dialog', { name:'Заказ товаров · Точка 1', exact:true })
  await order.getByLabel('Количество: Вода').fill('2')
  await order.getByLabel('Количество: Сок').fill('3')
  const before = await stored(page)
  await page.evaluate(() => { (window as Window & { __storageFault?:boolean }).__storageFault = true })
  await order.getByRole('button', { name:'Подтвердить заказ', exact:true }).click()
  await expect(order.getByRole('alert')).toContainText('Не удалось сохранить игру')
  await expect(order.getByLabel('Количество: Вода')).toHaveValue('2')
  await expect(order.getByLabel('Количество: Сок')).toHaveValue('3')
  expect(await stored(page)).toEqual(before)
  await expect(page.getByTestId('cash-scene-reserved')).toHaveText('0 KRD')
  await page.evaluate(() => { (window as Window & { __storageFault?:boolean }).__storageFault = false })
  await order.getByRole('button', { name:'Подтвердить заказ', exact:true }).click()
  await expect(order.locator('#order-products-feedback')).toContainText('Заказ запланирован')
  expect((await stored(page)).location.reserved).toBe(34)
})
