import { expect, test, type Page } from '@playwright/test'
import { applyAction } from '../../src/game-core/actions'
import { type GameConfig } from '../../src/game-core/game-config'
import { contractDemoConfig as demoConfig } from '../fixtures/retail-contract-config'
import { newGame, type GameState } from '../../src/game-core/game-state'
import { instrumentStorage, seed, stored } from './audit-helpers'

// The same project config serves whichever SPA was explicitly built beforehand.
// Normal full suites check absence. After `pnpm run build --debug`, run this file
// with RETAIL_DEBUG_BUILD=1; restore `pnpm run build` before the final full suite.
// This file never rebuilds dist, starts another server, or touches user contexts.
const debugBuild = (globalThis as { process?:{ env:Record<string,string|undefined> } }).process?.env.RETAIL_DEBUG_BUILD === '1'
const epoch = new Date('2026-12-11T09:00:00Z')
const config:GameConfig = {
  ...demoConfig, expenses:{ kiosk:[], store:[] },
  retail:{ ...demoConfig.retail!,
    products:[{ ...demoConfig.retail!.products[0]!, demand:1, priceSensitivity:0 }],
    customersPerDay:{ kiosk:0, store:0 },
    time:{ ...demoConfig.retail!.time, dayRealSecondsPerHour:3600, nightRealSecondsPerHour:900 },
  },
}
type DebugFlags = Window & {
  __holdDebugCompletion?:boolean
  __releaseDebugCompletion?:()=>void
  __debugSettled?:boolean
  __debugResult?:GameState
  __debugError?:string
  __storageFault?:boolean
  __putCount?:number
}

function progress(minute=540):GameState {
  let state=newGame(config.ownerStart,{ initialMinute:minute, randomSeed:1 })
  state=applyAction(state,{ type:'open', name:'Север' },config)
  state=applyAction(state,{ type:'transfer', direction:'in', amount:200 },config)
  const first=state.selectedLocationId!
  state.location!.products![0]!.lots=[{ quantity:4, price:5 }]
  state=applyAction(state,{ type:'open', name:'Юг' },config)
  state=applyAction(state,{ type:'select-location', id:first },config)
  state.visitors=[{ id:'scheduled-after-debug', locationId:first, day:0, minute:600, status:'scheduled' }]
  return state
}
async function setup(page:Page,state=progress()) {
  await page.clock.install({ time:epoch })
  await page.clock.pauseAt(epoch)
  await page.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig=value },config)
  await page.goto('/')
  await expect(page.getByTestId('owner')).toHaveText('1000')
  await seed(page,state)
  await expect(page.getByTestId('game-clock')).toContainText(`${String(Math.floor(state.hour)).padStart(2,'0')}:${String(Math.round(state.hour*60)%60).padStart(2,'0')}`)
  return stored(page)
}
async function requireDebug(page:Page) {
  await expect.poll(() => page.evaluate(() => typeof window.gameDebug?.setTimeScale === 'function' && typeof window.gameDebug?.addCustomer === 'function')).toBe(true)
}
async function setScale(page:Page,value?:unknown,period?:'day'|'night') {
  await page.evaluate(({value,period}) => window.gameDebug!.setTimeScale(value,period),{value,period})
}
async function tick(page:Page,milliseconds:number,minute:number) {
  await page.clock.fastForward(milliseconds)
  await expect.poll(async () => (await stored(page)).minute).toBe(minute)
  await expect(page.getByTestId('game-clock')).toContainText(`${String(Math.floor(minute/60)).padStart(2,'0')}:${String(minute%60).padStart(2,'0')}`)
}
async function rejection(page:Page) {
  return page.evaluate(async () => {
    try { await window.gameDebug!.addCustomer(); return '' }
    catch(error) { return error instanceof Error ? error.message : String(error) }
  })
}

if (!debugBuild) {
  test('обычная production-сборка не предоставляет глобальные отладочные методы',async ({page}) => {
    await setup(page)
    const absent=() => page.evaluate(() => ({ own:Object.prototype.hasOwnProperty.call(window,'gameDebug'), type:typeof window.gameDebug }))
    expect(await absent()).toEqual({ own:false, type:'undefined' })
    await page.reload()
    await expect(page.getByTestId('scene-selected-building')).toBeVisible()
    expect(await absent()).toEqual({ own:false, type:'undefined' })
    await expect(page.getByRole('button',{name:/debug|добавить покупателя/i})).toHaveCount(0)
  })
} else {
  test('debug-сборка устанавливает API; скорости дня и ночи меняются отдельно и возвращаются к конфигурации',async ({page}) => {
    await setup(page)
    await requireDebug(page)
    // Day-only does not change the night default (one night minute = 15 real seconds).
    await seed(page,progress(480)); await requireDebug(page)
    const nightBefore=await stored(page)
    await setScale(page,60,'day')
    expect(await stored(page)).toEqual(nightBefore)
    await page.clock.fastForward(14_000)
    expect(await stored(page)).toEqual(nightBefore)
    await tick(page,1000,481)

    // Night-only does not change the day default (one day minute = 60 seconds).
    await seed(page,progress()); await requireDebug(page)
    const dayBefore=await stored(page)
    await setScale(page,60,'night')
    await page.clock.fastForward(59_000)
    expect(await stored(page)).toEqual(dayBefore)
    await tick(page,1000,541)

    // Omitted period affects both. Decimal values mean speed, not duration.
    for (const minute of [480,540]) {
      await seed(page,progress(minute)); await requireDebug(page)
      await setScale(page,1.5)
      await tick(page,40_000,minute+1)
      await setScale(page,60)
      await tick(page,1000,minute+2)
    }
    // Non-numbers restore selected defaults; the other override remains active.
    await seed(page,progress()); await requireDebug(page)
    await setScale(page,60)
    await setScale(page,null,'day')
    const resetDay=await stored(page)
    await page.clock.fastForward(59_000)
    expect(await stored(page)).toEqual(resetDay)
    await tick(page,1000,541)
    await seed(page,progress(480)); await requireDebug(page)
    await setScale(page,60)
    await setScale(page,undefined,'night')
    const resetNight=await stored(page)
    await page.clock.fastForward(14_000)
    expect(await stored(page)).toEqual(resetNight)
    await tick(page,1000,481)
    await setScale(page,60)
    await setScale(page,'defaults')
    await tick(page,15_000,482)
    await page.reload(); await requireDebug(page)
    await tick(page,15_000,483)
  })

  test('неверные множители не меняют скорость или сохранение; настройка скорости не снимает паузу',async ({page}) => {
    await instrumentStorage(page)
    const before=await setup(page)
    await requireDebug(page)
    await setScale(page,60)
    const puts=await page.evaluate(() => (window as DebugFlags).__putCount)
    for(const value of [0,-1,NaN,Infinity,-Infinity]) {
      const error=await page.evaluate(value => {
        try { window.gameDebug!.setTimeScale(value); return '' }
        catch(error) { return error instanceof Error ? error.message : String(error) }
      },value)
      expect(error).toMatch(/положительн.*конечн/)
    }
    const periodError=await page.evaluate(() => {
      try { window.gameDebug!.setTimeScale(2,'invalid' as 'day'); return '' }
      catch(error) { return error instanceof Error ? error.message : String(error) }
    })
    expect(periodError).toContain('период')
    expect(await stored(page)).toEqual(before)
    expect(await page.evaluate(() => (window as DebugFlags).__putCount)).toBe(puts)
    await tick(page,1000,541)
    await page.getByRole('button',{name:'Меню',exact:true}).click()
    const menu=page.getByRole('dialog',{name:'Меню',exact:true})
    await expect(menu).toBeVisible(); await page.clock.runFor(300)
    const paused=await stored(page)
    await setScale(page,120)
    expect(await rejection(page)).toContain('паузе')
    await page.clock.fastForward(60_000)
    expect(await stored(page)).toEqual(paused)
    await expect(page.getByTestId('store-scene')).toHaveAttribute('data-scene-paused','true')
    await menu.getByRole('button',{name:'Продолжить игру',exact:true}).click()
    await page.clock.runFor(0)
    await expect.poll(() => menu.evaluate(element => [...(element.querySelector('.q-dialog__inner')?.classList ?? [])].some(name => name.endsWith('-leave-active')))).toBe(true)
    await page.clock.runFor(300)
    await expect(menu).toHaveCount(0)
    await tick(page,1000,543)
  })

  test('покупатель текущей минуты использует обычный результат; два вызова сохраняют уникальные визиты и очередь',async ({page}) => {
    const before=await setup(page)
    await requireDebug(page)
    const expectedFirst=applyAction(before,{type:'debug-add-customer'},config)
    const first=await page.evaluate(() => window.gameDebug!.addCustomer())
    expect(first).toEqual(expectedFirst)
    expect(await stored(page)).toEqual(first)
    const firstVisit=first.visitors!.find(visit => visit.id!=='scheduled-after-debug')!
    expect(firstVisit).toMatchObject({ locationId:before.selectedLocationId, day:0, minute:540, status:'completed', result:{outcome:'purchase',amount:6.5} })
    expect(first.visitors!.find(visit => visit.id==='scheduled-after-debug')).toEqual(before.visitors[0])
    expect(first.selectedLocationId).toBe(before.selectedLocationId)
    await expect(page.getByTestId('cash-scene-available')).toHaveText('206.5 KRD')
    const customer=page.locator(`[data-visit-id="${firstVisit.id}"]`)
    await expect(customer).toHaveAttribute('data-visit-phase','approach')
    await expect(page.getByTestId('scene-notices').getByText('Купил',{exact:true})).toHaveCount(0)
    const second=await page.evaluate(() => window.gameDebug!.addCustomer())
    expect(second).toEqual(applyAction(first,{type:'debug-add-customer'},config))
    expect(new Set(second.visitors!.map(visit => visit.id)).size).toBe(second.visitors!.length)
    const completed=second.visitors!.filter(visit => visit.status==='completed')
    expect(completed).toHaveLength(2)
    expect(completed.every(visit => visit.minute===540 && visit.locationId===before.selectedLocationId)).toBe(true)
    expect(second.entries.filter(entry => entry.kind==='Продажа').map(entry => entry.visitId)).toEqual(completed.map(visit => visit.id))
    await page.clock.runFor(1500)
    await expect(customer).toHaveAttribute('data-visit-phase','waiting')
    await expect(page.getByTestId('scene-notices').getByText('Купил',{exact:true})).toBeVisible()
    await expect(page.getByTestId('scene-notice').getByText('Вода × 1',{exact:true})).toBeVisible()
    await expect(page.locator(`[data-visit-id="${completed[1]!.id}"]`)).toHaveAttribute('data-visit-phase','approach')
    await page.clock.runFor(500)
    await expect(customer).toHaveAttribute('data-visit-phase','waiting')
    await expect(page.locator(`[data-visit-id="${completed[1]!.id}"]`)).toHaveAttribute('data-visit-phase','waiting')
    await expect(page.getByTestId('scene-notices').getByText('Купил',{exact:true})).toHaveCount(2)
    await expect(page.getByTestId('scene-notice').getByText('Вода × 1',{exact:true})).toHaveCount(2)
    expect(await stored(page)).toEqual(second)
    await page.reload(); await requireDebug(page)
    expect(await stored(page)).toEqual(second)
    await expect(page.locator('[data-visit-id]')).toHaveCount(0)
    await expect(page.getByTestId('scene-notices').getByText('Купил',{exact:true})).toHaveCount(0)
  })

  test('высокая скорость сохраняет полный дневной timeline и оставляет браузеру обработку событий',async ({page}) => {
    const before=await setup(page)
    await requireDebug(page)
    const expected=applyAction(before,{type:'advance-to',day:1,minute:540},config)
    await page.evaluate(() => {
      const flags=window as Window & { __debugHeartbeat?:boolean }
      flags.__debugHeartbeat=false
      window.gameDebug!.setTimeScale(86_400)
      setTimeout(() => { flags.__debugHeartbeat=true },1001)
    })
    // Coalesce the bounded clock deadline into one second of active time, so
    // the complete day is one atomic command, matching the exact state oracle.
    await page.clock.fastForward(1000)
    // Keep later deadlines from requesting another accelerated day while the
    // cooperative slices and native IndexedDB transaction finish.
    await setScale(page,1)
    await expect.poll(async () => {
      await page.clock.runFor(100)
      return stored(page)
    }).toEqual(expected)
    expect(await page.evaluate(() => (window as Window & { __debugHeartbeat?:boolean }).__debugHeartbeat)).toBe(true)
    const clock=page.getByTestId('store-scene').getByTestId('game-clock')
    await expect(clock).toHaveAttribute('aria-label','День 1 · 09:00. Перемотать время')
    await expect(clock.getByText('День 1',{exact:true})).toBeVisible()
    await expect(clock.getByText('09:00',{exact:true})).toBeVisible()
  })

  test('отказ вне торговли и без точки не меняет RNG или журнал; API восстанавливается после reload',async ({page}) => {
    await instrumentStorage(page)
    await setup(page)
    for(const state of [progress(480),progress(1080),newGame(config.ownerStart,{initialMinute:540,randomSeed:1})]) {
      await seed(page,state); await requireDebug(page)
      const before=await stored(page)
      const puts=await page.evaluate(() => (window as DebugFlags).__putCount)
      expect(await rejection(page)).not.toBe('')
      expect(await stored(page)).toEqual(before)
      expect(await page.evaluate(() => (window as DebugFlags).__putCount)).toBe(puts)
      await expect(page.locator('[data-visit-id]')).toHaveCount(0)
    }
    await seed(page,progress()); await requireDebug(page)
    const result=await page.evaluate(() => window.gameDebug!.addCustomer())
    expect(result.visitors!.filter(visit => visit.status==='completed')).toHaveLength(1)
    expect(await stored(page)).toEqual(result)
  })

  test('ошибка записи покупателя сохраняет игру и RNG; успешный retry показывается только после commit',async ({page}) => {
    await instrumentStorage(page)
    await page.addInitScript(() => {
      const flags=window as DebugFlags
      flags.__holdDebugCompletion=false
      const descriptor=Object.getOwnPropertyDescriptor(IDBTransaction.prototype,'oncomplete')!
      Object.defineProperty(IDBTransaction.prototype,'oncomplete',{configurable:true,get:descriptor.get!,set(handler) {
        descriptor.set!.call(this,function(this:IDBTransaction,event:Event) {
          if(flags.__holdDebugCompletion && this.mode==='readwrite')flags.__releaseDebugCompletion=() => handler?.call(this,event)
          else handler?.call(this,event)
        })
      }})
    })
    const before=await setup(page)
    await requireDebug(page)
    await page.evaluate(() => { (window as DebugFlags).__storageFault=true })
    expect(await rejection(page)).toContain('Не удалось сохранить')
    expect(await stored(page)).toEqual(before)
    await expect(page.getByTestId('cash-scene-available')).toHaveText('200 KRD')
    await expect(page.locator('[data-visit-id]')).toHaveCount(0)
    await page.evaluate(() => {
      const flags=window as DebugFlags
      flags.__storageFault=false; flags.__holdDebugCompletion=true; flags.__debugSettled=false
      void window.gameDebug!.addCustomer().then(result => { flags.__debugResult=result;flags.__debugSettled=true },error => { flags.__debugError=String(error);flags.__debugSettled=true })
    })
    await page.waitForFunction(() => typeof (window as DebugFlags).__releaseDebugCompletion==='function')
    expect(await page.evaluate(() => (window as DebugFlags).__debugSettled)).toBe(false)
    await expect(page.getByTestId('cash-scene-available')).toHaveText('200 KRD')
    await expect(page.locator('[data-visit-id]')).toHaveCount(0)
    await expect(page.getByTestId('scene-notices').getByText('Купил',{exact:true})).toHaveCount(0)
    await page.evaluate(() => {
      const flags=window as DebugFlags
      flags.__holdDebugCompletion=false;flags.__releaseDebugCompletion!()
    })
    await expect.poll(() => page.evaluate(() => (window as DebugFlags).__debugSettled)).toBe(true)
    expect(await page.evaluate(() => (window as DebugFlags).__debugError)).toBeUndefined()
    const result=await page.evaluate(() => (window as DebugFlags).__debugResult!)
    expect(result).toEqual(applyAction(before,{type:'debug-add-customer'},config))
    expect(await stored(page)).toEqual(result)
    await expect(page.getByTestId('cash-scene-available')).toHaveText('206.5 KRD')
    await expect(page.locator('[data-visit-id]')).toHaveCount(1)
    await page.clock.runFor(1500)
    await expect(page.getByTestId('scene-notices').getByText('Купил',{exact:true})).toBeVisible()
    await expect(page.getByTestId('scene-notice').getByText('Вода × 1',{exact:true})).toBeVisible()
  })
}
