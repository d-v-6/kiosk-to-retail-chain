import { expect, test, type Page } from '@playwright/test'
import { applyAction } from '../../src/game-core/actions'
import { type GameConfig } from '../../src/game-core/game-config'
import { contractDemoConfig as demoConfig } from '../fixtures/retail-contract-config'
import { newGame } from '../../src/game-core/game-state'
import { instrumentStorage, seed, stored } from './audit-helpers'

const config:GameConfig = {
  ...demoConfig, customerMotion:{randomMultiplier:{min:1,max:1}}, expenses:{ kiosk:[], store:[] },
  retail:{ ...demoConfig.retail!,
    products:demoConfig.retail!.products.map(product => ({ ...product, demand:1, priceSensitivity:0 })),
    customersPerDay:{ kiosk:0, store:0 },
    time:{ ...demoConfig.retail!.time, dayRealSecondsPerHour:3600, nightRealSecondsPerHour:900 },
  },
}
const epoch = new Date('2026-12-10T09:00:00Z')
async function setupSimulation(page:Page, options:{ minutes?:number[]; waterStock?:number; demand?:'none'|'mixed'; level?:'kiosk'|'store' } = {}) {
  const settings:GameConfig = options.demand ? {
    ...config,retail:{...config.retail!,products:config.retail!.products.map(product => ({
      ...product,demand:options.demand === 'mixed' && product.id === 'water' ? .5 : 0,
    }))},
  } : config
  await page.clock.install({ time:epoch })
  await page.clock.pauseAt(epoch)
  await page.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig = value }, settings)
  await page.goto('/')
  await expect(page.getByTestId('owner')).toHaveText('1000')
  let state = newGame(settings.ownerStart, { initialMinute:539, randomSeed:1 })
  state = applyAction(state, { type:'open' }, settings)
  state = applyAction(state, { type:'transfer', direction:'in', amount:400 }, settings)
  if(options.level === 'store') state = applyAction(state,{type:'upgrade'},settings)
  const water = state.location!.products!.find(product => product.productId === 'water')!
  water.lots = [{ quantity:options.waterStock ?? 5, price:5 }]
  water.futureMarkup = 0
  state.visitors = (options.minutes ?? [541,542]).map((minute, index) => ({ id:`fixture-visit-${index}`, locationId:state.selectedLocationId!, day:0, minute, status:'scheduled' as const }))
  await seed(page, state)
  await expect(page.getByTestId('game-clock')).toContainText('08:59')
  return state
}

function overlaps(a:{x:number;y:number;width:number;height:number},b:{x:number;y:number;width:number;height:number}) {
  return a.x < b.x+b.width && a.x+a.width > b.x && a.y < b.y+b.height && a.y+a.height > b.y
}
async function noticeGeometry(page:Page) {
  return page.evaluate(() => {
    const scene = document.querySelector('[data-testid="store-scene"]')!
    const box = (element:Element) => {
      const {x,y,width,height} = element.getBoundingClientRect()
      return {x,y,width,height}
    }
    return {
      scene:box(scene), cards:[...scene.querySelectorAll('[data-testid="scene-notice"]')].map(box),
      hud:[...scene.querySelectorAll('[data-testid="scene-actions"] button,[data-testid="game-clock"],.svg-scene-point')].map(box).filter(rect => rect.width>0 && rect.height>0),
    }
  })
}
function assertNoticeGeometry({scene,cards,hud}:Awaited<ReturnType<typeof noticeGeometry>>) {
  for(const [index,box] of cards.entries()) {
    expect(box.width).toBeGreaterThan(0)
    expect(box.height).toBeGreaterThan(0)
    expect(box.x).toBeGreaterThanOrEqual(scene.x-.5)
    expect(box.y).toBeGreaterThanOrEqual(scene.y-.5)
    expect(box.x+box.width).toBeLessThanOrEqual(scene.x+scene.width+.5)
    expect(box.y+box.height).toBeLessThanOrEqual(scene.y+scene.height+.5)
    for(const other of cards.slice(index+1)) expect(overlaps(box,other),JSON.stringify({box,other})).toBe(false)
    for(const control of hud) expect(overlaps(box,control),JSON.stringify({box,control})).toBe(false)
  }
}
async function assertNoticeBounds(page:Page,count:number) {
  await expect(page.getByTestId('scene-notice')).toHaveCount(count)
  assertNoticeGeometry(await noticeGeometry(page))
}
async function sampleNoticeTransitions(page:Page,milliseconds:number) {
  // Read actual card and HUD rectangles through compact→mixed insertion,
  // resize and outgoing-card removal, including the former 220ms animation.
  for(let elapsed=0;elapsed<milliseconds;) {
    const step = Math.min(20,milliseconds-elapsed)
    await page.clock.runFor(step)
    assertNoticeGeometry(await noticeGeometry(page))
    elapsed += step
  }
}

async function enterWaiting(page:Page, id:string, message:string, lines:string[], caption?:string) {
  const customer = page.locator(`[data-visit-id="${id}"]`)
  const notify = page.getByTestId('scene-notices')
  await expect(customer).toHaveAttribute('data-visit-phase','waiting')
  await expect(notify.getByText(message, { exact:true })).toBeVisible()
  for(const line of lines)await expect(notify.getByTestId('scene-notice').getByText(line,{exact:true})).toBeVisible()
  if (caption) await expect(notify.getByText(caption, { exact:true })).toBeVisible()
  await expect(notify).toHaveCSS('pointer-events','none')
  const sceneBox=await page.getByTestId('store-scene').boundingBox(),anchorBox=await notify.boundingBox()
  expect(sceneBox).not.toBeNull();expect(anchorBox).not.toBeNull()
  expect(anchorBox!.width).toBe(0);expect(anchorBox!.height).toBe(0)
  expect(anchorBox!.x).toBeCloseTo(sceneBox!.x+sceneBox!.width/2,0)
  expect(anchorBox!.y).toBeCloseTo(sceneBox!.y+sceneBox!.height/2,0)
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

  const approaching=page.locator('[data-visit-id="fixture-visit-0"]')
  await expect(approaching).toHaveCount(0)
  await page.clock.runFor(58_500)
  await expect(approaching).toHaveAttribute('data-visit-phase','approach')
  const pending=await stored(page)
  expect(pending.location).toEqual(opening.location)
  expect(pending.entries).toEqual(opening.entries)
  const startTransform=await approaching.evaluate(element => getComputedStyle(element).transform)
  await page.clock.runFor(750)
  expect(await stored(page)).toEqual(pending)
  expect(await approaching.evaluate(element => getComputedStyle(element).transform)).not.toBe(startTransform)
  await expect(approaching).toHaveAttribute('data-visit-phase','approach')
  await expect(page.getByTestId('scene-sale')).toHaveCount(0)
  await expect(page.getByTestId('scene-notice')).toHaveCount(0)
  await page.clock.fastForward(750)
  await expect(page.getByTestId('game-clock')).toContainText('09:01')
  const first = await stored(page)
  expect(first.location.cash).toBe(405)
  expect(first.location.products.find((product:any) => product.productId === 'water').lots[0].quantity).toBe(4)
  expect(first.location.products.find((product:any) => product.productId === 'juice').lots).toEqual([])
  expect(first.visitors.map((visit:any) => visit.status)).toEqual(['completed','scheduled'])
  expect(first.entries.filter((entry:any) => entry.kind === 'Продажа')).toHaveLength(1)
  const firstVisit = first.visitors.find((visit:{id:string}) => visit.id === 'fixture-visit-0')
  expect(firstVisit).toMatchObject({ locationId:first.selectedLocationId, day:0, minute:541, status:'completed', result:{ outcome:'purchase', amount:5, items:[
    { productId:'water', name:'Вода', requested:1, sold:1, unfulfilled:0, unitPrice:5, amount:5 },
    { productId:'juice', name:'Сок', requested:1, sold:0, unfulfilled:1, unitPrice:10.4, amount:0 },
  ] } })
  const visitSales = first.entries.filter((entry:{visitId?:string}) => entry.visitId === firstVisit.id)
  expect(visitSales).toHaveLength(1)
  expect(firstVisit.result.entryIds).toEqual(visitSales.map((entry:{id:string}) => entry.id))
  expect(first.minute).toBe(541)
  await enterWaiting(page, 'fixture-visit-0', 'Купил', ['Вода × 1','Не хватило Сок × 1'], '5 KRD')
  await expect(page.getByTestId('scene-sale')).toBeVisible()
  expect(await stored(page)).toEqual(first)

  await page.reload()
  await expect(page.getByTestId('game-clock')).toContainText('09:01')
  expect(await stored(page)).toEqual(first)
  await expect(page.getByText('Купил', { exact:true })).toHaveCount(0)
  await expect(page.getByTestId('scene-sale')).toHaveCount(0)
  await page.clock.fastForward(60000)
  await expect(page.getByTestId('game-clock')).toContainText('09:02')
  const second = await stored(page)
  expect(second.location.cash).toBe(410)
  expect(second.visitors.every((visit:any) => visit.status === 'completed')).toBe(true)
  expect(second.entries.filter((entry:any) => entry.kind === 'Продажа')).toHaveLength(2)
  expect(second.visitors.find((visit:{id:string}) => visit.id === 'fixture-visit-0')).toEqual(firstVisit)
  expect(second.visitors.find((visit:{id:string}) => visit.id === 'fixture-visit-1').result.amount).toBe(5)
  await page.reload()
  await expect(page.getByTestId('game-clock')).toContainText('09:02')
  await page.clock.fastForward(60000)
  await expect(page.getByTestId('game-clock')).toContainText('09:03')
  const after = await stored(page)
  expect(after.location.cash).toBe(410)
  expect(after.entries).toEqual(second.entries)
  await page.clock.fastForward(537 * 60000)
  // Frozen timers can outrun the asynchronous IndexedDB completion. Give the
  // following callback a turn to consume the already captured elapsed segment.
  await stored(page)
  await page.clock.runFor(1000)
  await expect(page.getByTestId('game-clock')).toContainText('18:00')
  await expect(page.getByTestId('store-scene')).toHaveAttribute('data-time-of-day', 'evening')
  const closed = await stored(page)
  expect(closed.location.cash).toBe(410)
  expect(closed.entries.filter((entry:any) => entry.kind === 'Продажа').every((entry:any) => entry.hour >= 9 && entry.hour < 18)).toBe(true)
  await page.clock.fastForward(15000)
  await expect(page.getByTestId('game-clock')).toContainText('18:01')
  const night = await stored(page)
  expect(night.location.cash).toBe(closed.location.cash)
  expect(night.entries).toEqual(closed.entries)
})

test('reload на подходе сохраняет намерение и длительности без повторного RNG или продажи',async({page}) => {
  await setupSimulation(page,{minutes:[541]})
  await page.clock.fastForward(15_000)
  await expect(page.getByTestId('game-clock')).toContainText('09:00')
  await page.clock.runFor(59_250)
  const customer=page.locator('[data-visit-id="fixture-visit-0"]')
  await expect(customer).toHaveAttribute('data-visit-phase','approach')
  const pending=await stored(page)
  expect(pending.location.cash).toBe(400)
  await page.reload()
  await expect(page.getByTestId('game-clock')).toContainText('09:00')
  expect(await stored(page)).toEqual(pending)
  await expect(page.getByTestId('scene-notice')).toHaveCount(0)
  // Finish the first render frame after the loading overlay is removed.
  await page.clock.runFor(16)
  // The checkpoint restores the guest now, without replaying a minute of time.
  await expect(customer).toHaveAttribute('data-visit-phase','approach')
  await expect(customer.locator('path[fill="#EEC586"]')).toHaveCount(0)
  await page.clock.runFor(734)
  expect(await stored(page)).toEqual(pending)
  await expect(customer).toHaveAttribute('data-visit-phase','approach')
  await page.clock.runFor(750)
  await enterWaiting(page,'fixture-visit-0','Купил',['Вода × 1','Не хватило Сок × 1'],'5 KRD')
  const arrived=await stored(page)
  expect(arrived.randomState).toBe(pending.randomState)
  expect(arrived.visitors[0].motion).toEqual(pending.visitors[0].motion)
  expect(arrived.entries.filter((entry:{visitId?:string}) => entry.visitId==='fixture-visit-0')).toHaveLength(1)
  await page.clock.runFor(3500)
  await expect(customer).toHaveCount(0)
  expect(await stored(page)).toEqual(arrived)
})

test('ошибка фоновой записи останавливает часы и не показывает неподтверждённую покупку', async ({ page }) => {
  await instrumentStorage(page)
  await setupSimulation(page)
  await page.clock.fastForward(15000)
  await expect(page.getByTestId('game-clock')).toContainText('09:00')
  await page.clock.runFor(58_500)
  await expect(page.locator('[data-visit-id="fixture-visit-0"]')).toHaveAttribute('data-visit-phase','approach')
  const before = await stored(page)
  await page.evaluate(() => { (window as Window & { __storageFault?:boolean }).__storageFault = true })
  await page.clock.fastForward(1500)
  await expect(page.getByRole('alert')).toContainText('Не удалось сохранить игру')
  await expect(page.getByTestId('game-clock')).toContainText('09:00')
  await expect(page.getByTestId('cash-scene-available')).toHaveText('400 KRD')
  await expect(page.getByText('Купил', { exact:true })).toHaveCount(0)
  await expect(page.getByTestId('scene-sale')).toHaveCount(0)
  expect(await stored(page)).toEqual(before)
  await page.clock.fastForward(600000)
  expect(await stored(page)).toEqual(before)
  await page.evaluate(() => { (window as Window & { __storageFault?:boolean }).__storageFault = false })
  await page.reload()
  await expect(page.getByTestId('game-clock')).toContainText('09:00')
  await page.clock.runFor(16)
  await expect(page.locator('[data-visit-id="fixture-visit-0"]')).toHaveAttribute('data-visit-phase','approach')
  await page.clock.fastForward(1484)
  await expect(page.getByTestId('game-clock')).toContainText('09:01')
  const recovered = await stored(page)
  expect(recovered.location.cash).toBe(405)
  expect(recovered.visitors.find((visit:{id:string}) => visit.id === 'fixture-visit-0')).toMatchObject({ status:'completed', result:{ outcome:'purchase', amount:5 } })
  expect(recovered.entries.filter((entry:{visitId?:string}) => entry.visitId === 'fixture-visit-0')).toHaveLength(1)
  await enterWaiting(page, 'fixture-visit-0', 'Купил', ['Вода × 1','Не хватило Сок × 1'], '5 KRD')
  expect(await stored(page)).toEqual(recovered)
  await page.reload()
  expect(await stored(page)).toEqual(recovered)
  await expect(page.getByTestId('scene-sale')).toHaveCount(0)
})

test('задержанный arrival commit удерживает покупателя перед прилавком без преждевременного результата',async({page}) => {
  await page.addInitScript(() => {
    const flags=window as Window & {__holdArrival?:boolean;__releaseArrival?:()=>void}
    const descriptor=Object.getOwnPropertyDescriptor(IDBTransaction.prototype,'oncomplete')!
    Object.defineProperty(IDBTransaction.prototype,'oncomplete',{configurable:true,get:descriptor.get!,set(handler) {
      descriptor.set!.call(this,function(this:IDBTransaction,event:Event) {
        if(flags.__holdArrival&&this.mode==='readwrite')flags.__releaseArrival=()=>handler?.call(this,event)
        else handler?.call(this,event)
      })
    }})
  })
  await setupSimulation(page,{minutes:[541]})
  await page.clock.fastForward(15_000)
  await expect(page.getByTestId('game-clock')).toContainText('09:00')
  await page.clock.runFor(59_000)
  const customer=page.locator('[data-visit-id="fixture-visit-0"]')
  await expect(customer).toHaveAttribute('data-visit-phase','approach')
  await page.evaluate(() => {(window as Window & {__holdArrival?:boolean}).__holdArrival=true})
  await page.clock.runFor(1000)
  await page.waitForFunction(() => typeof(window as Window & {__releaseArrival?:unknown}).__releaseArrival==='function')
  await page.clock.runFor(20)
  const held=await customer.evaluate(element => getComputedStyle(element).transform)
  await page.clock.runFor(5000)
  await expect(customer).toHaveAttribute('data-visit-phase','approach')
  expect(await customer.evaluate(element => getComputedStyle(element).transform)).toBe(held)
  await expect(customer.locator('path[fill="#EEC586"]')).toHaveCount(0)
  await expect(page.getByTestId('cash-scene-available')).toHaveText('400 KRD')
  await expect(page.getByTestId('scene-notice')).toHaveCount(0)
  await page.evaluate(() => {
    const flags=window as Window & {__holdArrival?:boolean;__releaseArrival?:()=>void}
    flags.__holdArrival=false;flags.__releaseArrival!()
  })
  await enterWaiting(page,'fixture-visit-0','Купил',['Вода × 1','Не хватило Сок × 1'],'5 KRD')
  await expect(page.getByTestId('cash-scene-available')).toHaveText('405 KRD')
  await expect(customer.locator('path[fill="#EEC586"]')).toHaveCount(1)
  const committed=await stored(page)
  expect(committed.location.products.find((product:{productId:string}) => product.productId==='water').lots[0].quantity).toBe(4)
  expect(committed.entries.filter((entry:{visitId?:string}) => entry.visitId==='fixture-visit-0')).toHaveLength(1)
  await page.clock.runFor(3500)
  expect(await stored(page)).toEqual(committed)
  await expect(customer).toHaveCount(0)
})

test('два визита прибывают одновременно и делят последний остаток без повторов при reload', async ({ page }) => {
  await setupSimulation(page, { minutes:[541,541], waterStock:1 })
  await page.evaluate(() => {
    const target = document.querySelector('[data-scene-layer="transaction"]')!
    const observed = window as Window & { __shownVisitIds?:string[] }
    observed.__shownVisitIds = []
    new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof Element && node.matches('[data-visit-id]')) observed.__shownVisitIds!.push(node.getAttribute('data-visit-id')!)
      }
    }).observe(target, { childList:true, subtree:true })
  })
  await page.clock.fastForward(15000)
  await expect(page.getByTestId('game-clock')).toContainText('09:00')
  await page.clock.fastForward(60000)
  await expect(page.getByTestId('game-clock')).toContainText('09:01')
  const committed = await stored(page)
  expect(committed.visitors).toHaveLength(2)
  expect(committed.visitors).toMatchObject([
    { id:'fixture-visit-0', status:'completed', result:{ outcome:'purchase', amount:5 } },
    { id:'fixture-visit-1', status:'completed', result:{ outcome:'unavailable', amount:0 } },
  ])
  expect(committed.location.cash).toBe(405)
  expect(committed.entries.filter((entry:{kind:string}) => entry.kind === 'Продажа')).toHaveLength(1)
  for(const id of ['fixture-visit-0','fixture-visit-1']) await expect(page.locator(`[data-visit-id="${id}"]`)).toHaveAttribute('data-visit-phase','waiting')
  await expect(page.locator('[data-visit-id="fixture-visit-0"] path[fill="#EEC586"]')).toHaveCount(1)
  await expect(page.locator('[data-visit-id="fixture-visit-1"] path[fill="#EEC586"]')).toHaveCount(0)
  await expect(page.getByTestId('scene-notices').getByText('Купил',{exact:true})).toBeVisible()
  await expect(page.getByTestId('scene-notice').getByText('Не хватило Сок × 1',{exact:true})).toBeVisible()
  const refused=page.getByTestId('scene-notice').filter({has:page.getByText('Не хватило',{exact:true})})
  await expect(refused.getByText('Вода × 1',{exact:true})).toBeVisible()
  await expect(refused.getByText('Сок × 1',{exact:true})).toBeVisible()
  await page.clock.runFor(250)
  await assertNoticeBounds(page,2)
  await page.clock.runFor(1266)
  for(const id of ['fixture-visit-0','fixture-visit-1']) await expect(page.locator(`[data-visit-id="${id}"]`)).toHaveAttribute('data-visit-phase','leave')
  expect(await page.evaluate(() => (window as Window & { __shownVisitIds?:string[] }).__shownVisitIds)).toEqual(['fixture-visit-0','fixture-visit-1'])
  expect(await stored(page)).toEqual(committed)
  await page.reload()
  expect(await stored(page)).toEqual(committed)
  await expect(page.locator('[data-visit-id]')).toHaveCount(0)
  await expect(page.getByText(/^(Купил|Не хватило)$/)).toHaveCount(0)
})

test('пустые полки: неудовлетворённый спрос и unavailable сохраняются без списания и без replay', async ({ page }) => {
  await setupSimulation(page, { minutes:[541], waterStock:0 })
  await page.clock.fastForward(15000)
  await expect(page.getByTestId('game-clock')).toContainText('09:00')
  const before = await stored(page)
  await page.clock.fastForward(60000)
  await expect(page.getByTestId('game-clock')).toContainText('09:01')
  const committed = await stored(page)
  expect(committed.location.cash).toBe(400)
  expect(committed.entries).toEqual(before.entries)
  expect(committed.visitors[0]).toMatchObject({ id:'fixture-visit-0', day:0, minute:541, status:'completed', result:{ outcome:'unavailable', amount:0, entryIds:[], items:[
    { productId:'water', requested:1, sold:0, unfulfilled:1, amount:0 },
    { productId:'juice', requested:1, sold:0, unfulfilled:1, amount:0 },
  ] } })
  expect(committed.location.products.map((product:{demand:unknown}) => product.demand)).toEqual([[{ day:0, sold:0, unfulfilled:1 }],[{ day:0, sold:0, unfulfilled:1 }]])
  expect(committed.location.popularity).toBe(before.location.popularity)
  await expect(page.getByTestId('scene-visitor')).toHaveAttribute('data-visit-id','fixture-visit-0')
  await enterWaiting(page, 'fixture-visit-0', 'Не хватило', ['Вода × 1','Сок × 1'])
  expect(await stored(page)).toEqual(committed)
  await page.reload()
  expect(await stored(page)).toEqual(committed)
  await expect(page.locator('[data-visit-id]')).toHaveCount(0)
})


for(const {level,viewport} of [
  {level:'kiosk' as const,viewport:{width:1440,height:900}},
  {level:'store' as const,viewport:{width:320,height:400}},
]) {
  test(`три визита: персонажи и mixed-карточки разделены, каждый результат точен ${level}`,async({page}) => {
    await page.setViewportSize(viewport)
    await setupSimulation(page,{minutes:[541,541,541],waterStock:1,demand:'mixed',level})
    await page.clock.fastForward(15000)
    await expect(page.getByTestId('game-clock')).toContainText('09:00')
    await page.clock.fastForward(60000)
    await expect(page.getByTestId('game-clock')).toContainText('09:01')
    const committed = await stored(page)
    expect(committed.visitors.map((visit:{result:{outcome:string;amount:number}}) => [visit.result.outcome,visit.result.amount])).toEqual([
      ['purchase',5],['no-demand',0],['unavailable',0],
    ])
    expect(committed.location.cash).toBe(level === 'store' ? 205 : 405)
    expect(committed.entries.filter((entry:{kind:string}) => entry.kind === 'Продажа')).toHaveLength(1)
    expect(committed.visitors[1].result).toEqual({outcome:'no-demand',items:[],amount:0,entryIds:[]})
    expect(committed.visitors[2].result).toMatchObject({outcome:'unavailable',amount:0,entryIds:[],items:[{productId:'water',requested:1,sold:0,unfulfilled:1,amount:0}]})

    // Results arrive together; sample mixed-card insertion while all customers wait.
    await sampleNoticeTransitions(page,250)
    const characters = page.locator('[data-visit-id]')
    await expect(characters).toHaveCount(3)
    for(let index=0;index<3;index++) await expect(page.locator(`[data-visit-id="fixture-visit-${index}"]`)).toHaveAttribute('data-visit-phase','waiting')
    const bodies = page.locator('[data-visit-id] > g')
    const characterBoxes = await bodies.evaluateAll(elements => elements.map(element => {
      const {x,y,width,height} = element.getBoundingClientRect()
      return {x,y,width,height}
    }))
    expect(characterBoxes).toHaveLength(3)
    for(const [index,box] of characterBoxes.entries()) {
      expect(box.width).toBeGreaterThan(0)
      for(const other of characterBoxes.slice(index+1)) expect(overlaps(box,other)).toBe(false)
    }
    const positions = await bodies.evaluateAll(elements => elements.map(element => element.getAttribute('transform')))
    const cards = page.getByTestId('scene-notice')
    const bought = cards.filter({has:page.getByText('Купил',{exact:true})})
    const empty = cards.filter({has:page.getByText('Ушёл без покупки',{exact:true})})
    const unavailable = cards.filter({has:page.getByText('Не хватило',{exact:true})})
    await expect(bought.getByText('Вода × 1',{exact:true})).toBeVisible()
    await expect(bought.getByText('5 KRD',{exact:true})).toBeVisible()
    await expect(empty).toHaveAttribute('data-notice-compact','true')
    await expect(empty.getByText('Ушёл без покупки',{exact:true})).toBeVisible()
    await expect(unavailable.getByText('Вода × 1',{exact:true})).toBeVisible()
    await expect(page.locator('[data-notice-layout="mixed"]')).toHaveCount(3)
    await assertNoticeBounds(page,3)
    const announcements = page.getByRole('log',{name:'События покупателей',exact:true})
    await expect(announcements).toContainText('Купил. Вода × 1. 5 KRD')
    await expect(announcements).toContainText('Ушёл без покупки')
    await expect(announcements).toContainText('Не хватило. Вода × 1')

    // Continue through the oldest card's removal and the resulting stack resize.
    await sampleNoticeTransitions(page,1500)
    await expect(page.locator('[data-visit-id="fixture-visit-0"]')).toHaveAttribute('data-visit-phase','leave')
    expect(await bodies.evaluateAll(elements => elements.map(element => element.getAttribute('transform')))).toEqual(positions)
    expect(await stored(page)).toEqual(committed)
    await page.reload()
    expect(await stored(page)).toEqual(committed)
    await expect(page.locator('[data-visit-id]')).toHaveCount(0)
    await expect(page.getByTestId('scene-notice')).toHaveCount(0)
  })
}

test('визит без спроса: compact-карточка над HUD, полный текст без фиктивной продажи и replay',async({page}) => {
  await page.setViewportSize({width:568,height:320})
  await setupSimulation(page,{minutes:[541],demand:'none'})
  await page.clock.fastForward(15000)
  await expect(page.getByTestId('game-clock')).toContainText('09:00')
  const before = await stored(page)
  await page.clock.fastForward(60000)
  await expect(page.getByTestId('game-clock')).toContainText('09:01')
  const committed = await stored(page)
  expect(committed.visitors[0].result).toEqual({outcome:'no-demand',items:[],amount:0,entryIds:[]})
  expect(committed.location.cash).toBe(400)
  expect(committed.entries).toEqual(before.entries)
  expect(committed.location.products).toEqual(before.location.products)
  await page.clock.runFor(250)
  const compact = page.getByTestId('scene-notice')
  await expect(compact).toHaveCount(1)
  await expect(compact).toHaveAttribute('data-notice-compact','true')
  await expect(compact.getByText('Ушёл без покупки',{exact:true})).toBeVisible()
  await expect(compact.getByText(/KRD/)).toHaveCount(0)
  await expect(page.locator('[data-notice-layout="compact"]')).toHaveCount(1)
  await expect(page.getByTestId('scene-sale')).toHaveCount(0)
  await expect(page.getByRole('log',{name:'События покупателей',exact:true})).toHaveText('Ушёл без покупки')
  await assertNoticeBounds(page,1)
  const scene = (await page.getByTestId('store-scene').boundingBox())!, card = (await compact.boundingBox())!
  expect(card.width).toBe(160)
  expect(card.y+card.height/2).toBeCloseTo(scene.y+scene.height-76,0)
  expect(overlaps(card,(await page.getByTestId('game-clock').boundingBox())!)).toBe(false)
  expect(await stored(page)).toEqual(committed)
  await page.reload()
  expect(await stored(page)).toEqual(committed)
  await expect(page.locator('[data-visit-id]')).toHaveCount(0)
  await expect(page.getByTestId('scene-notice')).toHaveCount(0)
})

test('reduced motion сохраняет неподвижного идущего покупателя до однократного прибытия',async({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'})
  await setupSimulation(page,{minutes:[541]})
  await page.clock.fastForward(15_000)
  await expect(page.getByTestId('game-clock')).toContainText('09:00')
  const customer=page.locator('[data-visit-id="fixture-visit-0"]')
  await expect(customer).toHaveCount(0)
  await page.clock.runFor(58_500)
  await expect(customer).toHaveAttribute('data-visit-phase','approach')
  const pending=await stored(page)
  const transform=await customer.evaluate(element => getComputedStyle(element).transform)
  const lane=await customer.locator(':scope > g').getAttribute('transform')
  await page.clock.runFor(750)
  expect(await customer.evaluate(element => getComputedStyle(element).transform)).toBe(transform)
  expect(await stored(page)).toEqual(pending)
  await expect(page.getByTestId('scene-notice')).toHaveCount(0)
  await page.clock.fastForward(750)
  await expect(page.getByTestId('game-clock')).toContainText('09:01')
  await expect(customer).toHaveAttribute('data-visit-phase','waiting')
  expect(await customer.locator(':scope > g').getAttribute('transform')).toBe(lane)
  await expect(page.getByTestId('scene-notice').getByText('Купил',{exact:true})).toHaveCount(1)
  const arrived=await stored(page)
  expect(arrived.location.cash).toBe(405)
  expect(arrived.entries.filter((entry:{visitId?:string}) => entry.visitId==='fixture-visit-0')).toHaveLength(1)
  await page.reload()
  expect(await stored(page)).toEqual(arrived)
  await expect(page.getByTestId('scene-notice')).toHaveCount(0)
})
