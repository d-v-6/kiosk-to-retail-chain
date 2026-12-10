import { expect, test, type Page } from '@playwright/test'
import { applyAction } from '../../src/game-core/actions'
import { demoConfig, type GameConfig } from '../../src/game-core/game-config'
import { newGame } from '../../src/game-core/game-state'
import { instrumentStorage, seed, stored } from './audit-helpers'

const config:GameConfig = {
  ...demoConfig, expenses:{ kiosk:[], store:[] },
  retail:{ ...demoConfig.retail!,
    products:demoConfig.retail!.products.map(product => ({ ...product, demand:1, priceSensitivity:0 })),
    customersPerDay:{ kiosk:0, store:0 },
    time:{ ...demoConfig.retail!.time, dayRealSecondsPerHour:3600, nightRealSecondsPerHour:900 },
  },
}
const epoch = new Date('2026-12-10T09:00:00Z')
async function setupSimulation(page:Page) {
  await page.clock.install({ time:epoch })
  await page.clock.pauseAt(epoch)
  await page.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig = value }, config)
  await page.goto('/')
  await expect(page.getByTestId('owner')).toHaveText('1000')
  let state = newGame(config.ownerStart, { initialMinute:539, randomSeed:1 })
  state = applyAction(state, { type:'open' }, config)
  state = applyAction(state, { type:'transfer', direction:'in', amount:400 }, config)
  const water = state.location!.products!.find(product => product.productId === 'water')!
  water.lots = [{ quantity:5, price:5 }]
  water.futureMarkup = 0
  state.visitors = [541,542].map((minute, index) => ({ id:`fixture-visit-${index}`, locationId:state.selectedLocationId!, day:0, minute, status:'scheduled' as const }))
  await seed(page, state)
  await expect(page.getByTestId('game-clock')).toContainText('08:59')
  return state
}

test('живые тики сохраняют торговые границы, покупку и состояние визитов без повторов при reload', async ({ page }) => {
  await setupSimulation(page)
  const initial = await stored(page)
  expect(initial.location.cash).toBe(400)
  await expect(page.getByRole('button', { name:'Продать', exact:true })).toHaveCount(0)
  await expect(page.getByRole('button', { name:'Начать торговый день', exact:true })).toHaveCount(0)
  await page.clock.fastForward(15000)
  await expect(page.getByTestId('game-clock')).toContainText('09:00')
  const opening = await stored(page)
  expect(opening.location.cash).toBe(400)
  expect(opening.location.products.find((product:any) => product.productId === 'water').currentMarkup).toBe(0)
  expect(opening.visitors.filter((visit:any) => visit.status === 'completed')).toHaveLength(0)

  await page.clock.fastForward(60000)
  await expect(page.getByTestId('game-clock')).toContainText('09:01')
  const first = await stored(page)
  expect(first.location.cash).toBe(405)
  expect(first.location.products.find((product:any) => product.productId === 'water').lots[0].quantity).toBe(4)
  expect(first.location.products.find((product:any) => product.productId === 'juice').lots).toEqual([])
  expect(first.visitors.map((visit:any) => visit.status)).toEqual(['completed','scheduled'])
  expect(first.entries.filter((entry:any) => entry.kind === 'Продажа')).toHaveLength(1)
  await expect(page.getByText('Покупка: Вода × 1', { exact:true })).toBeVisible()
  await expect(page.getByText('Точка 1 · 5 KRD', { exact:true })).toBeVisible()
  await expect(page.getByTestId('scene-sale')).toBeVisible()

  await page.reload()
  await expect(page.getByTestId('game-clock')).toContainText('09:01')
  expect(await stored(page)).toEqual(first)
  await expect(page.getByText('Покупка: Вода × 1', { exact:true })).toHaveCount(0)
  await expect(page.getByTestId('scene-sale')).toHaveCount(0)
  await page.clock.fastForward(60000)
  await expect(page.getByTestId('game-clock')).toContainText('09:02')
  const second = await stored(page)
  expect(second.location.cash).toBe(410)
  expect(second.visitors.every((visit:any) => visit.status === 'completed')).toBe(true)
  expect(second.entries.filter((entry:any) => entry.kind === 'Продажа')).toHaveLength(2)
  await page.reload()
  await expect(page.getByTestId('game-clock')).toContainText('09:02')
  await page.clock.fastForward(60000)
  await expect(page.getByTestId('game-clock')).toContainText('09:03')
  const after = await stored(page)
  expect(after.location.cash).toBe(410)
  expect(after.entries).toEqual(second.entries)
  await page.clock.fastForward(537 * 60000)
  await expect(page.getByTestId('game-clock')).toContainText('18:00')
  await expect(page.getByTestId('store-scene')).toHaveAttribute('data-time-of-day', 'night')
  const closed = await stored(page)
  expect(closed.location.cash).toBe(410)
  expect(closed.entries.filter((entry:any) => entry.kind === 'Продажа').every((entry:any) => entry.hour >= 9 && entry.hour < 18)).toBe(true)
  await page.clock.fastForward(15000)
  await expect(page.getByTestId('game-clock')).toContainText('18:01')
  const night = await stored(page)
  expect(night.location.cash).toBe(closed.location.cash)
  expect(night.entries).toEqual(closed.entries)
})

test('ошибка фоновой записи останавливает часы и не показывает неподтверждённую покупку', async ({ page }) => {
  await instrumentStorage(page)
  await setupSimulation(page)
  await page.clock.fastForward(15000)
  await expect(page.getByTestId('game-clock')).toContainText('09:00')
  const before = await stored(page)
  await page.evaluate(() => { (window as Window & { __storageFault?:boolean }).__storageFault = true })
  await page.clock.fastForward(60000)
  await expect(page.getByRole('alert')).toContainText('Не удалось сохранить игру')
  await expect(page.getByTestId('game-clock')).toContainText('09:00')
  await expect(page.getByTestId('cash-scene-available')).toHaveText('400 KRD')
  await expect(page.getByText('Покупка: Вода × 1', { exact:true })).toHaveCount(0)
  await expect(page.getByTestId('scene-sale')).toHaveCount(0)
  expect(await stored(page)).toEqual(before)
  await page.clock.fastForward(600000)
  expect(await stored(page)).toEqual(before)
})
