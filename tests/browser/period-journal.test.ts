import { expect, test, type Locator, type Page } from '@playwright/test'
import { applyAction } from '../../src/game-core/actions'
import { demoConfig, type GameConfig } from '../../src/game-core/game-config'
import { newGame, type GameState } from '../../src/game-core/game-state'
import { config as legacyConfig, seed, stored } from './audit-helpers'
import { selectQuasar } from './hud-helpers'

const config:GameConfig = {
  ...demoConfig, expenses:{ kiosk:[], store:[] },
  retail:{ ...demoConfig.retail!, customersPerDay:{ kiosk:0, store:0 }, time:{ ...demoConfig.retail!.time, dayRealSecondsPerHour:3600000, nightRealSecondsPerHour:3600000 } },
}
async function setup(page:Page, state:GameState, settings:GameConfig) {
  await page.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig = value }, settings)
  await page.goto('/')
  await expect(page.getByTestId('owner')).toHaveText('1000')
  await seed(page, state)
}
async function statistics(page:Page) {
  const launcher = page.getByRole('button', { name:'Статистика', exact:true })
  await launcher.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name:'Статистика', exact:true })
  await expect(dialog).toBeVisible()
  await expect.poll(() => dialog.evaluate(element => element.contains(document.activeElement))).toBe(true)
  return dialog
}
async function tab(dialog:Locator, name:'Итоги'|'Журнал'|'Прогноз') {
  const control = dialog.getByRole('tab', { name, exact:true })
  await control.click()
  await expect(control).toHaveAttribute('aria-selected', 'true')
  return dialog.getByRole('tabpanel', { name, exact:true })
}
async function noOverflow(page:Page) {
  expect(await page.evaluate(() => [document.documentElement.scrollWidth > innerWidth, document.documentElement.scrollHeight > innerHeight])).toEqual([false,false])
}

test('прежние товарные строки и периодные итоги доступны в единой статистике без потери расчётов', async ({ page }) => {
  // Retain the former exact economic scenario; setup does not depend on the
  // retired report launchers or the presentation of the legacy trade form.
  let state = applyAction(newGame(1000), { type:'open' }, legacyConfig)
  state = applyAction(state, { type:'transfer', direction:'in', amount:400 }, legacyConfig)
  state = applyAction(state, { type:'order', quantity:20, arrivalDay:1 }, legacyConfig)
  state = applyAction(state, { type:'next-day' }, legacyConfig)
  state = applyAction(state, { type:'start-trading' }, legacyConfig)
  state = applyAction(state, { type:'sell', quantity:10 }, legacyConfig)
  await setup(page, state, legacyConfig)
  const dialog = await statistics(page)
  await tab(dialog, 'Журнал')
  const journal = dialog.getByTestId('operation-journal')
  const operations = journal.locator('.evidence-table')
  await expect(operations.getByRole('row').filter({ hasText:'Продажа' })).toContainText('Чай')
  await expect(operations.getByRole('row').filter({ hasText:'Поставка' })).toContainText('Чай')
  await expect(operations.getByRole('row').filter({ hasText:'Пополнение' }).getByRole('cell').nth(5)).toHaveText('—')
  const totals = await tab(dialog, 'Итоги')
  await expect(totals.getByTestId('cash-in')).toHaveText('600 KRD')
  await expect(totals.getByTestId('cash-out')).toHaveText('100 KRD')
  await expect(totals.getByTestId('cash-change')).toHaveText('500 KRD')
  await expect(totals.getByTestId('opening-owner')).toHaveText('100 KRD')
  await totals.getByLabel('Период с дня').fill('1')
  await expect(totals.getByTestId('cash-in')).toHaveText('200 KRD')
  await expect(totals.getByTestId('cash-out')).toHaveText('100 KRD')
  await expect(totals.getByTestId('opening-owner')).toHaveText('0 KRD')
  await totals.getByLabel('Период с дня').fill('2')
  await totals.getByLabel('По день', { exact:true }).fill('2')
  await expect(totals.getByTestId('profit')).toHaveText('0 KRD')
  await expect(totals.getByTestId('cash-change')).toHaveText('0 KRD')
  await totals.getByLabel('Период с дня').fill('1')
  await totals.getByLabel('По день', { exact:true }).fill('0')
  await expect(dialog.locator('#statistics-period-error')).toHaveText('Конечный день должен быть не меньше начального. Исправьте данные, чтобы увидеть итоги.')
  await expect(totals.getByLabel('Период с дня')).toHaveAttribute('aria-invalid', 'true')
  await expect(totals.getByLabel('По день', { exact:true })).toHaveAttribute('aria-invalid', 'true')
  await expect(totals.getByTestId('profit')).toHaveCount(0)
  await expect(totals.getByTestId('cash-change')).toHaveCount(0)
  await expect(totals.getByRole('table', { name:'Товары за период', exact:true })).toHaveCount(0)
  await totals.getByLabel('По день', { exact:true }).fill('1')
  await expect(dialog.locator('#statistics-period-error')).toHaveCount(0)
  await expect(totals.getByLabel('Период с дня')).not.toHaveAttribute('aria-invalid', 'true')
  await expect(totals.getByLabel('По день', { exact:true })).not.toHaveAttribute('aria-invalid', 'true')
  await expect(totals.getByTestId('profit')).toHaveText('150 KRD')
  await expect(totals.getByTestId('cash-change')).toHaveText('100 KRD')
  await expect(totals.getByRole('table', { name:'Товары за период', exact:true })).toBeVisible()
  expect(await stored(page)).toEqual(state)
  await page.reload()
  const recovered = await statistics(page)
  await tab(recovered, 'Журнал')
  await expect(recovered.getByTestId('operation-journal').locator('.evidence-table').getByRole('row').filter({ hasText:'Продажа' })).toContainText('Чай')
  expect(await stored(page)).toEqual(state)
})

function twoPoints():GameState {
  let state = applyAction(newGame(1000, { initialMinute:510, randomSeed:1 }), { type:'open', name:'Речной' }, config)
  state = applyAction(state, { type:'transfer', direction:'in', amount:100 }, config)
  state = applyAction(state, { type:'order-products', lines:[{ productId:'water', quantity:4 }], arrivalDay:1 }, config)
  state = applyAction(state, { type:'advance-to', day:1, minute:540 }, config)
  state = applyAction(state, { type:'sell', productId:'water', quantity:2 }, config)
  state = applyAction(state, { type:'open', name:'Вокзальный' }, config)
  state = applyAction(state, { type:'transfer', direction:'in', amount:200 }, config)
  state = applyAction(state, { type:'order-products', lines:[{ productId:'juice', quantity:2 }], arrivalDay:2 }, config)
  state = applyAction(state, { type:'advance-to', day:2, minute:540 }, config)
  return applyAction(state, { type:'sell', productId:'juice', quantity:1 }, config)
}

// 720×450 is also the effective CSS viewport of a 1440×900 display at200%.
// It verifies compact layout, rather than claiming native browser zoom was set.
for (const viewport of [{ width:1440, height:900 }, { width:390, height:500 }, { width:568, height:320 }, { width:720, height:450 }]) {
  test(`статистика сети: дробные суммы, независимые фильтры и keyboard ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const state = twoPoints()
    await setup(page, state, config)
    const dialog = await statistics(page)
    const totals = dialog.getByRole('tabpanel', { name:'Итоги', exact:true })
    await expect(dialog.getByRole('tab', { name:'Итоги', exact:true })).toHaveAttribute('aria-selected', 'true')
    await expect(totals.getByLabel('Область итогов')).toHaveValue('Вокзальный')
    await expect(totals.getByTestId('revenue')).toHaveText('10.4 KRD')
    await expect(totals.getByTestId('cost')).toHaveText('8 KRD')
    await expect(totals.getByTestId('profit')).toHaveText('2.4 KRD')
    await selectQuasar(page, totals.getByLabel('Область итогов'), 'Все точки')
    await expect(totals.getByTestId('revenue')).toHaveText('23.4 KRD')
    await expect(totals.getByTestId('cost')).toHaveText('18 KRD')
    await expect(totals.getByTestId('profit')).toHaveText('5.4 KRD')
    await expect(totals.getByTestId('cash-in')).toHaveText('323.4 KRD')
    await expect(totals.getByTestId('cash-out')).toHaveText('36 KRD')
    await expect(totals.getByTestId('cash-change')).toHaveText('287.4 KRD')
    await selectQuasar(page, totals.getByLabel('Область итогов'), 'Речной')
    await expect(totals.getByTestId('profit')).toHaveText('3 KRD')
    expect(await stored(page)).toEqual(state)
    await expect(page.getByRole('combobox', { name:'Выбранная точка', exact:true })).toHaveValue(/Вокзальный/)

    // Arrow/Home/End navigation exercises Quasar's tab keyboard semantics;
    // Enter/Space commit selection without a pointer action.
    const totalTab = dialog.getByRole('tab', { name:'Итоги', exact:true })
    const journalTab = dialog.getByRole('tab', { name:'Журнал', exact:true })
    const forecastTab = dialog.getByRole('tab', { name:'Прогноз', exact:true })
    await totalTab.focus()
    await page.keyboard.press('ArrowRight')
    await expect(journalTab).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(journalTab).toHaveAttribute('aria-selected', 'true')
    const journal = dialog.getByTestId('operation-journal')
    await journal.getByLabel('Поиск товара').fill('Сок')
    await selectQuasar(page, journal.getByLabel('Точка', { exact:true }), 'Вокзальный')
    await selectQuasar(page, journal.getByLabel('Тип операции'), 'Продажа')
    await expect(journal.getByTestId('filtered-totals')).toHaveText('Найдено: 1 · Деньги: 10.4 KRD · Товар: -1')
    const operations=journal.getByRole('table',{name:'Журнал операций',exact:true})
    await expect(operations).toBeVisible()
    await expect(operations.getByRole('row').filter({hasText:'Продажа'}).getByRole('cell').nth(3)).toHaveText('10.4 KRD')
    await expect(operations.getByRole('row').filter({hasText:'Продажа'}).getByRole('cell').nth(4)).toHaveText('+10.4 KRD')
    await expect(journal.getByRole('table',{name:'Остатки и цены товаров',exact:true})).toBeVisible()
    await journal.getByLabel('Поиск товара').fill('нет совпадений')
    await expect(journal.getByTestId('filtered-totals')).toHaveText('Найдено: 0 · Деньги: 0 KRD · Товар: 0')
    await expect(journal).toContainText('Операций не найдено.')
    await expect(journal).toContainText('Товаров не найдено.')
    await journal.getByLabel('Поиск товара').fill('Сок')
    await expect(journal.getByRole('table',{name:'Журнал операций',exact:true})).toBeVisible()
    await expect(journal.getByRole('table',{name:'Остатки и цены товаров',exact:true})).toBeVisible()
    await expect(journal.getByTestId('filtered-totals')).toHaveText('Найдено: 1 · Деньги: 10.4 KRD · Товар: -1')
    await journalTab.focus()
    await page.keyboard.press('End')
    await expect(forecastTab).toBeFocused()
    await page.keyboard.press('Space')
    await expect(forecastTab).toHaveAttribute('aria-selected', 'true')
    const forecast = dialog.getByRole('tabpanel', { name:'Прогноз', exact:true })
    await expect(forecast).toContainText('Прогноз выбранной точки: Вокзальный')
    await expect(forecast.getByTestId('demand-current')).toBeVisible()
    await expect(forecast.getByRole('button', { name:'Сбросить прогноз', exact:true })).toBeVisible()
    await forecastTab.focus()
    await page.keyboard.press('Home')
    await expect(totalTab).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(totalTab).toHaveAttribute('aria-selected', 'true')
    await expect(totals.getByTestId('profit')).toHaveText('3 KRD')
    await expect(totals.getByLabel('Область итогов')).toHaveValue('Речной')
    await page.keyboard.press('Tab')
    await expect.poll(() => dialog.evaluate(element => element.contains(document.activeElement))).toBe(true)
    await noOverflow(page)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(page.getByRole('button', { name:'Статистика', exact:true })).toBeFocused()
    expect(await stored(page)).toEqual(state)

    const summaryButton = page.getByRole('button', { name:'Сводка точки Вокзальный', exact:true })
    await summaryButton.focus()
    await page.keyboard.press('Enter')
    const summary = page.getByRole('dialog', { name:'Вокзальный', exact:true })
    await expect(summary.getByRole('heading', { name:'Сейчас', exact:true })).toBeVisible()
    await expect(summary).toContainText('194.4 KRD')
    await expect(summary).toContainText('Остаток: 1 · В пути: 0')
    await summary.getByRole('heading', { name:'Уровень и развитие', exact:true }).scrollIntoViewIfNeeded()
    await expect(summary.getByRole('heading', { name:'Уровень и развитие', exact:true })).toBeVisible()
    await summary.getByRole('button', { name:'Товары и наценки', exact:true }).scrollIntoViewIfNeeded()
    await expect(summary.getByRole('button', { name:'Товары и наценки', exact:true })).toBeVisible()
    await noOverflow(page)
    await page.keyboard.press('Escape')
    await expect(summaryButton).toBeFocused()
    expect(await stored(page)).toEqual(state)
    await page.reload()
    const restored = await statistics(page)
    await expect(restored.getByLabel('Область итогов')).toHaveValue('Вокзальный')
    await expect(restored.getByTestId('profit')).toHaveText('2.4 KRD')
    expect(await stored(page)).toEqual(state)
  })
}

for (const viewport of [{width:1440,height:900},{width:390,height:500},{width:568,height:320}]) {
  test(`полный дробный журнал: 10000 записей, комбинированные фильтры и восстановление ${viewport.width}×${viewport.height}`,async({page})=>{
    await page.setViewportSize(viewport)
    let state=applyAction(newGame(1000),{type:'open',name:'Речной'},config)
    const firstId=state.selectedLocationId!
    state=applyAction(state,{type:'open',name:'Вокзальный'},config)
    const secondId=state.selectedLocationId!
    state.entries=Array.from({length:10000},(_,i)=>({
      id:`${String(i+1).padStart(12,'0')}-00000000`,locationId:i%3===0?secondId:firstId,
      day:i%4,kind:i%2?'Продажа':'Пополнение',amount:i%2?.1:.2,
      cashDelta:i%2?.1:.2,stockDelta:i%2?-1:0,quantity:i%2?1:0,
      ...(i%2?{productId:'water',product:'Вода'}:{}),detail:`marker-${i}`,
    }))
    await setup(page,state,config)
    const dialog=await statistics(page)
    await tab(dialog,'Журнал')
    const journal=dialog.getByTestId('operation-journal')
    const table=journal.getByRole('table',{name:'Журнал операций',exact:true})
    const scroll=journal.locator('.evidence-table .q-table__middle')
    await expect(journal.getByTestId('filtered-totals')).toHaveText('Найдено: 10000 · Деньги: 1500 KRD · Товар: -5000')
    expect(await table.getByRole('row').count()).toBeLessThan(100)
    // Initial QVirtualScroll sizing can settle after the panel becomes visible.
    // Keep scrolling its real window until the oldest actual row is reachable.
    await expect.poll(async()=>{
      await scroll.evaluate(element=>{element.scrollTop=element.scrollHeight})
      return table.getByRole('row').filter({hasText:'marker-0'}).isVisible()
    },{intervals:[50,100]}).toBe(true)
    await expect(table.getByRole('row').filter({hasText:'marker-0'})).toBeVisible()
    await selectQuasar(page,journal.getByLabel('Точка',{exact:true}),'Речной')
    await selectQuasar(page,journal.getByLabel('Тип операции'),'Продажа')
    await journal.getByLabel('Игровой день',{exact:true}).fill('1')
    // Independent integer-tenths oracle over the complete fixture, never the
    // virtual DOM window or production query/format helpers.
    const matching=state.entries.filter(entry=>entry.locationId===firstId&&entry.kind==='Продажа'&&entry.day===1)
    const cashText=`${Math.floor(matching.length/10)}${matching.length%10?`.${matching.length%10}`:''}`
    await expect(journal.getByTestId('filtered-totals')).toHaveText(`Найдено: ${matching.length} · Деньги: ${cashText} KRD · Товар: -${matching.length}`)
    const last=matching[matching.length-1]!
    await journal.getByLabel('Поиск товара').fill(last.detail)
    await expect(journal.getByTestId('filtered-totals')).toHaveText('Найдено: 1 · Деньги: 0.1 KRD · Товар: -1')
    await expect(table.getByRole('row').filter({hasText:last.detail}).getByRole('cell').nth(3)).toHaveText('0.1 KRD')
    await journal.getByLabel('Поиск товара').fill('нет совпадений')
    await expect(journal.getByTestId('filtered-totals')).toHaveText('Найдено: 0 · Деньги: 0 KRD · Товар: 0')
    await expect(journal).toContainText('Операций не найдено.')
    await journal.getByLabel('Поиск товара').fill(last.detail)
    await expect(journal.getByRole('table',{name:'Журнал операций',exact:true})).toBeVisible()
    expect(await stored(page)).toEqual(state)
    await noOverflow(page)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button',{name:'Статистика',exact:true})).toBeFocused()
    await page.reload()
    const restored=await statistics(page)
    await tab(restored,'Журнал')
    await expect(restored.getByTestId('filtered-totals')).toHaveText('Найдено: 10000 · Деньги: 1500 KRD · Товар: -5000')
    expect(await stored(page)).toEqual(state)
  })
}

test('переполнение отдельного итога не скрывает допустимую историю и восстанавливается после фильтра',async({page})=>{
  const maximum=Number.MAX_SAFE_INTEGER
  const settings={...legacyConfig,openingCost:0}
  let state=applyAction(newGame(maximum),{type:'open',name:'Большая касса'},settings)
  for(const direction of ['in','out','in'] as const)state=applyAction(state,{type:'transfer',direction,amount:maximum},settings)
  await setup(page,state,settings)
  const dialog=await statistics(page)
  await tab(dialog,'Журнал')
  const journal=dialog.getByTestId('operation-journal')
  const table=journal.getByRole('table',{name:'Журнал операций',exact:true})
  await expect(journal.getByTestId('filtered-totals')).toHaveText(`Найдено: 4 · Деньги: ${maximum} KRD · Товар: 0`)
  await expect(journal.getByTestId('journal-totals-error')).toContainText('Сумма значений операций')
  await expect(table.getByRole('row')).toHaveCount(5)
  await selectQuasar(page,journal.getByLabel('Тип операции'),'Пополнение')
  await expect(journal.getByTestId('filtered-totals')).toHaveText('Найдено: 2 · Деньги: Недоступно · Товар: 0')
  await expect(journal.getByTestId('journal-totals-error')).toContainText('Изменение денег')
  await expect(table.getByRole('row')).toHaveCount(3)
  await expect(table.getByRole('row').nth(1).getByRole('cell').nth(3)).toHaveText(`${maximum} KRD`)
  await selectQuasar(page,journal.getByLabel('Тип операции'),'Вывод')
  await expect(journal.getByTestId('filtered-totals')).toHaveText(`Найдено: 1 · Деньги: -${maximum} KRD · Товар: 0`)
  await expect(journal.getByTestId('journal-totals-error')).toHaveCount(0)
  await expect(table.getByRole('row')).toHaveCount(2)
  expect(await stored(page)).toEqual(state)
  await noOverflow(page)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button',{name:'Статистика',exact:true})).toBeFocused()
  await page.reload()
  const restored=await statistics(page)
  await tab(restored,'Журнал')
  await expect(restored.getByTestId('filtered-totals')).toHaveText(`Найдено: 4 · Деньги: ${maximum} KRD · Товар: 0`)
  await expect(restored.getByRole('table',{name:'Журнал операций',exact:true})).toBeVisible()
  expect(await stored(page)).toEqual(state)
})
