import { expect, test, type Locator, type Page } from '@playwright/test'
import { applyAction, type Action } from '../../src/game-core/actions'
import { type GameConfig } from '../../src/game-core/game-config'
import { contractDemoConfig as demoConfig } from '../fixtures/retail-contract-config'
import { newGame } from '../../src/game-core/game-state'
import { instrumentStorage, seed, stored } from './audit-helpers'
import { selectQuasar } from './hud-helpers'

const config:GameConfig = {
  ...demoConfig,
  expenses:{ kiosk:[], store:[] },
  retail:{ ...demoConfig.retail!, customersPerDay:{ kiosk:0, store:0 }, time:{ ...demoConfig.retail!.time, dayRealSecondsPerHour:3600000, nightRealSecondsPerHour:3600000 } },
}
const primaryLocationName = 'Речной павильон'
const secondaryLocationName = 'Вокзальный магазин'
async function setupProducts(page:Page, settings = config) {
  await page.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig = value }, settings)
  await page.goto('/')
  await expect(page.getByTestId('owner')).toHaveText('1000')
  let state = newGame(settings.ownerStart)
  for (const action of [
    { type:'open', name:primaryLocationName }, { type:'transfer', direction:'in', amount:400 },
    { type:'open', name:secondaryLocationName }, { type:'transfer', direction:'in', amount:200 },
    { type:'select-location', id:'location-1' },
  ] satisfies Action[]) state = applyAction(state, action, settings)
  await seed(page, state)
  await expect(page.getByTestId('cash-scene-available')).toHaveText('400 KRD')
  return state
}
async function addOrderProduct(page:Page, order:Locator, name:string) {
  await expect(order.getByLabel('Товар для заказа', { exact:true })).toBeVisible()
  await order.getByLabel('Товар для заказа', { exact:true }).fill(name)
  await page.getByRole('option').filter({ hasText:name }).click()
  await expect(order.getByRole('button', { name:'Добавить товар', exact:true })).toHaveCount(0)
  await expect(order.getByLabel(`Количество: ${name}`, { exact:true })).toHaveValue('1')
  const catalogSize = await page.evaluate(() => (window as Window & { __retailTestConfig?:GameConfig }).__retailTestConfig!.retail!.products.length)
  const addedProducts = await order.getByRole('button', { name:/^Удалить: / }).count()
  const adder = order.getByLabel('Товар для заказа', { exact:true })
  // The selector clears while another catalog item can still be added. Once
  // every item is present it disappears; removing an item restores it below.
  if (addedProducts === catalogSize) await expect(adder).toHaveCount(0)
  else await expect(adder).toHaveValue('')
}

async function assertOrderTableContent(order:Locator) {
  const adder = order.getByLabel('Товар для заказа', { exact:true })
  const total = order.getByTestId('product-order-total')
  expect(await adder.evaluate(element => !!element.closest('.q-table__container'))).toBe(true)
  expect(await total.evaluate(element => !!element.closest('.q-table__container'))).toBe(true)
  expect(await total.evaluate(element => !!element.closest('.q-table__bottom, tfoot, tbody'))).toBe(true)
  await expect(order.getByRole('button', { name:'Добавить товар', exact:true })).toHaveCount(0)
}
function dayPattern(day:number) { return new RegExp(`(?:день\\s*${day}(?!\\d)|${day}-й день)`, 'i') }
async function assertDeliverySelect(page:Page, dialog:Locator, earliest:number) {
  const control = dialog.getByRole('combobox', { name:'День прибытия', exact:true })
  await expect(control).toBeVisible()
  await expect(control).not.toHaveAttribute('type', 'number')
  const field = control.locator('xpath=ancestor::*[contains(concat(" ",normalize-space(@class)," ")," q-field ")][1]')
  await expect(field).toContainText(dayPattern(earliest))
  await expect(dialog.getByText(/Прибытие в \d{2}:\d{2}/)).toHaveCount(0)
  await expect(field).not.toHaveClass(/q-field--with-bottom/)
  await control.click()
  await expect(page.getByRole('option', { name:dayPattern(earliest) }).first()).toBeVisible()
  for (const text of await page.getByRole('option').allTextContents()) {
    const match = /(?:день\s*(\d+)|(\d+)-й день)/i.exec(text)
    if (match) expect(Number(match[1] ?? match[2])).toBeGreaterThanOrEqual(earliest)
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  return control
}

async function setStockFilter(page:Page, control:Locator, label:string) {
  await control.click()
  await page.getByRole('option', { name:label, exact:true }).click()
}
async function nativeTable(dialog:Locator, name:string) {
  const table=dialog.getByRole('table',{name,exact:true})
  await expect(table).toBeVisible()
  expect(await table.evaluate(element=>element.tagName)).toBe('TABLE')
  return table
}
async function openProducts(page:Page, location=primaryLocationName) {
  const launcher = page.getByRole('button', { name:'Товары', exact:true })
  await launcher.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name:`Товары · ${location}`, exact:true })
  await expect(dialog).toBeVisible()
  await expect.poll(() => dialog.evaluate(el => el.contains(document.activeElement))).toBe(true)
  await nativeTable(dialog,`Товары · ${location}`)
  return dialog
}
function productRow(dialog:Locator, name:string) {
  return dialog.getByRole('row').filter({ has:dialog.page().getByRole('cell', { name, exact:true }) })
}
async function openProduct(page:Page, name = 'Вода', activation:'click'|'Enter'|'Space' = 'click') {
  const products = page.getByRole('dialog', { name:/^Товары · / })
  const row = productRow(products, name)
  await expect(row).toBeVisible()
  await expect(row.getByRole('button', { name, exact:true })).toHaveCount(0)
  if (activation === 'click') await row.click()
  else { await row.focus(); await page.keyboard.press(activation) }
  const detail = page.getByRole('dialog', { name:new RegExp(`^${name}(?: · .*)?$`) })
  await expect(detail).toBeVisible()
  await expect.poll(() => detail.evaluate(element => element.contains(document.activeElement))).toBe(true)
  await expect(detail.getByLabel('Текущая наценка, %', { exact:true })).toHaveAttribute('readonly', '')
  await expect(detail.getByRole('button', { name:/Сохранить наценку/ })).toHaveCount(0)
  return detail
}
const productSetting = async (page:Page, productId = 'water') => (await stored(page)).location.products.find((item:{productId:string}) => item.productId === productId)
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
    await expect(products.getByRole('heading', { name:`Товары · ${primaryLocationName}` })).toBeVisible()
    for (const name of ['Заказать товары', 'Настроить автозаказ']) {
      const button = products.getByRole('button', { name, exact:true })
      await expect(button).toBeVisible()
      expect(await button.evaluate(element => {
        const table = element.closest('.q-card')?.querySelector('table')
        return !!table && !!(table.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING)
      })).toBe(true)
    }
    for (const label of ['Поиск товаров', 'Наличие и поставки']) {
      expect(await products.getByLabel(label).evaluate(element => !!element.closest('.q-field--dense'))).toBe(true)
    }
    await expect(products.getByText('Откройте товар, чтобы изменить будущую наценку или заказать его.', { exact:true })).toHaveCount(0)
    await expect(products.getByText('Питьевая вода', { exact:true })).toHaveCount(0)
    expect(await productRow(products, 'Вода').evaluate(element => getComputedStyle(element).cursor)).toBe('pointer')
    await products.getByLabel('Поиск товаров').fill('Вода')
    await expect(productRow(products, 'Вода')).toBeVisible()
    await expect(productRow(products, 'Сок')).toHaveCount(0)
    await products.getByLabel('Поиск товаров').fill('несуществующий товар')
    await expect(products.getByText('Товары не найдены',{exact:true})).toBeVisible()
    await nativeTable(products,`Товары · ${primaryLocationName}`)
    await products.getByLabel('Поиск товаров').fill('Вода')
    await nativeTable(products,`Товары · ${primaryLocationName}`)
    await expect(products.getByText(/6\.5(?:\s*KRD)?/)).toBeVisible()
    await products.getByLabel('Поиск товаров').fill('')
    const card = await openProduct(page, 'Вода', 'Enter')
    await expect(card.getByLabel('Текущая наценка, %', { exact:true })).toHaveValue('30')
    await card.getByLabel('Будущая наценка, %', { exact:true }).fill('45')
    await expect.poll(() => productSetting(page)).toMatchObject({ currentMarkup:30, futureMarkup:45 })
    await expect(card).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(card).toHaveCount(0)
    await expect(productRow(products, 'Вода')).toBeFocused()
    const afterMarkup = await stored(page)
    expect(afterMarkup.location.products.find((item:any) => item.productId === 'water')).toMatchObject({ currentMarkup:30, futureMarkup:45 })

    const orderLauncher = products.getByRole('button', { name:'Заказать товары', exact:true })
    await orderLauncher.click()
    const order = page.getByRole('dialog', { name:`Заказ товаров · ${primaryLocationName}`, exact:true })
    await expect(order).toBeVisible()
    await expect(order.getByLabel(/^Количество:/)).toHaveCount(0)
    await expect(order.getByTestId('product-order-total')).toHaveText('0 KRD')
    await assertOrderTableContent(order)
    await addOrderProduct(page, order, 'Вода')
    await order.getByLabel('Количество: Вода').fill('1000')
    await order.getByRole('button', { name:'Подтвердить заказ', exact:true }).click()
    await expect(order.getByRole('alert')).toContainText('Недостаточно доступных денег')
    await expect(order.getByLabel('Количество: Вода')).toHaveValue('1000')
    expect(await stored(page)).toEqual(afterMarkup)
    await order.getByLabel('Количество: Вода').fill('2')
    await addOrderProduct(page, order, 'Сок')
    await order.getByLabel('Количество: Сок').fill('3')
    await expect(order.getByTestId('product-order-total')).toHaveText('34 KRD')
    await order.getByRole('button', { name:'Подтвердить заказ', exact:true }).click()
    await expect(order).toHaveCount(0)
    await expect(page.locator('#q-notify').getByText('Заказ запланирован, деньги зарезервированы', { exact:true })).toBeVisible()
    const committed = await stored(page)
    expect(committed.location).toMatchObject({ cash:400, reserved:34 })
    expect(committed.location.orders).toHaveLength(1)
    expect(committed.location.orders[0]).toMatchObject({ amount:34, arrivalDay:1, lines:[{ productId:'water', quantity:2, unitPrice:5 }, { productId:'juice', quantity:3, unitPrice:8 }] })
    expect(committed.locations.find((location:any) => location.id === 'location-2')).toMatchObject({ cash:200, reserved:0, orders:[] })

    await expect(products).toBeVisible()
    await expect(orderLauncher).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(products).toHaveCount(0)
    await expect(page.getByRole('button', { name:'Товары', exact:true })).toBeFocused()
    await noPageOverflow(page)
    await page.reload()
    await expect(page.getByTestId('cash-scene-available')).toHaveText('366 KRD')
    expect(await stored(page)).toEqual(committed)
    await openProducts(page)
    const restoredCard = await openProduct(page)
    await expect(restoredCard.getByLabel('Будущая наценка, %', { exact:true })).toHaveValue('45')
    await expect(restoredCard.getByLabel('Текущая наценка, %', { exact:true })).toHaveValue('30')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await selectQuasar(page, page.getByLabel('Выбранная точка'), secondaryLocationName)
    const otherProducts=await openProducts(page,secondaryLocationName)
    await expect(otherProducts.getByRole('table',{name:`Товары · ${primaryLocationName}`,exact:true})).toHaveCount(0)
    const otherCard = await openProduct(page)
    await expect(otherCard.getByLabel('Будущая наценка, %', { exact:true })).toHaveValue('30')
    await page.keyboard.press('Escape')
    await otherProducts.getByRole('button',{name:'Заказать товары',exact:true}).click()
    const otherOrder=page.getByRole('dialog',{name:`Заказ товаров · ${secondaryLocationName}`,exact:true})
    await nativeTable(otherOrder,`Заказ товаров · ${secondaryLocationName}`)
    await expect(otherOrder.getByRole('table',{name:`Заказ товаров · ${primaryLocationName}`,exact:true})).toHaveCount(0)
    await addOrderProduct(page,otherOrder,'Вода')
    await nativeTable(otherOrder,`Заказ товаров · ${secondaryLocationName}`)
    await page.keyboard.press('Escape')
    await noPageOverflow(page)
  })
}

test('ошибка записи заказа сохраняет форму и не публикует незафиксированный резерв', async ({ page }) => {
  await instrumentStorage(page)
  await setupProducts(page)
  const products = await openProducts(page)
  await products.getByRole('button', { name:'Заказать товары', exact:true }).click()
  const order = page.getByRole('dialog', { name:`Заказ товаров · ${primaryLocationName}`, exact:true })
  await addOrderProduct(page, order, 'Вода')
  await order.getByLabel('Количество: Вода').fill('2')
  await addOrderProduct(page, order, 'Сок')
  await order.getByLabel('Количество: Сок').fill('3')
  const before = await stored(page)
  await page.evaluate(() => { (window as Window & { __storageFault?:boolean }).__storageFault = true })
  await order.getByRole('button', { name:'Подтвердить заказ', exact:true }).click()
  await expect(order.getByRole('alert')).toContainText('Не удалось сохранить игру')
  await expect(order.getByLabel('Количество: Вода')).toHaveValue('2')
  await expect(order.getByLabel('Количество: Сок')).toHaveValue('3')
  expect(await stored(page)).toEqual(before)
  await expect(page.getByTestId('cash-scene-available')).toHaveText('400 KRD')
  await page.evaluate(() => { (window as Window & { __storageFault?:boolean }).__storageFault = false })
  await order.getByRole('button', { name:'Подтвердить заказ', exact:true }).click()
  await expect(order).toHaveCount(0)
  await expect(products.getByRole('button', { name:'Заказать товары', exact:true })).toBeFocused()
  expect((await stored(page)).location.reserved).toBe(34)
})

for (const viewport of [{ width:1440, height:900 }, { width:390, height:500 }]) {
  test(`карточка: последняя быстрая правка autosave, восстановление текущей и reload ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await setupProducts(page)
    const before = await stored(page)
    const products = await openProducts(page)
    const card = await openProduct(page)
    const future = card.getByLabel('Будущая наценка, %', { exact:true })
    // Both edits are sent through the real input, with no click on Save and no
    // wait for the first commit. A stale completion must not undo the later edit.
    await future.fill('45')
    await future.fill('75')
    await expect.poll(() => productSetting(page)).toMatchObject({ currentMarkup:30, futureMarkup:75 })
    await expect(future).toHaveValue('75')
    await expect(page.locator('#q-notify .q-notification').filter({ hasText:/наценк/i })).toHaveCount(0)
    const restore = card.getByRole('button', { name:/Восстановить текущую/ })
    expect(await restore.evaluate(element => !!element.closest('.q-field__append'))).toBe(true)
    await expect(card).toBeVisible()
    await expect(card.getByLabel('Текущая наценка, %', { exact:true })).toHaveValue('30')
    const saved = await stored(page)
    expect(saved.location.products.find((item:{productId:string}) => item.productId === 'juice')).toEqual(before.location.products.find((item:{productId:string}) => item.productId === 'juice'))
    expect(saved.locations.find((location:{id:string}) => location.id === 'location-2')).toEqual(before.locations.find((location:{id:string}) => location.id === 'location-2'))
    expect(saved.entries).toEqual(before.entries)
    expect([saved.owner, saved.location.cash, saved.location.reserved]).toEqual([before.owner, before.location.cash, before.location.reserved])
    await page.reload()
    expect(await stored(page)).toEqual(saved)
    await openProducts(page)
    const restored = await openProduct(page)
    await expect(restored.getByLabel('Будущая наценка, %', { exact:true })).toHaveValue('75')
    await restored.getByRole('button', { name:/Восстановить текущую/ }).click()
    await expect.poll(() => productSetting(page)).toMatchObject({ currentMarkup:30, futureMarkup:30 })
    await expect(restored.getByLabel('Будущая наценка, %', { exact:true })).toHaveValue('30')
    await expect(restored).toBeVisible()
    const tooltip=page.getByRole('tooltip')
    if(await tooltip.isVisible()){
      await page.keyboard.press('Escape')
      await expect(tooltip).toHaveCount(0)
      await expect(restored).toBeVisible()
    }
    await page.keyboard.press('Escape')
    await expect(restored).toHaveCount(0)
    await expect(productRow(products, 'Вода'),JSON.stringify(await page.evaluate(()=>({active:document.activeElement?.outerHTML,dialogs:[...document.querySelectorAll('[role="dialog"]')].map(element=>element.getAttribute('aria-labelledby'))})))).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name:'Товары', exact:true })).toBeFocused()
    await noPageOverflow(page)
  })
}

test('autosave: ошибка сохраняет draft и подтверждённую ставку, следующая правка повторяет сохранение', async ({ page }) => {
  await instrumentStorage(page)
  await setupProducts(page)
  await openProducts(page)
  const card = await openProduct(page)
  const future = card.getByLabel('Будущая наценка, %', { exact:true })
  await future.fill('45')
  await expect.poll(() => productSetting(page)).toMatchObject({ currentMarkup:30, futureMarkup:45 })
  const saved = await stored(page)
  await page.evaluate(() => { (window as Window & { __storageFault?:boolean }).__storageFault = true })
  await future.fill('75')
  await expect(card.getByRole('alert')).toContainText('Не удалось сохранить')
  await expect(future).toHaveValue('75')
  await expect(card).toBeVisible()
  await expect(card.getByLabel('Текущая наценка, %', { exact:true })).toHaveValue('30')
  expect(await stored(page)).toEqual(saved)
  await page.evaluate(() => { (window as Window & { __storageFault?:boolean }).__storageFault = false })
  await future.fill('65')
  await expect.poll(() => productSetting(page)).toMatchObject({ currentMarkup:30, futureMarkup:65 })
  await expect(future).toHaveValue('65')
  await expect(card).toBeVisible()
  const recovered = await stored(page)
  expect(recovered.entries).toEqual(saved.entries)
  expect([recovered.owner, recovered.location.cash, recovered.location.reserved]).toEqual([saved.owner, saved.location.cash, saved.location.reserved])
  await page.reload()
  expect(await stored(page)).toEqual(recovered)
  await openProducts(page)
  const reloaded = await openProduct(page)
  await expect(reloaded.getByLabel('Будущая наценка, %', { exact:true })).toHaveValue('65')
})

for (const viewport of [{ width:1440, height:900 }, { width:390, height:500 }, { width:568, height:320 }]) {
  test(`заказ начинается пустым: строки, минимум1, удаление, итог и отмена ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await setupProducts(page)
    const before = await stored(page)
    const products = await openProducts(page)
    const opener = products.getByRole('button', { name:'Заказать товары', exact:true })
    await opener.click()
    const order = page.getByRole('dialog', { name:`Заказ товаров · ${primaryLocationName}`, exact:true })
    await nativeTable(order,`Заказ товаров · ${primaryLocationName}`)
    await expect(order.getByLabel(/^Количество:/)).toHaveCount(0)
    await expect(order.getByTestId('product-order-total')).toHaveText('0 KRD')
    await expect(order.getByRole('button', { name:'Подтвердить заказ', exact:true })).toBeDisabled()
    await expect(order.getByText(/^Доступно:|Уже в резерве:|Все строки прибудут вместе/)).toHaveCount(0)
    await addOrderProduct(page, order, 'Вода')
    await nativeTable(order,`Заказ товаров · ${primaryLocationName}`)
    await expect(order.getByLabel('Количество: Вода', { exact:true })).toHaveAttribute('min', '1')
    const border = await order.getByLabel('Количество: Вода', { exact:true }).evaluate(element => ({ outlined:!!element.closest('.q-field--outlined'), borderless:!!element.closest('.q-field--borderless') }))
    expect(border.outlined).toBe(false)
    expect(border.borderless).toBe(true)
    await addOrderProduct(page, order, 'Сок')
    for (const invalid of ['0','1.5']) {
      await order.getByLabel('Количество: Вода', { exact:true }).fill(invalid)
      await order.getByRole('button', { name:'Подтвердить заказ', exact:true }).click()
      await expect(order).toBeVisible()
      await expect(order.getByLabel('Количество: Вода', { exact:true })).toHaveValue(invalid)
      expect(await stored(page)).toEqual(before)
    }
    await order.getByLabel('Количество: Вода', { exact:true }).fill('2')
    await order.getByLabel('Количество: Сок', { exact:true }).fill('3')
    await expect(order.getByTestId('product-order-total')).toHaveText('34 KRD')
    await order.getByRole('button', { name:'Удалить: Сок', exact:true }).click()
    await expect(order.getByLabel('Количество: Сок', { exact:true })).toHaveCount(0)
    await expect(order.getByTestId('product-order-total')).toHaveText('10 KRD')
    await expect.poll(() => order.evaluate(element => element.contains(document.activeElement))).toBe(true)
    await order.getByRole('button', { name:'Удалить: Вода', exact:true }).click()
    await nativeTable(order,`Заказ товаров · ${primaryLocationName}`)
    await expect(order.getByLabel(/^Количество:/)).toHaveCount(0)
    await expect(order.getByTestId('product-order-total')).toHaveText('0 KRD')
    await expect(order.getByRole('button', { name:'Подтвердить заказ', exact:true })).toBeDisabled()
    await addOrderProduct(page, order, 'Сок')
    await expect(order.getByTestId('product-order-total')).toHaveText('8 KRD')
    await expect(order.getByRole('combobox', { name:'День прибытия', exact:true })).toBeVisible()
    await expect(order.getByLabel('День прибытия', { exact:true })).not.toHaveAttribute('type', 'number')
    await assertOrderTableContent(order)
    const [totalBox, quantityBox] = await Promise.all([
      order.getByTestId('product-order-total').boundingBox(),
      order.getByLabel('Количество: Сок', { exact:true }).boundingBox(),
    ])
    expect(totalBox).not.toBeNull(); expect(quantityBox).not.toBeNull()
    expect(totalBox!.y).toBeGreaterThan(quantityBox!.y + quantityBox!.height)
    expect(await stored(page)).toEqual(before)
    await page.keyboard.press('Escape')
    await expect(order).toHaveCount(0)
    await expect(opener).toBeFocused()
    await opener.click()
    await nativeTable(order,`Заказ товаров · ${primaryLocationName}`)
    expect(await stored(page)).toEqual(before)
    await page.keyboard.press('Escape')
    await expect(order).toHaveCount(0)
    await expect(opener).toBeFocused()
    await noPageOverflow(page)
  })
}

const catalogConfig:GameConfig = {
  ...config,
  retail:{ ...config.retail!, products:Array.from({ length:300 }, (_, index) => ({ id:`catalog-${index}`, name:`Товар ${String(index).padStart(3,'0')}`, description:`Описание ${index}`, basePrice:1, demand:0, priceSensitivity:0 })) },
}
for (const viewport of [{ width:1440, height:900 }, { width:390, height:500 }]) {
  test(`полный каталог300: поиск и все фильтры до виртуализации, внутренний scroll ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    let state = await setupProducts(page, catalogConfig)
    state.location!.products![298]!.lots = [{ quantity:2, price:1 }]
    state = applyAction(state, { type:'order-products', lines:[{ productId:'catalog-299', quantity:3 }], arrivalDay:1 }, catalogConfig)
    await seed(page, state)
    const products = await openProducts(page)
    const search = products.getByLabel('Поиск товаров')
    const filter = products.getByLabel('Наличие и поставки')
    await expect(productRow(products, 'Товар 299')).toHaveCount(0)
    await search.fill('Товар 299')
    await expect(productRow(products, 'Товар 299')).toBeVisible()
    await setStockFilter(page, filter, 'В наличии')
    await expect(productRow(products, 'Товар 299')).toHaveCount(0)
    await search.fill('')
    await expect(productRow(products, 'Товар 298')).toBeVisible()
    await expect(products.getByRole('cell', { name:/^Товар \d{3}$/ })).toHaveCount(1)
    await setStockFilter(page, filter, 'Нет в наличии')
    await search.fill('Товар 299')
    await expect(productRow(products, 'Товар 299')).toBeVisible()
    await setStockFilter(page, filter, 'Ожидается поставка')
    await expect(productRow(products, 'Товар 299')).toBeVisible()
    await search.fill('Товар 298')
    await expect(products.getByRole('cell', { name:/^Товар \d{3}$/ })).toHaveCount(0)
    await search.fill('')
    await expect(productRow(products, 'Товар 299')).toBeVisible()
    await setStockFilter(page, filter, 'Все товары')
    await expect(products.getByText(/^Товаров на странице:?$/)).toHaveCount(0)
    await expect(products.locator('.q-table__container')).toHaveClass(/q-table--cell-separator/)
    expect(await products.getByRole('cell', { name:/^Товар \d{3}$/ }).count()).toBeLessThan(300)
    const scroll = products.locator('.q-table__middle')
    await expect.poll(() => scroll.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true)
    // A real wheel event runs after the filter's rendered virtual window has
    // settled; direct scrollTop mutation can race Quasar's pending reset.
    await scroll.hover()
    await page.mouse.wheel(0,100000)
    await expect(productRow(products, 'Товар 299')).toBeVisible()
    await noPageOverflow(page)
    await search.fill('Товар 299')
    await products.getByRole('button', { name:'Заказать товары', exact:true }).click()
    const order = page.getByRole('dialog', { name:`Заказ товаров · ${primaryLocationName}`, exact:true })
    await addOrderProduct(page, order, 'Товар 299')
    await expect(order.getByTestId('product-order-total')).toHaveText('1 KRD')
    expect((await stored(page)).location.reserved).toBe(3)
  })
}

test('длинный заказ: внутренний scroll, итог всех строк и удаление за пределами видимой порции', async ({ page }) => {
  await page.setViewportSize({ width:390, height:500 })
  await setupProducts(page, catalogConfig)
  const products = await openProducts(page)
  await products.getByRole('button', { name:'Заказать товары', exact:true }).click()
  const order = page.getByRole('dialog', { name:`Заказ товаров · ${primaryLocationName}`, exact:true })
  await expect(order.getByLabel(/^Количество:/)).toHaveCount(0)
  for (let index = 0; index < 20; index++) await addOrderProduct(page, order, `Товар ${String(index).padStart(3,'0')}`)
  await expect(order.getByTestId('product-order-total')).toHaveText('20 KRD')
  const scroll = order.locator('.q-table__middle')
  await expect.poll(() => scroll.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true)
  await scroll.evaluate(element => { element.scrollTop = element.scrollHeight })
  await order.getByLabel('Количество: Товар 019', { exact:true }).fill('2')
  await expect(order.getByTestId('product-order-total')).toHaveText('21 KRD')
  await scroll.evaluate(element => { element.scrollTop = 0 })
  await order.getByRole('button', { name:'Удалить: Товар 000', exact:true }).click()
  await expect(order.getByTestId('product-order-total')).toHaveText('20 KRD')
  await noPageOverflow(page)
  await order.getByRole('button', { name:'Подтвердить заказ', exact:true }).click()
  await expect(order).toHaveCount(0)
  const committed = await stored(page)
  expect(committed.location.reserved).toBe(20)
  expect(committed.location.orders).toHaveLength(1)
  expect(committed.location.orders[0]).toMatchObject({ amount:20, quantity:20 })
  expect(committed.location.orders[0].lines).toHaveLength(19)
  expect(committed.location.orders[0].lines.some((line:{productId:string}) => line.productId === 'catalog-0')).toBe(false)
  expect(committed.location.orders[0].lines.find((line:{productId:string}) => line.productId === 'catalog-19')).toMatchObject({ quantity:2, unitPrice:1 })
})

test('две реальные вкладки: конфликт заказа оставляет draft и только один полный резерв', async ({ page, context }) => {
  await setupProducts(page)
  const second = await context.newPage()
  try {
    await second.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig = value }, config)
    await second.goto('/')
    await expect(second.getByTestId('cash-scene-available')).toHaveText('400 KRD')
    for (const target of [page, second]) {
      const products = await openProducts(target)
      await products.getByRole('button', { name:'Заказать товары', exact:true }).click()
      const order = target.getByRole('dialog', { name:`Заказ товаров · ${primaryLocationName}`, exact:true })
      await addOrderProduct(target, order, 'Вода')
      await order.getByLabel('Количество: Вода', { exact:true }).fill(target === page ? '2' : '3')
    }
    const firstOrder = page.getByRole('dialog', { name:`Заказ товаров · ${primaryLocationName}`, exact:true })
    const staleOrder = second.getByRole('dialog', { name:`Заказ товаров · ${primaryLocationName}`, exact:true })
    await firstOrder.getByRole('button', { name:'Подтвердить заказ', exact:true }).click()
    await expect(firstOrder).toHaveCount(0)
    const winner = await stored(page)
    await staleOrder.getByRole('button', { name:'Подтвердить заказ', exact:true }).click()
    await expect(staleOrder.getByRole('alert')).toContainText('другой вкладке')
    await expect(staleOrder.getByLabel('Количество: Вода', { exact:true })).toHaveValue('3')
    expect(await stored(second)).toEqual(winner)
    expect(winner.location).toMatchObject({ cash:400, reserved:10 })
    expect(winner.location.orders).toHaveLength(1)
    expect(winner.location.orders[0].lines).toEqual([{ productId:'water', quantity:2, unitPrice:5 }])
    await second.reload()
    await expect(second.getByTestId('cash-scene-available')).toHaveText('390 KRD')
    expect(await stored(second)).toEqual(winner)
  } finally { await second.close() }
})


for (const minute of [18 * 60, 18 * 60 + 1]) {
  for (const path of ['общий заказ', 'карточка товара'] as const) {
    test(`единый выбор дня поставки: ${path}, день7 ${minute === 1080 ? '18:00' : '18:01'}`, async ({ page }) => {
      await page.setViewportSize({ width:390, height:500 })
      const initial = await setupProducts(page)
      const prepared = applyAction(initial, { type:'advance-to', day:7, minute }, config)
      await seed(page, prepared)
      await expect(page.getByTestId('cash-scene-available')).toHaveText('400 KRD')
      const before = await stored(page)
      const products = await openProducts(page)
      let order:Locator
      if (path === 'общий заказ') {
        await products.getByRole('button', { name:'Заказать товары', exact:true }).click()
        order = page.getByRole('dialog', { name:`Заказ товаров · ${primaryLocationName}`, exact:true })
        await addOrderProduct(page, order, 'Вода')
      } else {
        const detail = await openProduct(page, 'Вода', 'Space')
        await expect(detail.getByRole('button', { name:'Заказать товар', exact:true })).toHaveClass(/q-btn--outline/)
        await detail.getByRole('button', { name:'Заказать товар', exact:true }).click()
        order = page.getByRole('dialog', { name:'Заказ · Вода', exact:true })
      }
      const earliest = minute === 1080 ? 8 : 9
      await assertDeliverySelect(page, order, earliest)
      const quantity = order.getByLabel('Количество: Вода', { exact:true })
      await quantity.fill('2')
      const confirmName = path === 'карточка товара' ? 'Подтвердить заказ (10 KRD)' : 'Подтвердить заказ'
      const confirm = order.getByRole('button', { name:confirmName, exact:true })
      if (path === 'карточка товара') {
        await expect(order.getByTestId('single-product-order-total')).toHaveText('10 KRD')
        expect(await order.getByTestId('single-product-order-total').evaluate(element => !!element.closest('button'))).toBe(true)
        await expect(order.getByText(/^Итого:/)).toHaveCount(0)
      }
      await confirm.click()
      await expect(order).toHaveCount(0)
      const committed = await stored(page)
      expect(committed.location).toMatchObject({ cash:400, reserved:10 })
      expect(committed.location.orders).toHaveLength(1)
      expect(committed.location.orders[0]).toMatchObject({ arrivalDay:earliest, amount:10, lines:[{ productId:'water', quantity:2, unitPrice:5 }] })
      expect(committed.entries).toEqual(before.entries)
      expect(committed.locations.find((location:any) => location.id === 'location-2')).toEqual(before.locations.find((location:any) => location.id === 'location-2'))
      await expect(quantity).toHaveCount(0)
      await noPageOverflow(page)
      await page.reload()
      expect(await stored(page)).toEqual(committed)
    })
  }
}

test('селект добавления в таблице не удерживает выбор и исключает уже добавленные товары', async ({ page }) => {
  await setupProducts(page)
  const before = await stored(page)
  const products = await openProducts(page)
  const opener = products.getByRole('button', { name:'Заказать товары', exact:true })
  await opener.click()
  const order = page.getByRole('dialog', { name:`Заказ товаров · ${primaryLocationName}`, exact:true })
  await assertOrderTableContent(order)
  await addOrderProduct(page, order, 'Вода')
  await assertOrderTableContent(order)
  const adder = order.getByLabel('Товар для заказа', { exact:true })
  await adder.click()
  await expect(page.getByRole('option', { name:'Вода', exact:true })).toHaveCount(0)
  await page.getByRole('option', { name:'Сок', exact:true }).click()
  await expect(order.getByLabel('Количество: Сок', { exact:true })).toHaveValue('1')
  await expect(adder).toHaveCount(0)
  await expect(order.getByTestId('product-order-total')).toHaveText('13 KRD')
  await order.getByRole('button', { name:'Удалить: Вода', exact:true }).click()
  await expect(adder).toHaveValue('')
  await adder.click()
  await expect(page.getByRole('option', { name:'Вода', exact:true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(order).toHaveCount(0)
  await expect(opener).toBeFocused()
  expect(await stored(page)).toEqual(before)
})
