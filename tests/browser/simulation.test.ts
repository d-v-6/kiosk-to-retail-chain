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
async function setupSimulation(page:Page, options:{ minutes?:number[]; waterStock?:number } = {}) {
  await page.clock.install({ time:epoch })
  await page.clock.pauseAt(epoch)
  await page.addInitScript(value => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig = value }, config)
  await page.goto('/')
  await expect(page.getByTestId('owner')).toHaveText('1000')
  let state = newGame(config.ownerStart, { initialMinute:539, randomSeed:1 })
  state = applyAction(state, { type:'open' }, config)
  state = applyAction(state, { type:'transfer', direction:'in', amount:400 }, config)
  const water = state.location!.products!.find(product => product.productId === 'water')!
  water.lots = [{ quantity:options.waterStock ?? 5, price:5 }]
  water.futureMarkup = 0
  state.visitors = (options.minutes ?? [541,542]).map((minute, index) => ({ id:`fixture-visit-${index}`, locationId:state.selectedLocationId!, day:0, minute, status:'scheduled' as const }))
  await seed(page, state)
  await expect(page.getByTestId('game-clock')).toContainText('08:59')
  return state
}
async function enterWaiting(page:Page, id:string, message:string, lines:string[], caption?:string) {
  const customer = page.locator(`[data-visit-id="${id}"]`)
  const notify = page.getByTestId('scene-notices')
  await expect(customer).toHaveAttribute('data-visit-phase','approach')
  await expect(notify.getByText(message, { exact:true })).toHaveCount(0)
  await page.clock.runFor(1500)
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

  await page.clock.fastForward(60000)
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
  await expect(page.getByText('Купил', { exact:true })).toHaveCount(0)
  await expect(page.getByTestId('scene-sale')).toHaveCount(0)
  expect(await stored(page)).toEqual(before)
  await page.clock.fastForward(600000)
  expect(await stored(page)).toEqual(before)
  await page.evaluate(() => { (window as Window & { __storageFault?:boolean }).__storageFault = false })
  await page.reload()
  await expect(page.getByTestId('game-clock')).toContainText('09:00')
  await page.clock.fastForward(60000)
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

test('два визита в одну минуту: второй подходит через 500 мс параллельно первому, результаты не повторяются при reload', async ({ page }) => {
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
  await expect(page.locator('[data-visit-id="fixture-visit-0"]')).toHaveAttribute('data-visit-phase','approach')
  await expect(page.locator('[data-visit-id="fixture-visit-1"]')).toHaveCount(0)
  await page.clock.runFor(499)
  await expect(page.locator('[data-visit-id="fixture-visit-1"]')).toHaveCount(0)
  await page.clock.runFor(1)
  await expect(page.locator('[data-visit-id="fixture-visit-0"]')).toHaveAttribute('data-visit-phase','approach')
  await expect(page.locator('[data-visit-id="fixture-visit-1"]')).toHaveAttribute('data-visit-phase','approach')
  await page.clock.runFor(1000)
  await expect(page.locator('[data-visit-id="fixture-visit-0"]')).toHaveAttribute('data-visit-phase','waiting')
  await expect(page.locator('[data-visit-id="fixture-visit-1"]')).toHaveAttribute('data-visit-phase','approach')
  await expect(page.getByTestId('scene-notices').getByText('Купил',{exact:true})).toBeVisible()
  await expect(page.getByTestId('scene-notice').getByText('Вода × 1',{exact:true})).toBeVisible()
  await expect(page.getByTestId('scene-notice').getByText('Не хватило Сок × 1',{exact:true})).toBeVisible()
  await page.clock.runFor(500)
  await expect(page.locator('[data-visit-id="fixture-visit-1"]')).toHaveAttribute('data-visit-phase','waiting')
  const refused=page.getByTestId('scene-notice').filter({has:page.getByText('Не хватило',{exact:true})})
  await expect(refused.getByText('Вода × 1',{exact:true})).toBeVisible()
  await expect(refused.getByText('Сок × 1',{exact:true})).toBeVisible()
  await page.clock.runFor(1000)
  await expect(page.locator('[data-visit-id="fixture-visit-0"]')).toHaveAttribute('data-visit-phase','leave')
  await expect(page.locator('[data-visit-id="fixture-visit-1"]')).toHaveAttribute('data-visit-phase','waiting')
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
