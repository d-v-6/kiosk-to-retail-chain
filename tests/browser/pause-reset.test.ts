import { cashDialog } from './hud-helpers'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { applyAction } from '../../src/game-core/actions'
import { type GameConfig } from '../../src/game-core/game-config'
import { contractDemoConfig as demoConfig } from '../fixtures/retail-contract-config'
import { newGame, normalizeGame, type GameState } from '../../src/game-core/game-state'
import { seed, stored, tabTo } from './audit-helpers'

const config:GameConfig = {
  ...demoConfig, expenses:{ kiosk:[], store:[] },
  retail:{ ...demoConfig.retail!,
    products:demoConfig.retail!.products.map(product => ({ ...product, demand:1, priceSensitivity:0 })),
    customersPerDay:{ kiosk:0, store:0 },
    time:{ ...demoConfig.retail!.time, dayRealSecondsPerHour:3600, nightRealSecondsPerHour:3600 },
  },
}
const epoch = new Date('2026-12-11T09:00:00Z')
const menu = (page:Page) => page.getByRole('dialog', { name:'Меню', exact:true })
const launcher = (page:Page) => page.getByRole('button', { name:'Меню', exact:true })
const resetButton = (dialog:Locator) => dialog.getByRole('button', { name:'Начать сначала', exact:true })
const confirmation = (page:Page) => page.getByRole('dialog', { name:/Начать.*сначала|Новая игра/ }).filter({ hasText:/прогресс/ })

function progress():GameState {
  let state = newGame(config.ownerStart, { initialMinute:540, randomSeed:1 })
  state = applyAction(state, { type:'open', name:'Север' }, config)
  state = applyAction(state, { type:'transfer', direction:'in', amount:400 }, config)
  state = applyAction(state, { type:'order-products', lines:[{ productId:'water', quantity:2 }], arrivalDay:1 }, config)
  state = applyAction(state, { type:'create-replenishment-rule', locationId:state.selectedLocationId!, productId:'juice', hour:12, minimum:5, quantity:3, active:true }, config)
  const first = state.selectedLocationId!
  state = applyAction(state, { type:'open', name:'Юг' }, config)
  state = applyAction(state, { type:'select-location', id:first }, config)
  state.location!.products!.find(product => product.productId === 'water')!.lots = [{ quantity:3, price:5 }]
  state.visitors = [{ id:'menu-fixture-future', locationId:first, day:0, minute:550, status:'scheduled' }]
  return state
}
async function setup(page:Page, state=progress()) {
  await page.clock.install({ time:epoch })
  await page.clock.pauseAt(epoch)
  await page.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig=value }, config)
  await page.goto('/')
  await expect(page.getByTestId('owner')).toHaveText('1000')
  await seed(page, state)
  await expect(page.getByTestId('game-clock')).toContainText('09:00')
  return stored(page)
}
async function noOverflow(page:Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight && document.body.scrollWidth <= innerWidth && document.body.scrollHeight <= innerHeight && scrollX === 0 && scrollY === 0)).toBe(true)
}
async function visibleFocus(control:Locator) {
  await expect(control).toBeFocused()
  expect(await control.evaluate(element => {
    const box=element.getBoundingClientRect()
    return box.width>0 && box.height>0 && box.left>=0 && box.top>=0 && box.right<=innerWidth+1 && box.bottom<=innerHeight+1
  })).toBe(true)
}
// QDialog publishes its portal before the stock 300 ms transition finishes.
// With a paused Playwright clock we must finish that lifecycle explicitly so
// focus trapping, nested Escape handling and @hide resume use the real API path.
async function shown(page:Page, dialog:Locator) {
  await expect(dialog).toBeVisible()
  await page.clock.runFor(300)
}
async function hidden(page:Page, dialog:Locator) {
  // v-close-popup queues its closePortals callback with setTimeout(0).
  await page.clock.runFor(0)
  // Reset commits asynchronously. Wait for Vue to start leaving before moving
  // the clock, otherwise the transition timer may not have been registered yet.
  await expect.poll(async () => await dialog.count() === 0 || dialog.evaluate(element => {
    const inner=element.querySelector('.q-dialog__inner')
    return !inner || [...inner.classList].some(name => name.endsWith('-leave-active'))
  })).toBe(true)
  await page.clock.runFor(300)
  await expect(dialog).toHaveCount(0)
}
async function openMenu(page:Page, keyboard=false) {
  if(keyboard){ await tabTo(page,launcher(page)); await page.keyboard.press('Enter') }
  else await launcher(page).click()
  await shown(page,menu(page))
  await expect(page.getByTestId('store-scene')).toHaveAttribute('data-scene-paused','true')
  await expect.poll(() => menu(page).evaluate(element => element.contains(document.activeElement))).toBe(true)
  return menu(page)
}
async function openReset(page:Page) {
  await resetButton(menu(page)).click()
  const dialog=confirmation(page)
  await shown(page,dialog)
  await expect(dialog).toContainText(/весь|всего/i)
  await expect(dialog).toContainText(/прогресс/)
  await expect(dialog).toContainText(/истори/)
  return dialog
}
async function assertInitial(page:Page, previousRevision:number) {
  const expected=normalizeGame(newGame(config.ownerStart, { initialMinute:config.retail!.time.initialMinute, randomSeed:config.retail!.randomSeed }))
  expected.revision=previousRevision+1
  await expect.poll(() => stored(page)).toEqual(expected)
  await expect(page.getByTestId('owner')).toHaveText('1000')
  await expect(page.getByTestId('scene-selected-building')).toHaveCount(0)
  await expect(page.locator('[data-visit-id]')).toHaveCount(0)
  return expected
}

for(const viewport of [{ width:1440, height:900 }, { width:390, height:500 }, { width:568, height:320 }]) {
  test(`меню замораживает игру; отмена сброса и продолжение сохраняют фокус и не догоняют время ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await setup(page)
    await page.clock.fastForward(60_000)
    await expect(page.getByTestId('game-clock')).toContainText('09:01')
    const before=await stored(page)
    await openMenu(page,true)
    await noOverflow(page)
    for(let i=0;i<8;i++) {
      await page.keyboard.press('Tab')
      expect(await menu(page).evaluate(element => !document.hasFocus() || element.contains(document.activeElement))).toBe(true)
    }
    await page.clock.fastForward(30*60_000)
    expect(await stored(page)).toEqual(before)
    await expect(page.getByTestId('game-clock')).toContainText('09:01')
    const confirm=await openReset(page)
    await page.keyboard.press('Escape')
    await hidden(page,confirm)
    await expect(menu(page)).toBeVisible()
    await visibleFocus(resetButton(menu(page)))
    expect(await stored(page)).toEqual(before)
    const again=await openReset(page)
    await again.getByRole('button', { name:'Отмена', exact:true }).click()
    await hidden(page,again)
    await visibleFocus(resetButton(menu(page)))
    await page.clock.fastForward(10*60_000)
    expect(await stored(page)).toEqual(before)
    await menu(page).getByRole('button', { name:'Продолжить игру', exact:true }).click()
    await hidden(page,menu(page))
    await expect(page.getByTestId('store-scene')).toHaveAttribute('data-scene-paused','false')
    await visibleFocus(launcher(page))
    await page.clock.fastForward(59_000)
    expect(await stored(page)).toEqual(before)
    await page.clock.fastForward(1000)
    await expect(page.getByTestId('game-clock')).toContainText('09:02')
    expect((await stored(page)).revision).toBe(before.revision+1)
    await openMenu(page,true)
    const paused=await stored(page)
    await page.keyboard.press('Escape')
    await hidden(page,menu(page))
    await visibleFocus(launcher(page))
    expect(await stored(page)).toEqual(paused)
    await noOverflow(page)
  })
}

test('пауза сохраняет оставшееся время подхода и ожидания и очередь двух визитов', async ({ page }) => {
  const state=progress()
  state.visitors=[0,1].map(index => ({ id:`pause-visit-${index}`, locationId:state.selectedLocationId!, day:0, minute:541, status:'scheduled' as const }))
  await setup(page,state)
  await page.clock.fastForward(60_000)
  const first=page.locator('[data-visit-id="pause-visit-0"]')
  const second=page.locator('[data-visit-id="pause-visit-1"]')
  await expect(first).toHaveAttribute('data-visit-phase','approach')
  const committed=await stored(page)
  expect(committed.visitors.every((visit:{status:string}) => visit.status==='completed')).toBe(true)
  await page.clock.runFor(400)
  await expect(second).toHaveCount(0)
  await openMenu(page)
  await expect.poll(() => first.evaluate(element => getComputedStyle(element).animationPlayState)).toBe('paused')
  const transform=await first.evaluate(element => getComputedStyle(element).transform)
  await page.clock.fastForward(5*60_000)
  await expect(first).toHaveAttribute('data-visit-phase','approach')
  expect(await first.evaluate(element => getComputedStyle(element).transform)).toBe(transform)
  expect(await stored(page)).toEqual(committed)
  await menu(page).getByRole('button', { name:'Продолжить игру', exact:true }).click()
  await hidden(page,menu(page))
  // Starts are staggered by 500 ms, independently of the first visit's phases.
  // Pausing after 400 ms retains the cooldown's remaining 100 ms as well.
  await page.clock.runFor(99)
  await expect(second).toHaveCount(0)
  await page.clock.runFor(1)
  await expect(second).toHaveAttribute('data-visit-phase','approach')
  await page.clock.runFor(900)
  await expect(first).toHaveAttribute('data-visit-phase','approach')
  await expect(second).toHaveAttribute('data-visit-phase','approach')
  await page.clock.runFor(100)
  await expect(first).toHaveAttribute('data-visit-phase','waiting')
  await page.clock.runFor(500)
  await openMenu(page)
  await page.clock.fastForward(5*60_000)
  await expect(first).toHaveAttribute('data-visit-phase','waiting')
  await expect(second).toHaveAttribute('data-visit-phase','waiting')
  expect(await stored(page)).toEqual(committed)
  await page.keyboard.press('Escape')
  await hidden(page,menu(page))
  await page.clock.runFor(999)
  await expect(first).toHaveAttribute('data-visit-phase','waiting')
  await page.clock.runFor(1)
  await expect(first).toHaveAttribute('data-visit-phase','leave')
  await page.clock.runFor(1500)
  await expect(first).toHaveCount(0)
  await expect(second).toHaveAttribute('data-visit-phase','leave')
  // The second visit started 500 ms later and retains that independent remainder.
  await page.clock.runFor(499)
  await expect(second).toHaveAttribute('data-visit-phase','leave')
  await page.clock.runFor(1)
  await expect(page.locator('[data-visit-id]')).toHaveCount(0)
  expect(await stored(page)).toEqual(committed)
  await page.reload()
  expect(await stored(page)).toEqual(committed)
  await expect(page.locator('[data-visit-id]')).toHaveCount(0)
})

for(const viewport of [{ width:1440, height:900 }, { width:568, height:320 }]) {
  test(`подтверждённое начало сначала очищает весь прогресс и историю и остаётся на паузе ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const before=await setup(page)
    expect(before.entries.length).toBeGreaterThan(0)
    expect(before.locations).toHaveLength(2)
    expect(before.location.reserved).toBe(10)
    expect(before.location.replenishmentRules).toHaveLength(1)
    await openMenu(page,true)
    const confirm=await openReset(page)
    const submit=resetButton(confirm)
    await tabTo(page,submit)
    await page.keyboard.press('Enter')
    await hidden(page,confirm)
    const initial=await assertInitial(page,before.revision)
    await expect(menu(page)).toBeVisible()
    await expect(page.getByTestId('store-scene')).toHaveAttribute('data-scene-paused','true')
    await page.clock.fastForward(24*60*60_000)
    expect(await stored(page)).toEqual(initial)
    await noOverflow(page)
    await menu(page).getByRole('button', { name:'Продолжить игру', exact:true }).click()
    await hidden(page,menu(page))
    await visibleFocus(launcher(page))
    await page.reload()
    expect(await stored(page)).toEqual(initial)
    await expect(page.getByRole('button', { name:/^Открыть ларёк \(\d+(?:[.,]\d+)? KRD\)$/ })).toBeVisible()
    await expect(page.getByTestId('game-clock')).toContainText('08:30')
  })
}

test('abort после очистки журнала и записи нового снимка сохраняет старую игру; повтор сброса успешен', async ({ page }) => {
  await page.addInitScript(() => {
    const state=window as Window & { __abortReset?:boolean; __resetAbortObserved?:{ entries:number; revision:number } }
    state.__abortReset=false
    const put=IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put=function(...args:Parameters<IDBObjectStore['put']>) {
      const request=put.apply(this,args)
      if(state.__abortReset && this.name==='state' && args[1]==='current') {
        const transaction=this.transaction, snapshot=args[0] as {revision:number}
        request.addEventListener('success',() => {
          const count=transaction.objectStore('entries').count()
          count.addEventListener('success',() => {
            state.__resetAbortObserved={ entries:count.result, revision:snapshot.revision }
            transaction.abort()
          })
        })
      }
      return request
    }
  })
  const before=await setup(page)
  await openMenu(page)
  await page.evaluate(() => { (window as Window & { __abortReset?:boolean }).__abortReset=true })
  const confirm=await openReset(page)
  await resetButton(confirm).click()
  await expect(confirm.getByRole('alert')).toContainText(/Не удалось.*сброс|Не удалось.*сохран/)
  expect(await page.evaluate(() => (window as Window & { __resetAbortObserved?:unknown }).__resetAbortObserved)).toEqual({ entries:0, revision:before.revision+1 })
  expect(await stored(page)).toEqual(before)
  await expect(page.getByTestId('owner')).toHaveText(String(before.owner))
  await expect(page.getByTestId('scene-selected-building')).toBeVisible()
  await page.clock.fastForward(30*60_000)
  expect(await stored(page)).toEqual(before)
  await expect(page.getByTestId('store-scene')).toHaveAttribute('data-scene-paused','true')
  await page.evaluate(() => { (window as Window & { __abortReset?:boolean }).__abortReset=false })
  await resetButton(confirm).click()
  await hidden(page,confirm)
  const initial=await assertInitial(page,before.revision)
  await page.reload()
  expect(await stored(page)).toEqual(initial)
})

test('устаревшая вкладка не возвращает удалённый прогресс после сброса с монотонной ревизией', async ({ page, context }) => {
  const before=await setup(page)
  const second=await context.newPage()
  await second.clock.install({ time:epoch })
  await second.clock.pauseAt(epoch)
  await second.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig=value }, config)
  await second.goto('/')
  await expect(second.getByTestId('owner')).toHaveText(String(before.owner))
  await openMenu(page)
  const confirm=await openReset(page)
  await resetButton(confirm).click()
  await hidden(page,confirm)
  const initial=await assertInitial(page,before.revision)
  await second.locator('#cash-hud-launcher').click()
  await shown(second,cashDialog(second))
  await second.getByRole('button', { name:'Пополнить кассу', exact:true }).click()
  const transfer=second.getByRole('dialog', { name:'Пополнить кассу', exact:true })
  await shown(second,transfer)
  await transfer.getByLabel('Сумма перевода', { exact:true }).fill('5')
  await transfer.getByRole('button', { name:'Пополнить кассу', exact:true }).click()
  await expect(transfer.getByRole('alert')).toContainText('другой вкладке')
  await expect(transfer.getByLabel('Сумма перевода', { exact:true })).toHaveValue('5')
  expect(await stored(page)).toEqual(initial)
  expect(await stored(second)).toEqual(initial)
  await second.reload()
  await expect(second.getByTestId('scene-selected-building')).toHaveCount(0)
  await expect(second.getByTestId('owner')).toHaveText('1000')
  expect(await stored(second)).toEqual(initial)
})

test('меню дожидается уже начатого clock commit и затем замораживает подтверждённое состояние', async ({ page }) => {
  await page.addInitScript(() => {
    const state=window as Window & { __holdClockCompletion?:boolean; __releaseClockCompletion?:()=>void }
    state.__holdClockCompletion=false
    const descriptor=Object.getOwnPropertyDescriptor(IDBTransaction.prototype,'oncomplete')!
    Object.defineProperty(IDBTransaction.prototype,'oncomplete',{ configurable:true, get:descriptor.get!, set(handler) {
      descriptor.set!.call(this,function(this:IDBTransaction,event:Event) {
        if(state.__holdClockCompletion && this.mode==='readwrite')state.__releaseClockCompletion=() => handler?.call(this,event)
        else handler?.call(this,event)
      })
    } })
  })
  const before=await setup(page)
  await page.evaluate(() => { (window as Window & { __holdClockCompletion?:boolean }).__holdClockCompletion=true })
  await page.clock.fastForward(60_000)
  await page.waitForFunction(() => typeof (window as Window & { __releaseClockCompletion?:unknown }).__releaseClockCompletion==='function')
  await expect(page.getByTestId('game-clock')).toContainText('09:00')
  await launcher(page).click()
  await expect(menu(page)).toHaveCount(0)
  await page.evaluate(() => {
    const state=window as Window & { __holdClockCompletion?:boolean; __releaseClockCompletion?:()=>void }
    state.__holdClockCompletion=false
    state.__releaseClockCompletion!()
  })
  await shown(page,menu(page))
  await expect(page.getByTestId('store-scene')).toHaveAttribute('data-scene-paused','true')
  await expect(page.getByTestId('game-clock')).toContainText('09:01')
  const committed=await stored(page)
  expect(committed.revision).toBe(before.revision+1)
  await page.clock.fastForward(30*60_000)
  expect(await stored(page)).toEqual(committed)
  await menu(page).getByRole('button', { name:'Продолжить игру', exact:true }).click()
  await hidden(page,menu(page))
  await page.clock.fastForward(60_000)
  await expect(page.getByTestId('game-clock')).toContainText('09:02')
})
