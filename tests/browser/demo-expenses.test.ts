import { cashDialog } from './hud-helpers'
import {openInitialLocation} from './hud-helpers'
import { expect, test, type Page } from '@playwright/test'
import { demoConfig, type GameConfig } from '../../src/game-core/game-config'
import { instrumentStorage, stored } from './audit-helpers'
import { openHud } from './hud-helpers'

// Keep the demo expense rules and random amounts. Slow only the live clock so
// assertions about a confirmed day's journal cannot race the next timer tick.
const config:GameConfig = {
  ...demoConfig,
  retail:{
    ...demoConfig.retail!,
    time:{ ...demoConfig.retail!.time, dayRealSecondsPerHour:3600000, nightRealSecondsPerHour:3600000 },
  },
}

async function openFundedDemo(page:Page) {
  await page.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig = value }, config)
  await page.goto('/')
  await openInitialLocation(page)
  await page.getByRole('navigation', { name:'Действия магазина' }).getByRole('button', { name:'Касса', exact:true }).click()
  const cash = cashDialog(page)
  await cash.getByRole('button', { name:'Пополнить кассу', exact:true }).click()
  const transfer = page.getByRole('dialog', { name:'Пополнить кассу', exact:true })
  await transfer.getByLabel('Сумма перевода').fill('400')
  await transfer.getByRole('button', { name:'Пополнить кассу', exact:true }).click()
  await expect(cash.getByTestId('cash-dialog-total')).toHaveText('400 KRD')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

async function openAdvance(page:Page) {
  await page.getByTestId('game-clock').click()
  const dialog = page.getByRole('dialog', { name:'Перемотка времени', exact:true })
  const slider=dialog.getByRole('slider',{name:'Время перемотки',exact:true})
  await expect(slider).toBeVisible()
  await slider.focus()
  await page.keyboard.press('End')
  await expect(dialog.getByTestId('time-advance-target')).toContainText('08:30')
  return dialog
}

async function expectClock(page:Page, day:number) {
  const clock = page.getByTestId('store-scene').getByTestId('game-clock')
  await expect(clock).toHaveAccessibleName(`День ${day} · 08:30. Перемотать время`)
  await expect(clock.getByText(`День ${day}`, { exact:true })).toBeVisible()
  await expect(clock.getByText('08:30', { exact:true })).toBeVisible()
}

function expenseRows(state:any) {
  return state.entries.filter((entry:any) => entry.kind === 'Начисление' || entry.kind === 'Оплата расхода')
}

test('случайные расходы демо видны в журнале и сохраняются после перезагрузки', async ({ page }) => {
  await openFundedDemo(page)
  const advance = await openAdvance(page)
  await advance.getByRole('button', { name:/^Перемотать время:/ }).click()
  await expect(advance).toHaveCount(0)
  await expectClock(page, 1)
  const after = await stored(page)
  const rows = expenseRows(after)
  expect(rows.map((entry:any) => entry.kind)).toEqual(['Начисление', 'Оплата расхода'])
  const amount = rows[0].amount
  expect(Number.isInteger(amount)).toBe(true)
  expect(amount).toBeGreaterThanOrEqual(33)
  expect(amount).toBeLessThanOrEqual(37)
  expect(rows[1].amount).toBe(amount)
  expect(rows.map((entry:any) => entry.cashDelta)).toEqual([0, -amount])
  expect(after.location.cash).toBe(400 - amount)
  expect(after.location.accruals).toHaveLength(1)
  expect(after.location.accruals[0].paid).toBe(true)
  await expect(page.getByTestId('cash-scene-available')).toHaveText(`${400 - amount} KRD`)

  await openHud(page, 'Журнал')
  const journal = page.getByTestId('operation-journal')
  await expect(journal.getByRole('cell', { name:'Начисление', exact:true })).toBeVisible()
  await expect(journal.getByRole('cell', { name:'Оплата расхода', exact:true })).toBeVisible()
  const before = await journal.locator('tbody tr').allTextContents()
  await page.reload()
  await expect(page.getByTestId('cash-scene-available')).toHaveText(`${400 - amount} KRD`)
  expect(await stored(page)).toEqual(after)
  await openHud(page, 'Журнал')
  expect(await journal.locator('tbody tr').allTextContents()).toEqual(before)
})

test('отказ сохранения расходов не меняет кассу и журнал; повтор записывает расход один раз', async ({ page }) => {
  await instrumentStorage(page)
  await openFundedDemo(page)
  const before = await stored(page)
  const advance = await openAdvance(page)
  await page.evaluate(() => { (window as Window & { __storageFault?:boolean }).__storageFault = true })
  await advance.getByRole('button', { name:/^Перемотать время:/ }).click()
  await expect(advance.getByRole('alert')).toContainText('Не удалось сохранить игру')
  expect(await stored(page)).toEqual(before)
  await expect(page.getByTestId('cash-scene-available')).toHaveText('400 KRD')
  await expectClock(page, 0)
  await page.evaluate(() => { (window as Window & { __storageFault?:boolean }).__storageFault = false })
  await advance.getByRole('button', { name:/^Перемотать время:/ }).click()
  await expect(advance).toHaveCount(0)
  const after = await stored(page)
  const rows = expenseRows(after)
  expect(rows.map((entry:any) => entry.kind)).toEqual(['Начисление', 'Оплата расхода'])
  expect(after.location.cash).toBe(400 - rows[0].amount)
  await page.reload()
  expect(expenseRows(await stored(page))).toEqual(rows)
})
