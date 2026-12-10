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
    await page.getByRole('button',{name:'Открыть ларёк',exact:true}).click()
    await expect(page.getByTestId('scene-level')).toHaveText('Ларёк')
    expect((await page.getByTestId('store-scene').boundingBox())!.height).toBeGreaterThan(viewport.height * 0.3)
    for (const button of await page.getByRole('navigation',{name:'Действия магазина'}).getByRole('button').all()) {
      const box = (await button.boundingBox())!
      expect(box.y).toBeGreaterThanOrEqual(0)
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height)
    }
    await noPageOverflow(page)
    const snapshot = await stored(page)
    for (const area of ['Торговля','Настройки','Автозаказ','Прогноз','Итоги','Журнал'] satisfies HudArea[]) {
      await openHud(page,area)
      await expect(page.getByRole('dialog')).toHaveAttribute('aria-modal','true')
      await expect.poll(() => page.getByRole('dialog').evaluate(el=>el.contains(document.activeElement))).toBe(true)
      for (let i=0;i<20;i++) {
        await page.keyboard.press('Tab')
        // QDialog recaptures document focus; a browser-chrome Tab stop is outside
        // the document, represented by body. Background game controls never focus.
        const focus = await page.getByRole('dialog').evaluate(el=>({inside:el.contains(document.activeElement),chrome:document.activeElement===document.body}))
        expect(focus.inside || focus.chrome).toBe(true)
        if (focus.chrome) {
          await page.keyboard.press('Tab')
          await expect.poll(() => page.getByRole('dialog').evaluate(el=>el.contains(document.activeElement))).toBe(true)
        }
      }
      await noPageOverflow(page)
      await closeHud(page)
      await expect(page.getByRole('button',{name:area,exact:true})).toBeFocused()
      await noPageOverflow(page)
    }
    expect(await stored(page)).toEqual(snapshot)
    await page.screenshot({path:testInfo.outputPath('hud.png')})
  })
}

test('dialog drafts, internal scrolling, rejection and reload preserve the game', async ({page}) => {
  await page.setViewportSize({width:390,height:568})
  await setup(page)
  await page.getByRole('button',{name:'Открыть ларёк',exact:true}).click()
  await openHud(page,'Торговля')
  await page.getByLabel('Сумма перевода').fill('123')
  await closeHud(page)
  await openHud(page,'Торговля')
  await expect(page.getByLabel('Сумма перевода')).toHaveValue('123')
  const before = await stored(page)
  await page.getByRole('button',{name:'Подтвердить заказ'}).click()
  await expect(page.getByRole('status')).toContainText('Недостаточно средств')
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

test('journal keyboard pagination keeps its dialog open across disabled button boundaries', async ({page}) => {
  await setup(page)
  await page.getByRole('button',{name:'Открыть ларёк',exact:true}).click()
  const state = await stored(page)
  state.entries = Array.from({length:18},(_,index)=>({id:`${String(index+1).padStart(12,'0')}-0`,day:0,locationId:'location-1',kind:'Пополнение',quantity:0,amount:1,cashDelta:1,stockDelta:0,detail:`Перевод ${index}`}))
  await seed(page,state)
  await openHud(page,'Журнал',true)
  const journal = page.getByTestId('operation-journal')
  for (let cycle=0;cycle<4;cycle++) {
    for (const [label,targetPage] of [['Вперёд',2],['Назад',1]] as const) {
      const control = journal.getByRole('button',{name:label,exact:true})
      await tabTo(page,control)
      await visibleFocus(control)
      await page.keyboard.press('Enter')
      await expect(journal.getByText(`Страница ${targetPage}`,{exact:true})).toBeVisible()
      await expect(page.getByRole('dialog',{name:'Журнал',exact:true})).toBeVisible()
      expect(await page.getByRole('dialog').evaluate(el=>el.contains(document.activeElement) || document.activeElement===document.body)).toBe(true)
    }
  }
})

test('short narrow HUD labels fit within their buttons', async ({page}) => {
  await page.setViewportSize({width:320,height:400})
  await setup(page)
  await page.getByRole('button',{name:'Открыть ларёк',exact:true}).click()
  const buttons = page.getByRole('navigation',{name:'Действия магазина'}).getByRole('button')
  await expect(buttons).toHaveCount(6)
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
