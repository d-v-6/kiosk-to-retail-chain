import { chromium, expect, test, type Page, type Locator } from '@playwright/test'
import { applyAction } from '../../src/game-core/actions'
import { type GameConfig } from '../../src/game-core/game-config'
import { contractDemoConfig as demoConfig } from '../fixtures/retail-contract-config'
import { newGame, type GameState } from '../../src/game-core/game-state'
import { instrumentStorage, seed, stored } from './audit-helpers'

const config:GameConfig = {
  ...demoConfig, expenses:{ kiosk:[], store:[] },
  retail:{ ...demoConfig.retail!,
    products:demoConfig.retail!.products.map(product => ({ ...product, demand:1, priceSensitivity:0 })),
    customersPerDay:{ kiosk:2, store:2 }, visitorVariation:0,
    time:{ ...demoConfig.retail!.time, dayRealSecondsPerHour:3600000, nightRealSecondsPerHour:3600000 },
  },
}
const absolute = (state:{day:number; minute?:number; hour:number}) => state.day * 1440 + (state.minute ?? Math.round(state.hour * 60))
const clockText = (minute:number) => `${String(Math.floor(minute / 60)).padStart(2,'0')}:${String(minute % 60).padStart(2,'0')}`
const slider = (dialog:Locator) => dialog.getByRole('slider', { name:/Время перемотки/ })
const confirm = (dialog:Locator) => dialog.getByRole('button', { name:/^Перемотать время:/ })

async function expectClock(page:Page, day:number, minute:number) {
  const clock=page.getByTestId('store-scene').getByTestId('game-clock')
  await expect(clock).toHaveAttribute('aria-label',`День ${day} · ${clockText(minute)}. Перемотать время`)
  await expect(clock.getByText(`День ${day}`,{exact:true})).toBeVisible()
  await expect(clock.getByText(clockText(minute),{exact:true})).toBeVisible()
}

async function setupTime(page:Page, settings:GameConfig=config, minute=510) {
  await page.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig = value }, settings)
  await page.goto('/')
  await expect(page.getByTestId('owner')).toHaveText('1000')
  let state = newGame(settings.ownerStart, { initialMinute:510, randomSeed:1 })
  state = applyAction(state, { type:'open' }, settings)
  state = applyAction(state, { type:'transfer', direction:'in', amount:400 }, settings)
  state = applyAction(state, { type:'order-products', lines:[{ productId:'water', quantity:2 }, { productId:'juice', quantity:3 }], arrivalDay:1 }, settings)
  if (minute > 510) state = applyAction(state, { type:'advance-time', minutes:minute - 510 }, settings)
  await seed(page, state)
  await expect(page.getByTestId('game-clock')).toContainText(clockText(minute))
  return state
}
async function openTime(page:Page, frozenClock=false) {
  const launcher = page.getByTestId('game-clock')
  await launcher.focus()
  await page.keyboard.press('Enter')
  // Frozen browser timers also freeze Quasar transitions and QSlider sizing.
  if(frozenClock)await page.clock.runFor(300)
  const dialog = page.getByRole('dialog', { name:'Перемотка времени', exact:true })
  await expect(dialog).toBeVisible()
  await expect(slider(dialog)).toBeVisible()
  await expect(dialog.locator('.q-slider__markers')).toHaveCount(0)
  await expect(dialog.locator('.q-slider__marker-labels-container')).toHaveCount(0)
  const sliderBackground = dialog.locator('.time-advance-slider')
  await expect(sliderBackground).toHaveCSS('opacity', '1')
  const background = await sliderBackground.evaluate(element => {
    const style = getComputedStyle(element)
    return { color:style.backgroundColor, padding:[style.paddingTop,style.paddingRight,style.paddingBottom,style.paddingLeft] }
  })
  expect(background.padding).toEqual(['0px','12px','0px','12px'])
  expect(background.color).toMatch(/(?:,\s*0\.3|\/\s*0\.3)\)$/)
  const track = dialog.locator('.q-slider__track')
  await expect(track).toHaveClass(/bg-transparent/)
  await expect(track).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(track).toHaveCSS('height', '4px')
  await expect(dialog.locator('.q-slider__inner, .q-slider__selection')).toHaveCount(0)
  const thumb = dialog.locator('.q-slider__thumb')
  await expect(thumb).toHaveClass(/text-primary/)
  await expect(thumb).toHaveCSS('width', '36px')
  await expect(thumb).toHaveCSS('height', '36px')
  await expect(dialog.getByRole('button', { name:'Предыдущая отметка', exact:true })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name:'Следующая отметка', exact:true })).toHaveCount(0)
  await expect(dialog.getByLabel('Игровой день', { exact:true })).toHaveCount(0)
  await expect(dialog.locator('input[type="time"]')).toHaveCount(0)
  await expect(dialog.getByText(/^После перемотки:/)).toHaveCount(0)
  await expect(dialog.getByText(/^Сейчас:/)).toHaveCount(0)
  const label = confirm(dialog).locator('.q-btn__content')
  expect(await label.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  await expect.poll(() => dialog.evaluate(element => element.contains(document.activeElement))).toBe(true)
  return dialog
}
async function expectTarget(dialog:Locator, day:number, minute:number) {
  await expect(confirm(dialog)).toHaveAttribute('id', 'time-advance-target')
  await expect(dialog.getByTestId('time-advance-target')).toContainText(clockText(minute))
  await expect(dialog.getByTestId('time-advance-target')).toContainText(new RegExp(`(?:день\\s*${day}|${day}-й\\s*день)`, 'i'))
  await expect(slider(dialog)).toHaveAttribute('aria-valuetext', new RegExp(clockText(minute)))
  await expect(slider(dialog)).toHaveAttribute('aria-valuetext', new RegExp(`(?:день\\s*${day}|${day}-й\\s*день)`, 'i'))
  await expect(slider(dialog)).toHaveAttribute('aria-describedby', /time-advance-target/)
  await expect(confirm(dialog).getByTestId('time-advance-target-time')).toHaveText(/^День \d+, \d{2}:\d{2}$/)
  await expect(confirm(dialog).getByTestId('time-advance-target-duration')).toHaveText(/^через .+$/)
  await expect(confirm(dialog)).not.toContainText(/Перемотать|[()]/)
  const [timeLine, durationLine] = await Promise.all([
    confirm(dialog).getByTestId('time-advance-target-time').boundingBox(),
    confirm(dialog).getByTestId('time-advance-target-duration').boundingBox(),
  ])
  expect(durationLine!.y).toBeGreaterThanOrEqual(timeLine!.y + timeLine!.height - 1)
}
async function chooseTarget(page:Page, dialog:Locator, current:GameState, target:number, step=30) {
  const first = Math.floor(absolute(current) / step) * step + step
  expect(target).toBeGreaterThan(absolute(current))
  expect(target).toBeLessThanOrEqual(absolute(current) + 1440)
  expect((target - first) % step).toBe(0)
  await slider(dialog).focus()
  await page.keyboard.press('Home')
  for (let index=0; index<(target-first)/step; index++) await page.keyboard.press('ArrowRight')
  await expectTarget(dialog, Math.floor(target/1440), target%1440)
}
async function noOverflow(page:Page) {
  expect(await page.evaluate(() => [document.documentElement.scrollWidth>innerWidth, document.documentElement.scrollHeight>innerHeight, document.body.scrollWidth>innerWidth, document.body.scrollHeight>innerHeight])).toEqual([false,false,false,false])
}
async function expectNoReplay(page:Page) {
  await expect(page.getByTestId('scene-sale')).toHaveCount(0)
  await expect(page.locator('[data-visit-id]')).toHaveCount(0)
  await expect(page.getByText(/^Купил$/)).toHaveCount(0)
}

for (const viewport of [{ width:1440, height:900 }, { width:390, height:500 }, {width:568,height:320}]) {
  test(`ползунок: отмена, Escape, единый учёт и14:30 после reload ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    let oracle = await setupTime(page)
    const before = await stored(page)
    let dialog = await openTime(page)
    await expectTarget(dialog, 0, 540)
    await slider(dialog).focus(); await page.keyboard.press('End')
    await expectTarget(dialog, 1, 510)
    await dialog.getByRole('button', { name:'Закрыть', exact:true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId('game-clock')).toBeFocused()
    expect(await stored(page)).toEqual(before)
    dialog = await openTime(page)
    await expectTarget(dialog, 0, 540)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId('game-clock')).toBeFocused()
    expect(await stored(page)).toEqual(before)

    // The new UI caps one operation at a day. Retain the former multi-day
    // economic oracle through three actual player-confirmed operations.
    for (const target of [1440+510, 2880+510, 2880+870]) {
      dialog = await openTime(page)
      await chooseTarget(page, dialog, oracle, target)
      expect(await stored(page)).toEqual(oracle) // selection itself never advances
      await confirm(dialog).click()
      await expect(dialog).toHaveCount(0)
      await expect(page.getByTestId('game-clock')).toBeFocused()
      oracle = applyAction(oracle, { type:'advance-to', day:Math.floor(target/1440), minute:target%1440 }, config)
      expect(await stored(page)).toEqual(oracle)
      await expectNoReplay(page)
      await noOverflow(page)
    }
    await expectClock(page,2,870)
    expect(oracle.minute).toBe(870)
    expect(oracle.entries.some(entry => entry.kind === 'Продажа')).toBe(true)
    expect(oracle.location!.orders[0]!.status).toBe('delivered')
    const completed = oracle.visitors!.filter(visit => visit.status === 'completed')
    expect(completed.length).toBeGreaterThan(0)
    expect(completed.every(visit => visit.result !== undefined)).toBe(true)
    await page.reload()
    await expectClock(page,2,870)
    expect(await stored(page)).toEqual(oracle)
    await expectNoReplay(page)
  })
}

test('ошибка сохранения сохраняет выбранную отметку и экономику; повтор выполняет цель один раз', async ({ page }) => {
  await instrumentStorage(page)
  const state = await setupTime(page), before = await stored(page)
  let dialog = await openTime(page)
  await chooseTarget(page, dialog, state, 1440+510)
  await page.evaluate(() => { (window as Window & { __storageFault?:boolean }).__storageFault = true })
  await confirm(dialog).click()
  await expect(dialog.getByRole('alert')).toContainText('Не удалось сохранить игру')
  await expectTarget(dialog, 1, 510)
  await expectClock(page,0,510)
  expect(await stored(page)).toEqual(before)
  await expectNoReplay(page)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('game-clock')).toBeFocused()
  dialog = await openTime(page)
  await chooseTarget(page, dialog, state, 1440+510)
  await confirm(dialog).click()
  await expect(dialog.getByRole('alert')).toContainText('Не удалось сохранить игру')
  await page.evaluate(() => { (window as Window & { __storageFault?:boolean }).__storageFault = false })
  await confirm(dialog).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('game-clock')).toBeFocused()
  const recovered = await stored(page)
  expect(recovered).toEqual(applyAction(state, { type:'advance-to', day:1, minute:510 }, config))
  await expectClock(page,1,510)
  await page.reload()
  expect(await stored(page)).toEqual(recovered)
  await expectNoReplay(page)
})

test('09:37: первая цель10:00, крайняя09:30 завтра; клавиатура ползунка и подтверждение не допускают прошлого', async ({ page }) => {
  const state = await setupTime(page, config, 577), before = await stored(page)
  const dialog = await openTime(page)
  await expectTarget(dialog, 0, 600)
  await expect(confirm(dialog).getByTestId('time-advance-target-time')).toHaveText('День 0, 10:00')
  await expect(confirm(dialog).getByTestId('time-advance-target-duration')).toHaveText('через 23 мин')
  await expect(confirm(dialog)).toHaveAccessibleName('Перемотать время: День 0, 10:00, через 23 мин')
  await slider(dialog).focus(); await page.keyboard.press('ArrowRight'); await expectTarget(dialog, 0, 630)
  await page.keyboard.press('ArrowLeft'); await expectTarget(dialog, 0, 600)
  await slider(dialog).focus(); await page.keyboard.press('ArrowLeft')
  await expectTarget(dialog, 0, 600)
  await page.keyboard.press('End')
  await expectTarget(dialog, 1, 570)
  await page.keyboard.press('ArrowRight'); await expectTarget(dialog, 1, 570)
  expect(await stored(page)).toEqual(before)
  await page.keyboard.press('Home'); await confirm(dialog).click()
  await expect(dialog).toHaveCount(0)
  const result = await stored(page)
  expect(result).toEqual(applyAction(state, { type:'advance-to', day:0, minute:600 }, config))
  expect(result.minute).toBe(600)
  await page.reload(); expect(await stored(page)).toEqual(result)
})

test('настраиваемый шаг15 минут и точная граница выбирают следующую отметку', async ({ page }) => {
  const settings = { ...config, timeScaleStepMinutes:15 }
  const state = await setupTime(page, settings, 585)
  const dialog = await openTime(page)
  await expectTarget(dialog, 0, 600)
  await slider(dialog).focus(); await page.keyboard.press('ArrowRight'); await expectTarget(dialog, 0, 615)
  await slider(dialog).focus(); await page.keyboard.press('End')
  await expectTarget(dialog, 1, 585)
  await page.keyboard.press('ArrowRight'); await expectTarget(dialog, 1, 585)
  await confirm(dialog).click(); await expect(dialog).toHaveCount(0)
  expect(await stored(page)).toEqual(applyAction(state, {type:'advance-to',day:1,minute:585},settings))
})

test('23:37: переход через полночь сохраняет события и не воспроизводит анимацию', async ({page}) => {
  const state = await setupTime(page, config, 1417)
  const dialog = await openTime(page)
  await expectTarget(dialog, 1, 0)
  await confirm(dialog).click(); await expect(dialog).toHaveCount(0)
  const after = await stored(page)
  expect(after).toEqual(applyAction(state,{type:'advance-to',day:1,minute:0},config))
  expect(after.day).toBe(1); expect(after.minute).toBe(0)
  await expectNoReplay(page)
  await page.reload(); expect(await stored(page)).toEqual(after)
})

test('живая сессия не позволяет подтвердить отметку, ставшую прошлой', async ({page}) => {
  const settings = {...config, retail:{...config.retail!,customersPerDay:{kiosk:0,store:0},time:{...config.retail!.time,dayRealSecondsPerHour:60,nightRealSecondsPerHour:60}}}
  const epoch = new Date('2026-12-10T09:00:00Z')
  await page.clock.install({time:epoch}); await page.clock.pauseAt(epoch)
  await setupTime(page,settings,577)
  const dialog = await openTime(page,true)
  await expectTarget(dialog,0,600)
  // Let each IndexedDB clock commit settle before advancing its next callback.
  for(let offset=1;offset<=24;offset++){
    await page.clock.runFor(1000)
    await expect.poll(async()=>absolute(await stored(page))).toBeGreaterThanOrEqual(577+offset)
  }
  const before = await stored(page)
  if (await confirm(dialog).isEnabled()) {
    // A component may advance its selection or disable a stale target. Either
    // strategy must never submit the old10:00 target or rewind current state.
    await expectTarget(dialog,0,630)
    await confirm(dialog).click()
    await expect.poll(async()=>{await page.clock.runFor(10);return dialog.getByRole('status').count()}).toBe(0)
    await page.clock.runFor(300)
    await expect(dialog).toHaveCount(0)
    expect(await stored(page)).toEqual(applyAction(before,{type:'advance-to',day:0,minute:630},settings))
  } else {
    await expect(dialog.getByRole('alert')).toBeVisible()
    expect(await stored(page)).toEqual(before)
  }
})

test('отмена вычисления до записи сохраняет цельную игру и возвращает фокус', async ({page}) => {
  const epoch = new Date('2026-12-10T09:00:00Z')
  await page.clock.install({time:epoch}); await page.clock.pauseAt(epoch)
  await instrumentStorage(page)
  await setupTime(page)
  const before = await stored(page), dialog = await openTime(page,true)
  await slider(dialog).focus(); await page.keyboard.press('End')
  const puts = await page.evaluate(()=>(window as Window&{__putCount?:number}).__putCount)
  await confirm(dialog).click()
  await expect(dialog.getByRole('status')).toContainText('Перемотка')
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click()
  await page.clock.runFor(1)
  await expect.poll(async()=>{await page.clock.runFor(10);return dialog.getByRole('status').count()}).toBe(0)
  await page.clock.runFor(300)
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('game-clock')).toBeFocused()
  expect(await stored(page)).toEqual(before)
  expect(await page.evaluate(()=>(window as Window&{__putCount?:number}).__putCount)).toBe(puts)
  await expectNoReplay(page)
})

test('на безопасном пределе нет будущих целей и нельзя начать перемотку', async ({page}) => {
  const state = await setupTime(page)
  const max = Number.MAX_SAFE_INTEGER
  state.day=Math.floor(max/1440);state.minute=max%1440;state.hour=state.minute/60
  state.visitors=[]
  await seed(page,state)
  const before=await stored(page)
  await page.getByTestId('game-clock').click()
  const dialog=page.getByRole('dialog',{name:'Перемотка времени',exact:true})
  await expect(dialog).toBeVisible(); await expect(confirm(dialog)).toBeDisabled()
  await expect(dialog.getByRole('alert')).toContainText(/(?:доступн|диапазон|будущ)/i)
  await expect(slider(dialog)).toBeDisabled()
  expect(await stored(page)).toEqual(before)
  await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('game-clock')).toBeFocused()
})

test('настоящий zoom200 сохраняет доступность ползунка и подтверждения', async({},testInfo)=>{
  const extension=new URL('../fixtures/zoom-extension/',import.meta.url).pathname
  const context=await chromium.launchPersistentContext(testInfo.outputPath('time-zoom-profile'),{channel:'chromium',headless:true,baseURL:testInfo.project.use.baseURL!,viewport:{width:1440,height:900},args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]})
  try{
    let worker=context.serviceWorkers()[0];if(!worker)worker=await context.waitForEvent('serviceworker')
    const page=await context.newPage();await setupTime(page,config,577)
    expect(await worker.evaluate(async()=>{const chrome=(globalThis as any).chrome;const tab=(await chrome.tabs.query({})).find((item:any)=>item.url?.includes('127.0.0.1'));await chrome.tabs.setZoom(tab.id,2);return chrome.tabs.getZoom(tab.id)})).toBe(2)
    await page.waitForFunction(()=>innerWidth===720&&devicePixelRatio===2)
    const before=await stored(page),dialog=await openTime(page)
    await expectTarget(dialog,0,600)
    await slider(dialog).focus();await page.keyboard.press('ArrowRight');await expectTarget(dialog,0,630)
    await page.keyboard.press('ArrowLeft');await expectTarget(dialog,0,600)
    for(const control of [slider(dialog),confirm(dialog)]){
      const box=await control.boundingBox();expect(box).not.toBeNull();expect(box!.x).toBeGreaterThanOrEqual(0);expect(box!.y).toBeGreaterThanOrEqual(0);expect(box!.x+box!.width).toBeLessThanOrEqual(720);expect(box!.y+box!.height).toBeLessThanOrEqual(450)
    }
    await noOverflow(page);await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId('game-clock')).toBeFocused();expect(await stored(page)).toEqual(before)
  }finally{await context.close()}
})

test('скрытое состояние живой сессии и задержанные тики; закрытая страница не проигрывает пропущенный период', async ({ page, context }) => {
  const liveConfig = { ...config, retail:{ ...config.retail!, customersPerDay:{ kiosk:0, store:0 }, time:{ ...config.retail!.time, dayRealSecondsPerHour:3600, nightRealSecondsPerHour:900 } } }
  const epoch = new Date('2026-12-10T09:00:00Z')
  await page.clock.install({ time:epoch });await page.clock.pauseAt(epoch)
  await page.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig = value }, liveConfig)
  await page.goto('/');await expect(page.getByTestId('game-clock')).toContainText('08:30')
  const foreground = await context.newPage();await foreground.goto('about:blank');await foreground.bringToFront()
  // Headless shell cannot reproduce real background-tab throttling. Exercise
  // its visibility contract and delayed timers explicitly instead.
  await page.evaluate(() => { Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'});document.dispatchEvent(new Event('visibilitychange')) })
  expect(await page.evaluate(() => document.visibilityState)).toBe('hidden')
  await page.clock.fastForward(15000);await expect(page.getByTestId('game-clock')).toContainText('08:31')
  await page.bringToFront()
  await page.evaluate(() => { Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'visible'});document.dispatchEvent(new Event('visibilitychange')) })
  await foreground.close()
  const beforeClose=await stored(page)
  await page.goto('about:blank');await page.clock.fastForward(3600000);await page.goto('/')
  await expect(page.getByTestId('game-clock')).toContainText('08:31');expect(await stored(page)).toEqual(beforeClose)
  await page.clock.fastForward(15000);await expect(page.getByTestId('game-clock')).toContainText('08:32')
})
