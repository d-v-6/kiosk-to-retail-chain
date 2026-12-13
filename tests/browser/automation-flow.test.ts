import { expect, test, type Locator, type Page } from '@playwright/test'
import { applyAction } from '../../src/game-core/actions'
import { type GameConfig } from '../../src/game-core/game-config'
import { contractDemoConfig as demoConfig } from '../fixtures/retail-contract-config'
import { newGame, type GameState } from '../../src/game-core/game-state'
import { config as legacyConfig, instrumentStorage, seed, stored } from './audit-helpers'
import { closeHud, openHud, selectQuasar } from './hud-helpers'

const config:GameConfig = {
  ...demoConfig, expenses:{ kiosk:[], store:[] },
  retail:{ ...demoConfig.retail!, customersPerDay:{ kiosk:0, store:0 }, time:{ ...demoConfig.retail!.time, dayRealSecondsPerHour:3600000, nightRealSecondsPerHour:3600000 } },
}
async function setup(page:Page, settings = config, snapshot?:GameState) {
  await page.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig = value }, settings)
  await page.goto('/')
  await expect(page.getByTestId('owner')).toHaveText('1000')
  let state = snapshot ?? applyAction(newGame(1000, settings.retail ? { initialMinute:510, randomSeed:settings.retail.randomSeed } : undefined), { type:'open' }, settings)
  if (!snapshot) state = applyAction(state, { type:'transfer', direction:'in', amount:400 }, settings)
  await seed(page, state)
  return state
}
async function automation(page:Page, legacy = false) {
  await closeHud(page)
  if (!legacy) {
    await expect(page.getByTestId('scene-actions').getByRole('button', { name:'Автозаказ', exact:true })).toHaveCount(0)
    await page.getByRole('button', { name:'Товары', exact:true }).click()
    await expect(page.getByRole('dialog', { name:'Товары · Точка 1', exact:true })).toBeVisible()
  }
  const launcher = page.getByRole('button', { name:legacy ? 'Автозаказ' : 'Настроить автозаказ', exact:true })
  await launcher.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name:'Автозаказ · Точка 1', exact:true })
  await expect(dialog).toBeVisible()
  await expect.poll(() => dialog.evaluate(element => element.contains(document.activeElement))).toBe(true)
  await expect(dialog.getByRole('button', { name:'Создать поток покупок' })).toHaveCount(0)
  await expect(dialog.getByLabel('Покупателей в день')).toHaveCount(0)
  return dialog
}
function rulesTable(list:Locator) {
  return list.getByRole('table', { name:'Правила пополнения', exact:true }).locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," q-table__container ")][1]')
}
async function tableContract(list:Locator, empty:boolean) {
  const table = rulesTable(list)
  await expect(table.locator('.q-table__top .q-table__title')).toHaveText('Правила пополнения')
  await expect(table.getByRole('columnheader')).toHaveText(['Товар','Активно','Время проверки','Минимальный прогнозируемый запас','Количество заказа',''])
  const add = table.getByRole('button', { name:'Добавить правило', exact:true })
  await expect(add).toHaveCount(1)
  await expect(add).toBeVisible()
  await expect(add).toHaveClass(/q-btn--dense/)
  await expect(add.locator('.q-icon')).toBeVisible()
  await expect(table.locator('.q-table__bottom').getByRole('button', { name:'Добавить правило', exact:true })).toHaveCount(1)
  // QTable uses q-table__control for its standard title too. Only the custom
  // Add action belongs in the bottom layer: no page-size select or pager buttons.
  await expect(table.locator('.q-table__bottom').getByRole('combobox')).toHaveCount(0)
  await expect(table.locator('.q-table__bottom').getByRole('button')).toHaveCount(1)
  await expect(table.locator('.q-table__bottom')).not.toContainText(/Строк на странице|из \d+|из:/)
  const [tableBox, addBox] = await Promise.all([table.boundingBox(), add.boundingBox()])
  expect(tableBox).not.toBeNull(); expect(addBox).not.toBeNull()
  expect(addBox!.x - tableBox!.x).toBeLessThanOrEqual(24)
  if (empty) await expect(table).toContainText('Правил пока нет.')
  const journal = list.getByRole('table', { name:'Журнал заказов', exact:true }).locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," q-table__container ")][1]')
  await expect(journal.locator('.q-table__top .q-table__title')).toHaveText('Журнал заказов')
  expect(await journal.evaluate(element => {
    let previous = element.previousElementSibling
    while (previous && !previous.getBoundingClientRect().height) previous = previous.previousElementSibling
    return previous?.classList.contains('q-separator') ?? false
  })).toBe(false)
  return add
}
async function noOverflow(page:Page) {
  expect(await page.evaluate(() => [document.documentElement.scrollWidth > innerWidth, document.documentElement.scrollHeight > innerHeight])).toEqual([false,false])
}

for (const viewport of [{ width:1440, height:900 }, { width:390, height:500 }, { width:568, height:320 }]) {
  test(`отдельное правило: форма, active без confirm, удаление и reload ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const before = await setup(page)
    const list = await automation(page)
    const add = await tableContract(list, true)
    await expect(list.getByText('Правил пока нет.', { exact:true })).toBeVisible()
    await add.click()
    const form = page.getByRole('dialog', { name:'Новое правило автозаказа', exact:true })
    await selectQuasar(page, form.getByLabel('Товар', { exact:true }), 'Вода')
    await form.getByLabel('Время проверки', { exact:true }).fill('10:15')
    await form.getByLabel('Минимальный прогнозируемый запас', { exact:true }).fill('12')
    await form.getByLabel('Количество заказа', { exact:true }).fill('7')
    await form.getByRole('button', { name:'Закрыть', exact:true }).click()
    await expect(form).toHaveCount(0)
    await expect(add).toBeFocused()
    expect(await stored(page)).toEqual(before)
    await add.click()
    await selectQuasar(page, form.getByLabel('Товар', { exact:true }), 'Вода')
    await form.getByLabel('Время проверки', { exact:true }).fill('10:15')
    await form.getByLabel('Минимальный прогнозируемый запас', { exact:true }).fill('12')
    await form.getByLabel('Количество заказа', { exact:true }).fill('7')
    await form.getByRole('button', { name:'Добавить правило', exact:true }).click()
    await expect(form).toHaveCount(0)
    await expect(add).toBeFocused()
    await tableContract(list, false)
    const active = list.getByRole('switch', { name:'Автозаказ: Вода', exact:true })
    await expect(active).toBeChecked()
    const created = await stored(page)
    expect(created.location.replenishmentRules).toHaveLength(1)
    const rule = created.location.replenishmentRules[0]
    expect(rule).toMatchObject({ locationId:'location-1', productId:'water', hour:10.25, minimum:12, quantity:7, active:true, lastCheckedDay:null })
    expect(typeof rule.id).toBe('string')
    await active.click()
    await expect(active).not.toBeChecked()
    await expect(page.getByRole('dialog')).toHaveCount(2)
    await expect(list).toBeVisible()
    await expect.poll(async () => (await stored(page)).location.replenishmentRules[0].active).toBe(false)
    await page.reload()
    const restored = await automation(page)
    await tableContract(restored, false)
    await expect(restored.getByRole('switch', { name:'Автозаказ: Вода', exact:true })).not.toBeChecked()
    const remove = restored.getByRole('button', { name:'Удалить правило: Вода', exact:true })
    await remove.click()
    const confirmation = page.getByRole('dialog', { name:'Удалить правило автозаказа?', exact:true })
    await expect(confirmation).toContainText('Вода · Точка 1')
    const priorDelete = await stored(page)
    await confirmation.getByRole('button', { name:'Отмена', exact:true }).click()
    expect(await stored(page)).toEqual(priorDelete)
    await expect(remove).toBeFocused()
    await remove.click()
    await confirmation.getByRole('button', { name:'Удалить', exact:true }).click()
    await expect(confirmation).toHaveCount(0)
    await expect(restored).toBeVisible()
    await expect(restored.getByText('Правил пока нет.', { exact:true })).toBeVisible()
    const restoredAdd = await tableContract(restored, true)
    await expect(restoredAdd).toBeFocused()
    const removed = await stored(page)
    expect(removed.location.replenishmentRules).toEqual([])
    expect(removed.location.orders).toEqual(before.location!.orders)
    expect(removed.entries).toEqual(before.entries)
    expect(removed.location.reserved).toBe(before.location!.reserved)
    await noOverflow(page)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name:'Автозаказ · Точка 1', exact:true })).toHaveCount(0)
    await expect(page.getByRole('button', { name:'Настроить автозаказ', exact:true })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('button', { name:'Товары', exact:true })).toBeFocused()
    await page.reload()
    await automation(page)
    expect((await stored(page)).location.replenishmentRules).toEqual([])
  })
}

test('ошибка создания/active/удаления сохраняет ввод и commit, повтор восстанавливается', async ({ page }) => {
  await instrumentStorage(page)
  await setup(page)
  const list = await automation(page)
  await tableContract(list, true)
  await list.getByRole('button', { name:'Добавить правило', exact:true }).click()
  const form = page.getByRole('dialog', { name:'Новое правило автозаказа', exact:true })
  await selectQuasar(page, form.getByLabel('Товар', { exact:true }), 'Сок')
  await form.getByLabel('Время проверки', { exact:true }).fill('11:30')
  await form.getByLabel('Минимальный прогнозируемый запас', { exact:true }).fill('8')
  await form.getByLabel('Количество заказа', { exact:true }).fill('4')
  const before = await stored(page)
  await page.evaluate(() => { (window as any).__storageFault = true })
  await form.getByRole('button', { name:'Добавить правило', exact:true }).click()
  await expect(form).toContainText(/Test write failure|сохран|запис/i)
  await expect(form.getByLabel('Количество заказа', { exact:true })).toHaveValue('4')
  await expect(form.getByLabel('Время проверки', { exact:true })).toHaveValue('11:30')
  expect(await stored(page)).toEqual(before)
  await page.evaluate(() => { (window as any).__storageFault = false })
  await form.getByRole('button', { name:'Добавить правило', exact:true }).click()
  await expect(form).toHaveCount(0)
  const active = list.getByRole('switch', { name:'Автозаказ: Сок', exact:true })
  const committed = await stored(page)
  await page.evaluate(() => { (window as any).__storageFault = true })
  await active.click()
  await expect(list).toContainText(/Test write failure|сохран|запис/i)
  await expect(active).toBeChecked()
  expect(await stored(page)).toEqual(committed)
  await page.evaluate(() => { (window as any).__storageFault = false })
  await active.click()
  await expect(active).not.toBeChecked()
  const disabled = await stored(page)
  await list.getByRole('button', { name:'Удалить правило: Сок', exact:true }).click()
  const confirmation = page.getByRole('dialog', { name:'Удалить правило автозаказа?', exact:true })
  await page.evaluate(() => { (window as any).__storageFault = true })
  await confirmation.getByRole('button', { name:'Удалить', exact:true }).click()
  await expect(confirmation).toContainText(/Test write failure|сохран|запис/i)
  expect(await stored(page)).toEqual(disabled)
  await page.evaluate(() => { (window as any).__storageFault = false })
  await confirmation.getByRole('button', { name:'Удалить', exact:true }).click()
  await expect(confirmation).toHaveCount(0)
  expect((await stored(page)).location.replenishmentRules).toEqual([])
})

test('legacy динамика и evidence сохраняют экономику, фильтр полного журнала и reload', async ({ page }) => {
  // The retired user-facing simulate form is not an economic oracle: prepare
  // its exact former scenario using the retained internal operation instead.
  let state = applyAction(newGame(1000), { type:'open' }, legacyConfig)
  state = applyAction(state, { type:'transfer', direction:'in', amount:400 }, legacyConfig)
  state = applyAction(state, { type:'order', quantity:20, arrivalDay:1 }, legacyConfig)
  state = applyAction(state, { type:'next-day' }, legacyConfig)
  state = applyAction(state, { type:'configure-auto', enabled:true, hour:10, minimum:40 }, legacyConfig)
  state = applyAction(state, { type:'simulate', days:3, customers:10 }, legacyConfig)
  expect(state.location!.orders.map(order => [order.source,order.quantity,order.amount,order.arrivalDay,order.status])).toEqual([
    ['manual',20,100,1,'delivered'], ['auto',25,125,2,'delivered'], ['auto',10,50,3,'delivered'], ['auto',12,60,4,'delivered'],
  ])
  expect(state.location!.cash).toBe(665)
  expect(state.location!.reserved).toBe(0)
  expect(state.location!.lots.reduce((sum,lot) => sum + lot.quantity, 0)).toBe(37)
  await setup(page, legacyConfig, state)
  const list = await automation(page, true)
  await expect(list.getByText('Старое динамическое правило', { exact:true })).toBeVisible()
  await expect(list.getByText('Рассчитывается автоматически', { exact:true })).toBeVisible()
  const journal = list.getByRole('table', { name:'Журнал заказов', exact:true }).locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," q-table__container ")][1]')
  await expect(journal.locator('.q-table__top .q-table__title')).toHaveText('Журнал заказов')
  expect(await journal.evaluate(element => element.previousElementSibling?.classList.contains('q-separator') ?? false)).toBe(false)
  await expect(list.getByRole('cell', { name:'Автозаказ', exact:true })).toHaveCount(3)
  await expect(list).toContainText('стартовый прогноз')
  expect((await stored(page)).location.orders).toEqual(state.location!.orders)
  await openHud(page, 'Журнал')
  await page.getByLabel('Поиск операций').fill('Чай')
  await selectQuasar(page, page.getByRole('combobox', { name:/^Точка/ }), 'location-1')
  await selectQuasar(page, page.getByLabel('Тип операции'), { label:'Продажа' })
  await expect(page.getByTestId('filtered-totals')).toContainText('Операций: 30')
  await expect(page.getByTestId('filtered-totals')).toContainText(/Изменение кассы: \+600/)
  const table = page.getByTestId('operation-journal').locator('.evidence-table')
  await table.locator('.q-table__middle').evaluate(element => { element.scrollTop = element.scrollHeight })
  await expect(table.locator('tbody tr').filter({ has:page.getByRole('cell', { name:'1', exact:true }) }).last()).toBeVisible()
  await page.reload()
  await automation(page, true)
  const reloaded = await stored(page)
  expect(reloaded.location).toEqual(state.location)
  expect(reloaded.entries).toEqual(state.entries)
})
