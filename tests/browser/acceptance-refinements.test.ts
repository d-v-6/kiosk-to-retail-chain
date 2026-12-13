import { expect, test, type Page } from '@playwright/test'
import { applyAction } from '../../src/game-core/actions'
import { type GameConfig } from '../../src/game-core/game-config'
import { config, seed, stored, tabTo } from './audit-helpers'
import { cashDialog, closeHud, openAnotherLocation, openHud, openInitialLocation } from './hud-helpers'

async function start(page:Page, settings:GameConfig=config) {
  await page.addInitScript(value=>{(window as Window&{__retailTestConfig?:unknown}).__retailTestConfig=value},settings)
  await page.goto('/')
  await expect(page.getByTestId('owner')).toHaveText('1000')
}
async function contained(page:Page) {
  const scene=page.getByTestId('store-scene'),frame=(await scene.boundingBox())!
  for(const control of await scene.locator('button:visible, [role="combobox"]:visible').all()) {
    const box=(await control.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(frame.x-.5)
    expect(box.y).toBeGreaterThanOrEqual(frame.y-.5)
    expect(box.x+box.width).toBeLessThanOrEqual(frame.x+frame.width+.5)
    expect(box.y+box.height).toBeLessThanOrEqual(frame.y+frame.height+.5)
  }
  expect(await page.evaluate(()=>[document.documentElement.scrollWidth>innerWidth,document.documentElement.scrollHeight>innerHeight,document.body.scrollWidth>innerWidth,document.body.scrollHeight>innerHeight,scrollX,scrollY])).toEqual([false,false,false,false,0,0])
}

for(const viewport of [{width:1440,height:900},{width:320,height:400}]) {
  test(`acceptance: opening price and statistics stay in scene across 0/1/2 locations ${viewport.width}×${viewport.height}`,async({page})=>{
    await page.setViewportSize(viewport)
    // A nondefault price proves that the visible opening cost comes from config.
    await start(page,{...config,openingCost:137.5})
    const scene=page.getByTestId('store-scene')
    await expect(page.getByRole('button',{name:'Статистика',exact:true})).toHaveCount(0)
    await expect(scene.getByRole('button',{name:'Открыть ларёк (137.5 KRD)',exact:true})).toBeVisible()
    await expect(scene.getByText('Стоимость открытия',{exact:true})).toHaveCount(0)
    await contained(page)
    await openInitialLocation(page)
    for(let count=1;count<=2;count++) {
      expect((await stored(page)).locations).toHaveLength(count)
      await expect(page.getByRole('button',{name:'Статистика',exact:true})).toHaveCount(1)
      const statistics=scene.getByRole('button',{name:'Статистика',exact:true})
      await expect(statistics).toBeVisible()
      // All gameplay controls are scene descendants; only menu/account remain in the header.
      await expect(page.locator('header').getByRole('button',{name:'Статистика',exact:true})).toHaveCount(0)
      await expect(page.locator('header').getByRole('combobox')).toHaveCount(0)
      await contained(page)
      await tabTo(page,statistics);await page.keyboard.press('Enter')
      await expect(page.getByRole('dialog',{name:'Статистика',exact:true})).toBeVisible()
      await closeHud(page)
      await expect(statistics).toBeFocused()
      if(count===1)await openAnotherLocation(page)
    }
    const before=await stored(page)
    await page.reload()
    await expect(scene.getByRole('button',{name:'Статистика',exact:true})).toBeVisible()
    expect(await stored(page)).toEqual(before)
    await contained(page)
  })

  test(`acceptance: forecast expansion aligns evidence and separates delivery boundary ${viewport.width}×${viewport.height}`,async({page})=>{
    await page.setViewportSize(viewport)
    await start(page)
    await openInitialLocation(page)
    const before=await stored(page)
    await openHud(page,'Прогноз')
    const panel=page.getByRole('region',{name:'Прогноз спроса точки',exact:true})
    const preview=panel.getByTestId('forecast-preview')
    const separator=preview.locator(':scope > .q-separator')
    await expect(separator).toHaveCount(1)
    expect(await separator.evaluate(element=>element.previousElementSibling?.textContent?.includes('Возможная доставка:')&&element.nextElementSibling?.textContent?.startsWith('Ожидаемый спрос до доставки'))).toBe(true)
    const disclosure=panel.getByRole('button',{name:/^(?:Расширьте|Свернуть) "Как рассчитан прогноз"$/})
    await expect(disclosure).toHaveAttribute('aria-expanded','false')
    await expect(panel.getByText('Стартовый прогноз',{exact:true})).not.toBeVisible()
    await disclosure.click()
    await expect(disclosure).toHaveAttribute('aria-expanded','true')
    const boxes=[]
    for(const label of ['Стартовый прогноз','Предыдущий прогноз']) {
      const row=panel.locator('.q-item').filter({has:page.getByText(label,{exact:true})})
      await expect(row).toContainText('5 шт./день')
      const text=(await row.getByText(label,{exact:true}).boundingBox())!
      const value=(await row.getByText('5 шт./день',{exact:true}).boundingBox())!
      expect(text.x+text.width).toBeLessThanOrEqual(value.x+.5)
      boxes.push({text,value})
    }
    expect(Math.abs(boxes[0]!.text.x-boxes[1]!.text.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(boxes[0]!.value.x+boxes[0]!.value.width-boxes[1]!.value.x-boxes[1]!.value.width)).toBeLessThanOrEqual(1)
    const explanation=panel.getByText('Спрос включает покупки и неудовлетворённые запросы. Среднее считается по трём завершённым дням, дни без спроса дают ноль. Учитывается история с дня 0.',{exact:true})
    await expect(explanation).toBeVisible()
    expect((await explanation.boundingBox())!.y).toBeGreaterThan(boxes[1]!.value.y+boxes[1]!.value.height)
    await disclosure.click()
    await expect(disclosure).toHaveAttribute('aria-expanded','false')
    await expect(explanation).not.toBeVisible()
    await closeHud(page)
    expect(await stored(page)).toEqual(before)
  })
}

for(const viewport of [{width:1440,height:900},{width:320,height:400}]) {
  test(`acceptance: upgrade shortage is dynamic, keyboard readable and cannot execute ${viewport.width}×${viewport.height}`,async({page})=>{
    await page.setViewportSize(viewport)
    const settings:GameConfig={...config,expenses:{kiosk:[{name:'Ларёк — аренда',description:'Аренда',min:33,max:37,periodDays:1}],store:[{name:'Магазин — аренда',description:'Аренда',min:105,max:115,periodDays:1}]}}
    await start(page,settings)
    await openInitialLocation(page)
    const empty=await stored(page)
    let state=empty
    for(const [amount,shortage] of [[0,200],[73.25,126.75]] as const) {
      if(amount)state=applyAction(state,{type:'transfer',direction:'in',amount},settings)
      await seed(page,state)
      await openHud(page,'Касса')
      const development=cashDialog(page).getByRole('region',{name:'Развитие точки',exact:true})
      for(const [testId,amounts] of [['growth-current-level',['33 KRD','37 KRD']],['growth-next-level',['105 KRD','115 KRD']]] as const) {
        const card=development.getByTestId(testId)
        await expect(card.getByText('Содержание:',{exact:true})).toBeVisible()
        await expect(card.locator('.text-no-wrap')).toHaveText([...amounts])
        await expect(card).toContainText(`${amounts[0]} – ${amounts[1]} в день`)
        await card.scrollIntoViewIfNeeded()
        const layout=await card.evaluate(element=>{
          const label=Array.from(element.querySelectorAll('div')).find(item=>item.textContent==='Содержание:')!
          const labelBox=label.getBoundingClientRect(),cardBox=element.getBoundingClientRect()
          return {
            fits:element.scrollWidth<=element.clientWidth,
            labelAboveAmounts:Array.from(element.querySelectorAll('.text-no-wrap')).every(amount=>labelBox.bottom<=amount.getBoundingClientRect().top+.5),
            amountsFit:Array.from(element.querySelectorAll('.text-no-wrap')).every(amount=>{
              const range=document.createRange();range.selectNodeContents(amount)
              const box=amount.getBoundingClientRect()
              return range.getClientRects().length===1&&box.left>=cardBox.left&&box.right<=cardBox.right
            })
          }
        })
        expect(layout).toEqual({fits:true,labelAboveAmounts:true,amountsFit:true})
      }
      await expect(development.getByText('Текущий уровень',{exact:true})).toBeVisible()
      await expect(development.getByText('Следующий уровень',{exact:true})).toBeVisible()
      await expect(development.getByText(/После улучшения оставьте деньги/)).toHaveCount(0)
      const upgrade=development.getByRole('button',{name:/^Улучшить до\s*Магазин\s*\(200 KRD\)$/})
      await expect(upgrade).toBeDisabled()
      await expect(upgrade).toHaveAccessibleDescription(`В кассе не хватает ${shortage} KRD`)
      // Native disabled QBtn cannot receive keyboard focus. Its wrapper exposes
      // the same reason on Tab and displays the actual tooltip without a mouse.
      const wrapper=development.getByTestId('upgrade-control')
      await expect(wrapper).toHaveAccessibleDescription(`В кассе не хватает ${shortage} KRD`)
      await tabTo(page,wrapper)
      await expect(wrapper).toHaveAccessibleDescription(`В кассе не хватает ${shortage} KRD`)
      await expect(page.getByRole('tooltip')).toBeVisible()
      await expect(page.getByRole('tooltip')).toContainText(`${shortage} KRD`)
      await page.keyboard.press('Enter');await page.keyboard.press('Space')
      await upgrade.evaluate(element=>(element as HTMLButtonElement).click())
      expect(await stored(page)).toEqual(state)
      // Quasar dismisses the active tooltip on the first Escape; the modal
      // remains open until the next Escape, with the reason still focused.
      await page.keyboard.press('Escape')
      await expect(page.getByRole('tooltip')).toHaveCount(0)
      await expect(cashDialog(page)).toBeVisible()
      await expect(wrapper).toBeFocused()
      await expect(wrapper).toHaveAccessibleDescription(`В кассе не хватает ${shortage} KRD`)
      await page.keyboard.press('Escape')
      await expect(cashDialog(page)).toHaveCount(0)
      await expect(page.getByTestId('cash-scene-launcher')).toBeFocused()
    }
    state=applyAction(state,{type:'transfer',direction:'in',amount:126.75},settings)
    await seed(page,state)
    await openHud(page,'Касса')
    const development=cashDialog(page).getByRole('region',{name:'Развитие точки',exact:true})
    const upgrade=development.getByRole('button',{name:/^Улучшить до\s*Магазин\s*\(200 KRD\)$/})
    await expect(upgrade).toBeEnabled()
    await tabTo(page,upgrade);await page.keyboard.press('Enter')
    await expect.poll(async()=>(await stored(page)).location.level).toBe('store')
    const upgraded=await stored(page)
    expect(upgraded.location).toMatchObject({cash:0,level:'store',id:empty.location.id,name:empty.location.name,palette:empty.location.palette})
    expect(upgraded.entries.filter((entry:{kind:string})=>entry.kind==='Улучшение')).toHaveLength(1)
    await expect(development.getByTestId('growth-current-level')).toContainText('105 KRD – 115 KRD в день')
    await expect(development.getByTestId('growth-current-level').getByText('Содержание:',{exact:true})).toBeVisible()
    await expect(development.getByTestId('growth-next-level')).toHaveCount(0)
    await expect(development.getByRole('button',{name:/Улучшить/})).toHaveCount(0)
    await closeHud(page);await page.reload()
    expect(await stored(page)).toEqual(upgraded)
    await contained(page)
  })
}
