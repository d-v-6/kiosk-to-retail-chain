import { expect, test, type Page, type Locator } from '@playwright/test'
import { applyAction } from '../../src/game-core/actions'
import { demoConfig, type GameConfig } from '../../src/game-core/game-config'
import { newGame } from '../../src/game-core/game-state'
import { instrumentStorage, seed, stored } from './audit-helpers'

const config:GameConfig = {
  ...demoConfig, expenses:{ kiosk:[], store:[] },
  retail:{ ...demoConfig.retail!,
    products:demoConfig.retail!.products.map(product => ({ ...product, demand:1, priceSensitivity:0 })),
    customersPerDay:{ kiosk:2, store:2 }, visitorVariation:0,
    time:{ ...demoConfig.retail!.time, dayRealSecondsPerHour:3600000, nightRealSecondsPerHour:3600000 },
  },
}
async function setupTime(page:Page) {
  await page.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig = value }, config)
  await page.goto('/')
  await expect(page.getByTestId('owner')).toHaveText('1000')
  let state = newGame(config.ownerStart, { initialMinute:510, randomSeed:1 })
  state = applyAction(state, { type:'open' }, config)
  state = applyAction(state, { type:'transfer', direction:'in', amount:400 }, config)
  state = applyAction(state, { type:'order-products', lines:[{ productId:'water', quantity:2 }, { productId:'juice', quantity:3 }], arrivalDay:1 }, config)
  await seed(page, state)
  await expect(page.getByTestId('game-clock')).toContainText('08:30')
  return state
}
async function openTime(page:Page) {
  const launcher = page.getByTestId('game-clock')
  await launcher.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name:'Перемотка времени', exact:true })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel('Игровой день', { exact:true })).toBeVisible()
  await expect.poll(() => dialog.evaluate(element => element.contains(document.activeElement))).toBe(true)
  return dialog
}
const timeInput = (dialog:Locator) => dialog.getByLabel('Игровое время, часы и минуты', { exact:true })
const selectedDay = (dialog:Locator) => dialog.getByLabel('Игровой день', { exact:true }).evaluate(element => element instanceof HTMLInputElement ? element.value : element.textContent?.trim())
async function target(page:Page, dialog:Locator, day:number, time:string) {
  await dialog.getByLabel('Игровой день', { exact:true }).click()
  await page.getByRole('option', { name:day === 0 ? 'День 0' : `${day}-й день`, exact:true }).click()
  await timeInput(dialog).fill(time)
}

for (const viewport of [{ width:1440, height:900 }, { width:390, height:500 }]) {
  test(`абсолютная перемотка: отмена, Escape, единый учёт и14:30 после reload ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const state = await setupTime(page)
    const before = await stored(page)
    let dialog = await openTime(page)
    const defaultDay = await selectedDay(dialog)
    const defaultTime = await timeInput(dialog).evaluate(element => (element as HTMLInputElement).value)
    await target(page, dialog, 2, '14:30')
    await dialog.getByRole('button', { name:'Отмена', exact:true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId('game-clock')).toBeFocused()
    expect(await stored(page)).toEqual(before)
    dialog = await openTime(page)
    await expect.poll(() => selectedDay(dialog)).toBe(defaultDay)
    await expect(timeInput(dialog)).toHaveValue(defaultTime)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId('game-clock')).toBeFocused()
    expect(await stored(page)).toEqual(before)

    dialog = await openTime(page)
    await target(page, dialog, 2, '14:30')
    await expect(dialog.getByTestId('time-advance-target')).toContainText('2-й день, 14:30')
    await dialog.getByRole('button', { name:'Подтвердить перемотку', exact:true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId('game-clock')).toContainText('День 2 · 14:30')
    await expect(page.getByTestId('game-clock')).toBeFocused()
    const after = await stored(page)
    expect(after).toEqual(applyAction(state, { type:'advance-time', minutes:3240 }, config))
    expect(after.minute).toBe(870)
    expect(after.entries.some((entry:any) => entry.kind === 'Продажа')).toBe(true)
    expect(after.location.orders[0].status).toBe('delivered')
    const completed = after.visitors.filter((visit:{status:string}) => visit.status === 'completed')
    expect(completed.length).toBeGreaterThan(0)
    expect(completed.every((visit:{result?:unknown}) => visit.result !== undefined)).toBe(true)
    await expect(page.getByTestId('scene-sale')).toHaveCount(0)
    await expect(page.locator('[data-visit-id]')).toHaveCount(0)
    await expect(page.getByText(/^Покупка:/)).toHaveCount(0)
    expect(await page.evaluate(() => ({ x:document.documentElement.scrollWidth > innerWidth, y:document.documentElement.scrollHeight > innerHeight }))).toEqual({ x:false, y:false })
    await page.reload()
    await expect(page.getByTestId('game-clock')).toContainText('День 2 · 14:30')
    expect(await stored(page)).toEqual(after)
    await expect(page.getByTestId('scene-sale')).toHaveCount(0)
    await expect(page.locator('[data-visit-id]')).toHaveCount(0)
  })
}

test('ошибка сохранения перемотки оставляет диалог и исходную экономику', async ({ page }) => {
  await instrumentStorage(page)
  const state = await setupTime(page)
  const before = await stored(page)
  let dialog = await openTime(page)
  await target(page, dialog, 2, '14:30')
  await page.evaluate(() => { (window as Window & { __storageFault?:boolean }).__storageFault = true })
  await dialog.getByRole('button', { name:'Подтвердить перемотку', exact:true }).click()
  await expect(dialog.getByRole('alert')).toContainText('Не удалось сохранить игру')
  await expect.poll(() => selectedDay(dialog)).toContain('2-й день')
  await expect(timeInput(dialog)).toHaveValue('14:30')
  await expect(page.getByTestId('game-clock')).toContainText('День 0 · 08:30')
  expect(await stored(page)).toEqual(before)
  await expect(page.getByText(/^Покупка:/)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('game-clock')).toBeFocused()
  expect(await stored(page)).toEqual(before)
  dialog = await openTime(page)
  await target(page, dialog, 2, '14:30')
  await dialog.getByRole('button', { name:'Подтвердить перемотку', exact:true }).click()
  await expect(dialog.getByRole('alert')).toContainText('Не удалось сохранить игру')
  await page.evaluate(() => { (window as Window & { __storageFault?:boolean }).__storageFault = false })
  await dialog.getByRole('button', { name:'Подтвердить перемотку', exact:true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('game-clock')).toBeFocused()
  const recovered = await stored(page)
  expect(recovered).toEqual(applyAction(state, { type:'advance-time', minutes:3240 }, config))
  await expect(page.getByTestId('game-clock')).toContainText('День 2 · 14:30')
  await page.reload()
  expect(await stored(page)).toEqual(recovered)
  await expect(page.getByTestId('scene-sale')).toHaveCount(0)
})

test('день0: равный и прошлый момент отклоняются, будущее время того же дня сохраняется точно', async ({ page }) => {
  const initial = await setupTime(page), before = await stored(page)
  const dialog = await openTime(page)
  const confirm = dialog.getByRole('button', { name:'Подтвердить перемотку', exact:true })
  for (const time of ['08:30','08:29']) {
    await target(page, dialog, 0, time)
    if (await confirm.isEnabled()) await confirm.click()
    await expect(dialog).toContainText('Выберите день и время позже текущих.')
    await expect(timeInput(dialog)).toHaveValue(time)
    expect(await stored(page)).toEqual(before)
  }
  await target(page, dialog, 0, '09:02')
  await expect(dialog.getByTestId('time-advance-target')).toContainText('день 0, 09:02')
  await confirm.click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('game-clock')).toContainText('День 0 · 09:02')
  const result = await stored(page)
  expect(result).toEqual(applyAction(initial, { type:'advance-time', minutes:32 }, config))
  expect(result.minute).toBe(542)
  await page.reload()
  expect(await stored(page)).toEqual(result)
})

test('список абсолютных порядковых дней дозагружается до100-го без изменения сохранения', async ({ page }) => {
  await setupTime(page)
  const before = await stored(page), dialog = await openTime(page)
  await dialog.getByLabel('Игровой день', { exact:true }).click()
  await expect(page.getByRole('option', { name:'День 0', exact:true })).toBeVisible()
  const hundred = page.getByRole('option', { name:'100-й день', exact:true })
  const list = page.getByRole('listbox')
  await expect.poll(async () => {
    if (await hundred.count()) return 1
    await list.evaluate(element => {
      // QSelect gives listbox semantics to virtual content; QMenu (or the
      // select dialog's scroll wrapper) owns the actual scroll position.
      let scroll:Element|null = element
      while (scroll && scroll !== document.body && scroll !== document.documentElement) {
        if (/(auto|scroll)/.test(getComputedStyle(scroll).overflowY) && scroll.scrollHeight > scroll.clientHeight) {
          scroll.scrollTop += Math.max(1, scroll.clientHeight * 0.75)
          return
        }
        scroll = scroll.parentElement
      }
      throw new Error('Внутренний scroll-контейнер списка дней не найден')
    })
    return hundred.count()
  }, { intervals:[50] }).toBe(1)
  await hundred.click()
  await timeInput(dialog).fill('14:30')
  await expect(dialog.getByTestId('time-advance-target')).toContainText('100-й день, 14:30')
  expect(await stored(page)).toEqual(before)
  await dialog.getByRole('button', { name:'Отмена', exact:true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('game-clock')).toBeFocused()
})

test('скрытое состояние живой сессии и задержанные тики; закрытая страница не проигрывает пропущенный период', async ({ page, context }) => {
  const liveConfig = { ...config, retail:{ ...config.retail!, customersPerDay:{ kiosk:0, store:0 }, time:{ ...config.retail!.time, dayRealSecondsPerHour:3600, nightRealSecondsPerHour:900 } } }
  const epoch = new Date('2026-12-10T09:00:00Z')
  await page.clock.install({ time:epoch })
  await page.clock.pauseAt(epoch)
  await page.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig = value }, liveConfig)
  await page.goto('/')
  await expect(page.getByTestId('game-clock')).toContainText('08:30')
  const foreground = await context.newPage()
  await foreground.goto('about:blank')
  await foreground.bringToFront()
  // Headless shell has no real background tabs; Playwright emulates focus.
  // Exercise the visibility contract explicitly, and fastForward coalesces
  // delayed timers. Actual browser throttling is a separate manual check.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable:true, get:() => 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  expect(await page.evaluate(() => document.visibilityState)).toBe('hidden')
  await page.clock.fastForward(15000)
  await expect(page.getByTestId('game-clock')).toContainText('08:31')
  await page.bringToFront()
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable:true, get:() => 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await foreground.close()
  const beforeClose = await stored(page)
  await page.goto('about:blank')
  await page.clock.fastForward(3600000)
  await page.goto('/')
  await expect(page.getByTestId('game-clock')).toContainText('08:31')
  expect(await stored(page)).toEqual(beforeClose)
  await page.clock.fastForward(15000)
  await expect(page.getByTestId('game-clock')).toContainText('08:32')
})
