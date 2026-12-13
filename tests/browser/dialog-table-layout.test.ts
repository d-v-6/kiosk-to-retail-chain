import { expect, test, type Locator, type Page } from '@playwright/test'
import { applyAction } from '../../src/game-core/actions'
import { type GameConfig } from '../../src/game-core/game-config'
import { contractDemoConfig as demoConfig } from '../fixtures/retail-contract-config'
import { newGame } from '../../src/game-core/game-state'
import { seed, stored } from './audit-helpers'
import { waitForDialogGeometry } from './dialog-geometry'

const longName = 'Вода с длинным названием для проверки естественной ширины столбца без сжатия и переноса'
const config:GameConfig = {
  ...demoConfig, expenses:{ kiosk:[], store:[] },
  retail:{ ...demoConfig.retail!, products:demoConfig.retail!.products.map(product => ({ ...product, name:product.id === 'water' ? longName : product.name })),
    customersPerDay:{ kiosk:0, store:0 }, time:{ ...demoConfig.retail!.time, dayRealSecondsPerHour:3600000, nightRealSecondsPerHour:3600000 } },
}
async function scrollableTable(page:Page, table:Locator) {
  await expect(table).toHaveClass(/q-table--no-wrap/)
  const region = table.locator('.q-table__middle')
  const native = region.locator('table')
  await expect(native).toBeVisible()
  await waitForDialogGeometry(region)
  const geometry = await region.evaluate(element => {
    const table = element.querySelector('table')!
    const dialog = element.closest('.q-dialog__inner')!
    return { client:element.clientWidth, scroll:element.scrollWidth, native:table.getBoundingClientRect().width, maxWidth:getComputedStyle(table).maxWidth,
      nowrap:[...table.querySelectorAll('th,td')].every(cell => getComputedStyle(cell).whiteSpace === 'nowrap'),
      inside:element.getBoundingClientRect().right <= dialog.getBoundingClientRect().right }
  })
  expect(geometry.native).toBeGreaterThanOrEqual(geometry.client)
  expect(geometry.native).toBeGreaterThan(geometry.client)
  expect(geometry.scroll).toBeGreaterThan(geometry.client)
  expect(geometry.maxWidth).toBe('none')
  expect(geometry.nowrap).toBe(true)
  expect(geometry.inside).toBe(true)
  await region.focus()
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => region.evaluate(element => element.scrollLeft)).toBeGreaterThan(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.body.scrollWidth <= innerWidth)).toBe(true)
}
for (const viewport of [{ width:1440, height:900 }, { width:390, height:500 }, { width:568, height:320 }]) {
  test(`dialog tables retain intrinsic columns and internal horizontal scroll ${viewport.width}×${viewport.height}`, async ({page}) => {
    await page.setViewportSize(viewport)
    await page.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig=value }, config)
    await page.goto('/')
    await expect(page.getByTestId('owner')).toHaveText('1000')
    let state = applyAction(newGame(config.ownerStart), { type:'open', name:'Точка 1' }, config)
    state = applyAction(state, { type:'create-replenishment-rule', locationId:state.selectedLocationId!, productId:'water', hour:10, minimum:10, quantity:1, active:true }, config)
    await seed(page, state)
    const before = await stored(page)
    await page.getByRole('button', { name:'Товары', exact:true }).click()
    const products = page.getByRole('dialog', { name:'Товары · Точка 1', exact:true })
    await scrollableTable(page, products.locator('.dialog-data-table'))
    await products.locator('[data-product-id="water"]').click()
    const detail = page.getByRole('dialog', { name:`${longName} · Точка 1`, exact:true })
    await expect(detail).toBeVisible()
    await detail.getByRole('button', { name:'Закрыть', exact:true }).click()
    await expect(detail).toHaveCount(0)
    await products.getByRole('button', { name:'Заказать товары', exact:true }).click()
    const order = page.getByRole('dialog', { name:'Заказ товаров · Точка 1', exact:true })
    await order.getByLabel('Товар для заказа', { exact:true }).click()
    await page.getByRole('option').filter({ hasText:longName }).click()
    await scrollableTable(page, order.locator('.dialog-data-table'))
    await order.getByLabel(`Количество: ${longName}`, { exact:true }).fill('2')
    await expect(order.getByTestId('product-order-total')).toHaveText('10 KRD')
    await order.getByRole('button', { name:`Удалить: ${longName}`, exact:true }).click()
    await expect(order.getByLabel(`Количество: ${longName}`, { exact:true })).toHaveCount(0)
    await expect(order.getByLabel('Товар для заказа', { exact:true })).toBeVisible()
    await order.getByRole('button', { name:'Закрыть', exact:true }).click()
    await products.getByRole('button', { name:'Настроить автозаказ', exact:true }).click()
    const automation = page.getByRole('dialog', { name:'Автозаказ · Точка 1', exact:true })
    await scrollableTable(page, automation.locator('.dialog-data-table').first())
    await automation.getByRole('button', { name:`Удалить правило: ${longName}`, exact:true }).click()
    const confirmation = page.getByRole('dialog', { name:'Удалить правило автозаказа?', exact:true })
    await confirmation.getByRole('button', { name:'Закрыть', exact:true }).click()
    await expect(confirmation).toHaveCount(0)
    expect(await stored(page)).toEqual(before)
    await page.keyboard.press('Escape')
    await expect(automation).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(products).toHaveCount(0)
    await page.reload()
    expect(await stored(page)).toEqual(before)
  })
}


test('short product table fills the dialog while keeping all columns and row actions', async ({page}) => {
  await page.setViewportSize({ width:1440, height:900 })
  const settings = { ...config, retail:{ ...config.retail!, products:demoConfig.retail!.products } }
  await page.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig=value }, settings)
  await page.goto('/')
  await expect(page.getByTestId('owner')).toHaveText('1000')
  const state = applyAction(newGame(settings.ownerStart), { type:'open', name:'Точка 1' }, settings)
  await seed(page, state)
  const before = await stored(page)
  await page.getByRole('button', { name:'Товары', exact:true }).click()
  const products = page.getByRole('dialog', { name:'Товары · Точка 1', exact:true })
  const region = products.locator('.dialog-data-table .q-table__middle')
  await waitForDialogGeometry(region)
  const geometry = await region.evaluate(element => {
    const table = element.querySelector('table')!
    const viewport = element.getBoundingClientRect()
    const bounds = table.getBoundingClientRect()
    return { client:element.clientWidth, scroll:element.scrollWidth, width:bounds.width, right:bounds.right, viewportRight:viewport.right, minWidth:getComputedStyle(table).minWidth }
  })
  expect(Math.abs(geometry.width - geometry.client)).toBeLessThanOrEqual(1)
  expect(Math.abs(geometry.right - geometry.viewportRight)).toBeLessThanOrEqual(1)
  expect(geometry.scroll).toBeLessThanOrEqual(geometry.client + 1)
  expect(geometry.minWidth).toBe('100%')
  await expect(region.getByRole('columnheader')).toHaveCount(6)
  await expect(region.getByText('Вода', { exact:true })).toBeVisible()
  await expect(region.getByText('Сок', { exact:true })).toBeVisible()
  await region.locator('[data-product-id="water"]').click()
  const detail = page.getByRole('dialog', { name:'Вода · Точка 1', exact:true })
  await expect(detail).toBeVisible()
  await detail.getByRole('button', { name:'Закрыть', exact:true }).click()
  await expect(detail).toHaveCount(0)
  expect(await stored(page)).toEqual(before)
})
