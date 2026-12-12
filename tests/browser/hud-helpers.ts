import { expect, type Locator, type Page } from '@playwright/test'
import { tabTo, stored } from './audit-helpers'

export type HudArea = 'Касса' | 'Торговля' | 'Настройки' | 'Автозаказ' | 'Прогноз' | 'Итоги' | 'Журнал'
const titles: Record<HudArea, string> = { Касса:'Касса',Торговля:'Торговля', Настройки:'Настройки точки', Автозаказ:'Автозаказ', Прогноз:'Прогноз спроса', Итоги:'Как идут дела', Журнал:'Журнал' }
async function selectReportTab(page:Page,dialog:Locator,area:HudArea,keyboard:boolean) {
  const section=dialog.getByRole('tab',{name:area,exact:true})
  if(keyboard){
    await tabTo(page,dialog.getByRole('tab',{selected:true}))
    await page.keyboard.press('Home')
    for(let i=0;i<['Итоги','Журнал','Прогноз'].indexOf(area);i++)await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Enter')
  }else await section.click()
  await expect(section).toHaveAttribute('aria-selected','true')
}

// Navigate through the same controls a player uses; never change product state.
export async function closeHud(page: Page) {
  while (await page.getByRole('dialog').count()) {
    await expect(page.locator('.q-dialog [class*="-leave-active"], .q-dialog [class*="-enter-active"]')).toHaveCount(0)
    const count=await page.getByRole('dialog').count()
    if(count===0)break
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(count-1)
  }
}
export async function openHud(page: Page, area: HudArea, keyboard = false) {
  // A commit can update the HUD before Quasar's closing transition has ended.
  // Wait for that observable lifecycle; never mistake the departing form for
  // the next player-opened operation or tab through disabled pending controls.
  await expect(page.locator('.q-banner[role="status"]')).toHaveCount(0)
  await expect(page.locator('.q-dialog [class*="-leave-active"]')).toHaveCount(0)
  const report = area === 'Итоги' || area === 'Журнал' || area === 'Прогноз'
  const name = report ? 'Статистика' : area === 'Автозаказ' ? `${area} · ${(await stored(page)).location.name}` : area === 'Настройки' || area === 'Касса' ? (await stored(page)).location.name : titles[area]
  const dialog = page.getByRole('dialog', { name, exact:true })
  if (await dialog.isVisible()) {
    if (report) await selectReportTab(page,dialog,area,keyboard)
    return
  }
  await closeHud(page)
  const retail=Boolean((await stored(page)).location?.products)
  if(area==='Автозаказ'&&retail){
    const products=page.getByRole('button',{name:'Товары',exact:true})
    if(keyboard){await tabTo(page,products);await page.keyboard.press('Enter')}else await products.click()
    await expect(page.getByRole('dialog',{name:`Товары · ${(await stored(page)).location.name}`,exact:true})).toBeVisible()
  }
  const launcher = report ? page.getByRole('button', { name:'Статистика', exact:true }) : area === 'Настройки' || area === 'Касса' ? page.getByRole('button', { name:'Касса', exact:true }) : area==='Автозаказ'&&retail ? page.getByRole('button',{name:'Настроить автозаказ',exact:true}) : page.getByRole('button', { name:area, exact:true })
  if (keyboard) { await tabTo(page, launcher); await page.keyboard.press('Enter') }
  else await launcher.click()
  await expect(dialog).toBeVisible()
  await expect.poll(() => dialog.evaluate(el => el.contains(document.activeElement))).toBe(true)
  if (report) {
    await selectReportTab(page,dialog,area,keyboard)
  }
}

/** Old end-to-end flows still open a real confirmed location through the UI. */
export async function openInitialLocation(page:Page, touch=false) {
  const launcher=page.getByRole('button',{name:'Открыть ларёк',exact:true})
  if(touch)await launcher.tap();else await launcher.click()
  const dialog=page.getByRole('dialog',{name:'Открыть точку',exact:true})
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('Имя точки',{exact:true}).fill('Точка 1')
  const confirm=dialog.getByRole('button',{name:/^Открыть ·/})
  if(touch)await confirm.tap();else await confirm.click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('scene-selected-building')).toBeVisible()
}

export async function openAnotherLocation(page:Page) {
  const count=(await stored(page)).locations.length
  await closeHud(page)
  await page.getByLabel('Выбранная точка',{exact:true}).click()
  await page.getByRole('option',{name:'Открыть точку',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'Открыть точку',exact:true})
  await dialog.getByLabel('Имя точки',{exact:true}).fill(`Точка ${count+1}`)
  await dialog.getByRole('button',{name:/^Открыть ·/}).click()
  await expect(dialog).toHaveCount(0)
}

export async function selectQuasar(page: Page, control: Locator, option: string | {label:string}) {
  const value = typeof option === 'string' ? option : option.label
  const label = value === 'location-1' ? 'Точка 1' : value === 'location-2' ? 'Точка 2' : value
  await control.click()
  await page.getByRole('option').filter({ hasText:label }).click()
  if ((await control.getAttribute('aria-label')) === 'Выбранная точка') await expect(page.getByRole('status')).toHaveText('Точка выбрана')
}

export async function visibleFocus(control: Locator) {
  await expect(control).toBeFocused()
  await expect.poll(() => control.evaluate(el => {
    const outline = getComputedStyle(el)
    const helper = el.querySelector('.q-focus-helper')
    const thumb=el.querySelector('.q-toggle__thumb')
    const ring=thumb?getComputedStyle(thumb,'::before'):null
    const toggleRing=el.matches(':focus-visible')&&ring!==null&&Number(ring.opacity)>0&&ring.transform!=='none'&&new DOMMatrix(ring.transform).a>0
    return el === document.activeElement && (outline.outlineStyle !== 'none' || (helper !== null && Number(getComputedStyle(helper).opacity) > 0) || toggleRing)
  })).toBe(true)
}
