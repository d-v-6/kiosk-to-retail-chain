import {openInitialLocation} from './hud-helpers'
import { expect, test } from '@playwright/test'
import { setup, stored, seed, tabTo } from './audit-helpers'
import { closeHud, openHud, visibleFocus, type HudArea } from './hud-helpers'

async function noPageOverflow(page: import('@playwright/test').Page) {
  expect(await page.evaluate(() => ({width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,bodyWidth:document.body.scrollWidth,bodyHeight:document.body.scrollHeight,x:scrollX,y:scrollY,viewportWidth:innerWidth,viewportHeight:innerHeight}))).toEqual(expect.objectContaining({x:0,y:0}))
  const dimensions = await page.evaluate(() => [document.documentElement.scrollWidth,document.documentElement.scrollHeight,document.body.scrollWidth,document.body.scrollHeight,innerWidth,innerHeight])
  expect(dimensions[0]).toBeLessThanOrEqual(dimensions[4]!)
  expect(dimensions[1]).toBeLessThanOrEqual(dimensions[5]!)
  expect(dimensions[2]).toBeLessThanOrEqual(dimensions[4]!)
  expect(dimensions[3]).toBeLessThanOrEqual(dimensions[5]!)
}

for (const viewport of [{width:1440,height:900},{width:390,height:844},{width:390,height:568},{width:844,height:390},{width:320,height:568},{width:320,height:400}]) {
  test(`HUD fits ${viewport.width}×${viewport.height}; all dialogs, Escape and focus return`, async ({page},testInfo) => {
    await page.setViewportSize(viewport)
    await setup(page)
    await noPageOverflow(page)
    await openInitialLocation(page)
    await expect(page.getByRole('combobox',{name:'Выбранная точка',exact:true,includeHidden:true})).toHaveValue(/Ларёк/)
    expect((await page.getByTestId('store-scene').boundingBox())!.height).toBeGreaterThan(viewport.height * 0.3)
    for (const button of await page.getByRole('navigation',{name:'Действия магазина'}).getByRole('button').all()) {
      const box = (await button.boundingBox())!
      expect(box.y).toBeGreaterThanOrEqual(0)
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height)
    }
    await noPageOverflow(page)
    const snapshot = await stored(page)
    for (const area of ['Касса','Торговля','Настройки','Автозаказ','Прогноз','Итоги','Журнал'] satisfies HudArea[]) {
      await openHud(page,area)
      await expect(page.getByRole('dialog')).toHaveAttribute('aria-modal','true')
      await expect.poll(() => page.getByRole('dialog').evaluate(el=>el.contains(document.activeElement))).toBe(true)
      for (let i=0;i<20;i++) {
        await page.keyboard.press('Tab')
        // A real browser-chrome Tab stop makes document.hasFocus() false.
        // While this document owns focus, no background node may receive it.
        const focus = await page.getByRole('dialog').evaluate(el=>({inside:el.contains(document.activeElement),documentFocused:document.hasFocus()}))
        if(focus.documentFocused)expect(focus.inside).toBe(true)
        else {
          await page.keyboard.press('Tab')
          await expect.poll(() => page.getByRole('dialog').evaluate(el=>el.contains(document.activeElement))).toBe(true)
        }
      }
      await noPageOverflow(page)
      await closeHud(page)
      await expect(area==='Настройки'?page.getByRole('button',{name:/^Сводка точки /}):page.getByRole('button',{name:['Журнал','Итоги','Прогноз'].includes(area)?'Статистика':area,exact:true})).toBeFocused()
      await noPageOverflow(page)
    }
    expect(await stored(page)).toEqual(snapshot)
    await page.screenshot({path:testInfo.outputPath('hud.png')})
  })
}

test('dialog drafts, internal scrolling, rejection and reload preserve the game', async ({page}) => {
  await page.setViewportSize({width:390,height:568})
  await setup(page)
  await openInitialLocation(page)
  await openHud(page,'Торговля')
  await page.getByLabel('Сумма перевода').fill('123')
  await closeHud(page)
  await openHud(page,'Торговля')
  await expect(page.getByLabel('Сумма перевода')).toHaveValue('123')
  const before = await stored(page)
  await page.getByRole('button',{name:'Подтвердить заказ'}).click()
  await expect(page.locator('p.sr-only[role="status"]')).toContainText('Недостаточно средств')
  await expect(page.getByLabel('Количество чая').first()).toBeFocused()
  expect(await stored(page)).toEqual(before)
  const content = page.getByRole('dialog').locator('.q-card__section.scroll')
  expect(await content.evaluate(el=>el.scrollHeight>el.clientHeight)).toBe(true)
  await page.getByRole('button',{name:'Перейти к следующему дню'}).scrollIntoViewIfNeeded()
  expect(await content.evaluate(el=>el.scrollTop)).toBeGreaterThan(0)
  await noPageOverflow(page)
  await closeHud(page)
  await page.reload()
  await expect(page.getByTestId('cash')).toHaveText('0')
  expect(await stored(page)).toEqual(before)
})

test('journal keyboard scrolling keeps its dialog open and reaches both ends', async ({page}) => {
  await setup(page)
  await openInitialLocation(page)
  const state = await stored(page)
  state.entries = Array.from({length:80},(_,index)=>({id:`${String(index+1).padStart(12,'0')}-0`,day:0,locationId:'location-1',kind:'Пополнение',quantity:0,amount:1,cashDelta:1,stockDelta:0,detail:`Перевод ${index}`}))
  await seed(page,state)
  await openHud(page,'Журнал',true)
  const journal = page.getByTestId('operation-journal')
  const window = journal.locator('.evidence-table .q-table__middle')
  await expect(journal.getByTestId('filtered-totals')).toContainText('Найдено: 80')
  for(let cycle=0;cycle<4;cycle++){
    await window.focus()
    await expect(window).toBeFocused()
    await page.keyboard.press('End')
    await expect(journal.locator('.evidence-table').getByRole('cell',{name:'Перевод 0',exact:true})).toBeVisible()
    await page.keyboard.press('Home')
    await expect(journal.locator('.evidence-table').getByRole('cell',{name:'Перевод 79',exact:true})).toBeVisible()
    await expect(page.getByRole('dialog',{name:'Статистика',exact:true})).toBeVisible()
    await expect(window).toBeFocused()
  }
  await noPageOverflow(page)
})

test('short narrow HUD labels fit within their buttons', async ({page}) => {
  await page.setViewportSize({width:320,height:400})
  await setup(page)
  await openInitialLocation(page)
  const buttons = page.getByRole('navigation',{name:'Действия магазина'}).getByRole('button')
  await expect(buttons).toHaveCount(4)
  for(const name of ['Касса','Торговля','Автозаказ','Статистика'])await expect(buttons.filter({hasText:name})).toBeVisible()
  for (const button of await buttons.all()) {
    const dimensions = await button.evaluate(el => {
      const buttonBox = el.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(el.querySelector('.q-btn__content')!)
      const labelBox = range.getBoundingClientRect()
      return { buttonLeft: buttonBox.left, buttonRight: buttonBox.right, buttonTop: buttonBox.top, buttonBottom: buttonBox.bottom, labelLeft: labelBox.left, labelRight: labelBox.right, labelTop: labelBox.top, labelBottom: labelBox.bottom }
    })
    expect(dimensions.labelLeft).toBeGreaterThanOrEqual(dimensions.buttonLeft - 0.5)
    expect(dimensions.labelRight).toBeLessThanOrEqual(dimensions.buttonRight + 0.5)
    expect(dimensions.labelTop).toBeGreaterThanOrEqual(dimensions.buttonTop - 0.5)
    expect(dimensions.labelBottom).toBeLessThanOrEqual(dimensions.buttonBottom + 0.5)
  }
  await noPageOverflow(page)
})
