import { expect, test, type Page } from '@playwright/test'
import { config, instrumentStorage, stored } from './audit-helpers'
import { openHud, closeHud } from './hud-helpers'

async function setup(page: Page) {
  await page.addInitScript(value => { (window as Window & { __retailTestConfig?: unknown }).__retailTestConfig = value }, config)
  await page.goto('/')
  await expect(page.getByTestId('owner')).toHaveText('1000')
}
const openingDialog = (page: Page) => page.getByRole('dialog', { name: /Откры/ })
async function fillOpening(page: Page, name: string) {
  const dialog = openingDialog(page)
  await expect(dialog).toBeVisible()
  await expect.poll(() => dialog.evaluate(element => element.contains(document.activeElement))).toBe(true)
  await dialog.getByRole('textbox', { name: /Имя точки|Название точки/ }).fill(name)
  await expect(dialog.getByRole('button', { name: /Открыть.*100/ })).toBeVisible()
  return dialog
}
async function firstLocation(page: Page, name: string) {
  await page.getByRole('button', { name: 'Открыть ларёк', exact: true }).click()
  const dialog = await fillOpening(page, name)
  await dialog.getByRole('button', { name: /Открыть.*100/ }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('store-scene')).toHaveAttribute('aria-label', `Сцена: ${name}`)
}
async function selectLocation(page: Page, name: string) {
  await page.getByLabel('Выбранная точка', { exact: true }).click()
  await page.getByRole('option').filter({ hasText: name }).click()
  await expect(page.getByTestId('store-scene')).toHaveAttribute('aria-label', `Сцена: ${name}`)
}
async function nextOpening(page: Page) {
  await page.getByLabel('Выбранная точка', { exact: true }).click()
  const options = page.getByRole('option')
  await expect(options.first()).toContainText(/Открыть/)
  await options.first().click()
}
async function summary(page: Page, name: string) {
  await closeHud(page)
  await page.getByRole('button', { name: new RegExp(`Сводка.*${name}|${name}.*Сводка`) }).click()
  const dialog = page.getByRole('dialog', { name, exact: true })
  await expect(dialog).toBeVisible()
  return dialog
}
const sceneColors = (page: Page) => page.getByTestId('scene-selected-building').evaluate(element => Array.from(element.querySelectorAll('path, rect, ellipse'), node => getComputedStyle(node).fill))
async function noPageOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight && document.body.scrollWidth <= innerWidth && document.body.scrollHeight <= innerHeight && scrollX === 0 && scrollY === 0)).toBe(true)
}

test('открытие второй именованной точки сохраняет торговлю, улучшение и независимые кассы', async ({ page }) => {
  await setup(page)
  await firstLocation(page, 'Север')
  await openHud(page, 'Торговля')
  await page.getByRole('button', { name: 'Пополнить кассу', exact: true }).click()
  await openHud(page, 'Торговля')
  await page.getByRole('button', { name: 'Подтвердить заказ', exact: true }).click()
  await openHud(page, 'Торговля')
  await page.getByRole('button', { name: 'Перейти к следующему дню', exact: true }).click()
  await openHud(page, 'Торговля')
  await page.getByRole('button', { name: 'Начать торговый день', exact: true }).click()
  await openHud(page, 'Торговля')
  await page.getByRole('button', { name: 'Продать', exact: true }).click()
  await closeHud(page)
  const growth = await summary(page, 'Север')
  await growth.getByRole('button', { name: /Улучшить до магазина/ }).click()
  await expect(page.getByTestId('cash')).toHaveText('300')
  await closeHud(page)
  const first = (await stored(page)).location
  await nextOpening(page)
  const dialog = await fillOpening(page, 'Юг')
  await dialog.getByRole('button', { name: /Открыть.*100/ }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('cash')).toHaveText('0')
  const second = await stored(page)
  expect(second.locations).toHaveLength(2)
  expect(second.location).toMatchObject({ name: 'Юг', cash: 0, reserved: 0 })
  expect(second.locations.find((location: { id: string }) => location.id === first.id)).toEqual(first)
  expect(second.location.palette).toBeTruthy()
  expect(second.location.palette).not.toEqual(first.palette)
  await page.reload()
  await expect(page.getByTestId('cash')).toHaveText('0')
  await selectLocation(page, 'Север')
  await expect(page.getByTestId('cash')).toHaveText('300')
  await expect(page.getByTestId('stock')).toHaveText('10')
  const restored = await stored(page)
  expect(restored.location).toEqual(first)
  expect(restored.owner).toBe(400)
  expect(restored.entries.filter((entry: { kind: string }) => entry.kind === 'Открытие')).toHaveLength(2)
  await openHud(page, 'Итоги')
  await expect(page.getByTestId('profit')).toHaveText('150 KRD')
})

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 568, height: 320 }]) {
  test(`единое подтверждение открытия, отмена и возврат фокуса ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await setup(page)
    const empty = await stored(page)
    await expect(page.getByLabel('Выбранная точка', { exact: true })).toBeVisible()
    const launcher = page.getByRole('button', { name: 'Открыть ларёк', exact: true })
    await launcher.focus()
    await page.keyboard.press('Enter')
    let dialog = await fillOpening(page, 'Не сохранять')
    expect(await stored(page)).toEqual(empty)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(launcher).toBeFocused()
    expect(await stored(page)).toEqual(empty)
    await firstLocation(page, 'Север')
    const first = await stored(page)
    expect(first.owner).toBe(900)
    await nextOpening(page)
    dialog = await fillOpening(page, 'Юг')
    expect(await stored(page)).toEqual(first)
    await dialog.getByRole('button', { name: /Отмена/ }).click()
    await expect(dialog).toHaveCount(0)
    expect(await stored(page)).toEqual(first)
    await noPageOverflow(page)
  })
}

test('ошибка записи открытия сохраняет имя и деньги, повторная попытка создаёт ровно одну точку', async ({ page }) => {
  await instrumentStorage(page)
  await setup(page)
  const before = await stored(page)
  await page.getByRole('button', { name: 'Открыть ларёк', exact: true }).click()
  const dialog = await fillOpening(page, 'Имя после ошибки')
  await page.evaluate(() => { (window as Window & { __storageFault?: boolean }).__storageFault = true })
  await dialog.getByRole('button', { name: /Открыть.*100/ }).click()
  await expect(dialog.getByRole('alert')).toContainText('Не удалось сохранить')
  await expect(dialog.getByRole('textbox', { name: /Имя точки|Название точки/ })).toHaveValue('Имя после ошибки')
  expect(await stored(page)).toEqual(before)
  await expect(page.getByTestId('owner')).toHaveText('1000')
  await page.evaluate(() => { (window as Window & { __storageFault?: boolean }).__storageFault = false })
  await dialog.getByRole('button', { name: /Открыть.*100/ }).click()
  await expect(dialog).toHaveCount(0)
  const saved = await stored(page)
  expect(saved.owner).toBe(900)
  expect(saved.locations).toHaveLength(1)
  expect(saved.location.name).toBe('Имя после ошибки')
  expect(saved.entries.filter((entry: { kind: string }) => entry.kind === 'Открытие')).toHaveLength(1)
  await page.reload()
  await expect(page.getByTestId('store-scene')).toHaveAttribute('aria-label', 'Сцена: Имя после ошибки')
  expect(await stored(page)).toEqual(saved)
})

test('выбранная сцена имеет устойчивую отличимую палитру после переключения и reload', async ({ page }) => {
  await setup(page)
  await firstLocation(page, 'Север')
  const first = (await stored(page)).location
  const firstColors = await sceneColors(page)
  await nextOpening(page)
  const dialog = await fillOpening(page, 'Юг')
  await dialog.getByRole('button', { name: /Открыть.*100/ }).click()
  await expect(dialog).toHaveCount(0)
  const second = (await stored(page)).location
  const secondColors = await sceneColors(page)
  expect(secondColors).not.toEqual(firstColors)
  await expect(page.locator('[data-scene-layer="locations"] [data-location-id]')).toHaveCount(1)
  await expect(page.getByTestId('scene-selected-building')).toHaveAttribute('data-location-id', second.id)
  await selectLocation(page, 'Север')
  expect(await sceneColors(page)).toEqual(firstColors)
  expect((await stored(page)).location.palette).toEqual(first.palette)
  await page.reload()
  await expect(page.getByTestId('store-scene')).toHaveAttribute('aria-label', 'Сцена: Север')
  expect(await sceneColors(page)).toEqual(firstColors)
  await selectLocation(page, 'Юг')
  expect(await sceneColors(page)).toEqual(secondColors)
  expect((await stored(page)).location.palette).toEqual(second.palette)
})
