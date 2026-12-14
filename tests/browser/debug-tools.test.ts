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
  ...demoConfig, customerMotion:{randomMultiplier:{min:1,max:1}}, expenses:{ kiosk:[], store:[] },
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
async function setup(page:Page,state=progress(),settings:GameConfig=config) {
  await page.clock.install({ time:epoch })
  await page.clock.pauseAt(epoch)
  await page.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig=value },settings)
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

  test('debug-покупатели появляются на первом кадре в разные моменты минуты и продают только при прибытии',async ({page}) => {
    await setup(page)
    for(const offset of [0,23_000,58_900]) {
      await seed(page,progress());await requireDebug(page)
      const before=await stored(page)
      await page.clock.runFor(offset)
      const first=await page.evaluate(() => window.gameDebug!.addCustomer())
      const firstVisit=first.visitors!.find(visit => visit.id!=='scheduled-after-debug')!
      expect(firstVisit).toMatchObject({ locationId:before.selectedLocationId, day:0, status:'scheduled' })
      expect(firstVisit.minute).toBeCloseTo(540+offset/60_000+.025,8)
      expect(firstVisit.intent).toBeDefined()
      expect(first.location).toEqual(before.location)
      expect(first.entries).toEqual(before.entries)
      expect(first.visitors!.find(visit => visit.id==='scheduled-after-debug')).toEqual(before.visitors[0])
      const customer=page.locator(`[data-visit-id="${firstVisit.id}"]`)
      await page.clock.runFor(16)
      await expect(customer).toHaveAttribute('data-visit-phase','approach')
      const start=await customer.evaluate(element => getComputedStyle(element).transform)
      await expect(customer.locator('path[fill="#EEC586"]')).toHaveCount(0)
      await expect(page.getByTestId('cash-scene-available')).toHaveText('200 KRD')
      await expect(page.getByTestId('scene-notice')).toHaveCount(0)
      const second=await page.evaluate(() => window.gameDebug!.addCustomer())
      const visits=second.visitors!.filter(visit => visit.id!=='scheduled-after-debug')
      expect(visits).toHaveLength(2)
      expect(new Set(visits.map(visit => visit.id)).size).toBe(2)
      expect(visits.every(visit => visit.status==='scheduled')).toBe(true)
      await page.clock.runFor(734)
      expect(await customer.evaluate(element => getComputedStyle(element).transform)).not.toBe(start)
      const pending=await stored(page)
      expect(pending.location).toEqual(before.location)
      expect(pending.entries).toEqual(before.entries)
      await expect(customer.locator('path[fill="#EEC586"]')).toHaveCount(0)
      await expect(page.getByTestId('scene-notice')).toHaveCount(0)
      await page.clock.runFor(750)
      await expect(customer).toHaveAttribute('data-visit-phase','waiting')
      await expect(page.getByTestId('cash-scene-available')).toHaveText('206.5 KRD')
      await page.clock.runFor(16)
      await expect(page.getByTestId('cash-scene-available')).toHaveText('213 KRD')
      const committed:GameState=await stored(page)
      const completed=committed.visitors!.filter(visit => visit.status==='completed')
      expect(completed).toHaveLength(2)
      expect(committed.entries.filter(entry => entry.kind==='Продажа').map(entry => entry.visitId).sort()).toEqual(completed.map(visit => visit.id).sort())
      for(const visit of completed) {
        const node=page.locator(`[data-visit-id="${visit.id}"]`)
        await expect(node).toHaveAttribute('data-visit-phase','waiting')
        await expect(node.locator('path[fill="#EEC586"]')).toHaveCount(1)
      }
      await expect(page.getByTestId('scene-notices').getByText('Купил',{exact:true})).toHaveCount(2)
      await page.reload();await requireDebug(page)
      expect(await stored(page)).toEqual(committed)
      await expect(page.locator('[data-visit-id]')).toHaveCount(0)
      await expect(page.getByTestId('scene-notice')).toHaveCount(0)
    }
  })

  test('count делит последний товар один раз; гость без покупки приходит без пакета рядом с обычным посетителем',async ({page}) => {
    const state=progress()
    state.location!.products![0]!.lots=[{quantity:1,price:5}]
    state.visitors=[{id:'ordinary',locationId:state.selectedLocationId!,day:0,minute:541,status:'scheduled'}]
    await setup(page,state);await requireDebug(page)
    await page.clock.runFor(58_000)
    const before=await stored(page)
    const added=await page.evaluate(() => window.gameDebug!.addCustomer(2))
    const visits=added.visitors!.filter(visit => visit.id!=='ordinary')
    expect(visits).toHaveLength(2)
    expect(added.location).toEqual(before.location)
    expect(added.entries).toEqual(before.entries)
    await page.clock.runFor(16)
    for(const visit of visits) await expect(page.locator(`[data-visit-id="${visit.id}"]`)).toHaveAttribute('data-visit-phase','approach')
    await page.clock.runFor(1484)
    const arrived:GameState=await stored(page)
    expect(arrived.visitors!.filter(visit=>visit.status==='completed').map(visit=>visit.result!.outcome).sort()).toEqual(['purchase','unavailable'])
    expect(arrived.location!.products![0]!.lots.reduce((quantity,lot)=>quantity+lot.quantity,0)).toBe(0)
    expect(arrived.entries.filter(entry=>entry.kind==='Продажа')).toHaveLength(1)
    await expect(page.getByTestId('cash-scene-available')).toHaveText('206.5 KRD')
    expect(arrived.visitors!.find(visit=>visit.id==='ordinary')!.status).toBe('scheduled')
    for(const visit of arrived.visitors!.filter(visit=>visit.status==='completed')) {
      const node=page.locator(`[data-visit-id="${visit.id}"]`)
      await expect(node).toHaveAttribute('data-visit-phase','waiting')
      await expect(node.locator('path[fill="#EEC586"]')).toHaveCount(visit.result!.outcome==='purchase'?1:0)
    }
    await page.clock.runFor(500)
    const completed:GameState=await stored(page)
    expect(completed.visitors!.find(visit=>visit.id==='ordinary')).toMatchObject({minute:541,status:'completed',result:{outcome:'unavailable'}})
    await expect(page.locator('[data-visit-id="ordinary"]')).toHaveAttribute('data-visit-phase','waiting')
    await expect(page.locator('[data-visit-id="ordinary"] path[fill="#EEC586"]')).toHaveCount(0)
    expect(completed.entries.filter(entry=>entry.kind==='Продажа')).toHaveLength(1)
    await page.clock.runFor(4000)
    expect((await stored(page)).entries.filter((entry:{kind:string})=>entry.kind==='Продажа')).toHaveLength(1)
  })

  test('debug-гость без спроса сразу идёт и завершается без продажи, уведомления о покупке и пакета',async({page}) => {
    const noDemand:GameConfig={...config,retail:{...config.retail!,products:config.retail!.products.map(product=>({...product,demand:0}))}}
    const before=await setup(page,progress(),noDemand)
    await requireDebug(page)
    const added=await page.evaluate(()=>window.gameDebug!.addCustomer())
    const visit=added.visitors!.find(item=>item.id!=='scheduled-after-debug')!
    const node=page.locator(`[data-visit-id="${visit.id}"]`)
    await page.clock.runFor(16)
    await expect(node).toHaveAttribute('data-visit-phase','approach')
    await expect(node.locator('path[fill="#EEC586"]')).toHaveCount(0)
    await page.clock.runFor(1484)
    await expect(node).toHaveAttribute('data-visit-phase','waiting')
    const arrived:GameState=await stored(page)
    expect(arrived.visitors!.find((item:{id:string})=>item.id===visit.id)!.result!.outcome).toBe('no-demand')
    expect(arrived.location).toEqual(before.location)
    expect(arrived.entries).toEqual(before.entries)
    await expect(node.locator('path[fill="#EEC586"]')).toHaveCount(0)
    await expect(page.getByTestId('scene-notices').getByText('Купил',{exact:true})).toHaveCount(0)
    await page.clock.runFor(4000)
    expect((await stored(page)).entries).toEqual(before.entries)
  })

  test('смена скорости в пути сохраняет положение и масштабирует подход и уход общими часами',async({page}) => {
    await setup(page)
    await requireDebug(page)
    const added=await page.evaluate(() => window.gameDebug!.addCustomer())
    const visit=added.visitors!.find(item => item.id!=='scheduled-after-debug')!
    const customer=page.locator(`[data-visit-id="${visit.id}"]`)
    await page.clock.runFor(16)
    await expect(customer).toHaveAttribute('data-visit-phase','approach')
    const pending=await stored(page)
    const position=() => customer.evaluate(element => getComputedStyle(element).transform)
    const start=await position()
    await page.clock.runFor(734)
    const midway=await position()
    expect(midway).not.toBe(start)
    await setScale(page,2)
    expect(await position()).toBe(midway)
    await page.clock.runFor(350)
    await expect(customer).toHaveAttribute('data-visit-phase','approach')
    expect(await stored(page)).toEqual(pending)
    await expect(customer.locator('path[fill="#EEC586"]')).toHaveCount(0)
    await page.clock.runFor(25)
    await expect(customer).toHaveAttribute('data-visit-phase','waiting')
    await expect(customer.locator('path[fill="#EEC586"]')).toHaveCount(1)
    await expect(page.getByTestId('scene-notice').getByText('Купил',{exact:true})).toHaveCount(1)
    const committed=await stored(page)
    expect(committed.entries.filter((entry:{visitId?:string}) => entry.visitId===visit.id)).toHaveLength(1)
    await page.clock.runFor(766)
    await expect(customer).toHaveAttribute('data-visit-phase','leave')
    const leaving=await position()
    await page.clock.runFor(375)
    const halfwayOut=await position()
    expect(halfwayOut).not.toBe(leaving)
    await setScale(page,1)
    expect(await position()).toBe(halfwayOut)
    await page.clock.runFor(700)
    await expect(customer).toHaveAttribute('data-visit-phase','leave')
    await page.clock.runFor(100)
    await expect(customer).toHaveCount(0)
    expect(await stored(page)).toEqual(committed)
    await page.reload();await requireDebug(page)
    expect(await stored(page)).toEqual(committed)
    await expect(page.getByTestId('scene-notice')).toHaveCount(0)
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
    expect(result.visitors!.filter(visit => visit.id!=='scheduled-after-debug')).toMatchObject([{status:'scheduled',minute:540.025}])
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
    expect(result.visitors!.filter(visit=>visit.id!=='scheduled-after-debug')).toMatchObject([{status:'scheduled',minute:540.025}])
    expect(await stored(page)).toEqual(result)
    await expect(page.getByTestId('cash-scene-available')).toHaveText('200 KRD')
    expect(result.location).toEqual(before.location)
    expect(result.entries).toEqual(before.entries)
    await page.clock.runFor(16)
    await expect(page.locator('[data-visit-id]')).toHaveAttribute('data-visit-phase','approach')
    await expect(page.getByTestId('scene-notice')).toHaveCount(0)
    await page.clock.runFor(1484)
    await expect(page.getByTestId('cash-scene-available')).toHaveText('206.5 KRD')
    await expect(page.getByTestId('scene-notices').getByText('Купил',{exact:true})).toBeVisible()
    await expect(page.getByTestId('scene-notice').getByText('Вода × 1',{exact:true})).toBeVisible()
  })
}
