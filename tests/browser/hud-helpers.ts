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

/** Identify the cash modal by its explicit label relationship and cash region.
 * Location names are user data, so they cannot identify the operation itself.
 */
export function cashDialog(page:Page):Locator {
  return page.getByRole('dialog').and(page.locator('[aria-labelledby="cash-dialog-title"]'))
    .filter({ has:page.getByRole('region',{name:'Касса',exact:true}) })
}

// Navigate through the same controls a player uses; never change product state.
export async function closeHud(page: Page) {
  while (await page.getByRole('dialog').count()) {
    await expect(page.locator('.q-dialog [class*="-leave-active"], .q-dialog [class*="-enter-active"]')).toHaveCount(0)
    const count=await page.getByRole('dialog').count()
    if(count===0)break
    // Native Quasar tooltips own Escape while open. Dismiss that overlay
    // first and require the underlying modal to stay open, then test its
    // own Escape close instead of mistaking the tooltip for a modal failure.
    const tooltip=page.getByRole('tooltip')
    // The final Tab can focus the upgrade reason before its tooltip paints.
    // Wait for that expected native overlay so Escape cannot race its mount.
    const reasonHasKeyboardFocus=await page.getByTestId('upgrade-control').evaluateAll(elements=>elements.some(element=>element===document.activeElement&&element.matches(':focus-visible')&&element.hasAttribute('aria-description')))
    if(reasonHasKeyboardFocus)await expect(tooltip).toBeVisible()
    if(await tooltip.isVisible()) {
      await page.keyboard.press('Escape')
      await expect(tooltip).toHaveCount(0)
      await expect(page.getByRole('dialog')).toHaveCount(count)
    }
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
  const dialog = area === 'Касса' || area === 'Настройки' ? cashDialog(page) : page.getByRole('dialog', { name, exact:true })
  if (await dialog.isVisible()) {
    if(area === 'Касса' || area === 'Настройки') await expect(dialog).toHaveAccessibleName(name)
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
  if(area === 'Касса' || area === 'Настройки') await expect(dialog).toHaveAccessibleName(name)
  await expect.poll(() => dialog.evaluate(el => el.contains(document.activeElement))).toBe(true)
  if (report) {
    await selectReportTab(page,dialog,area,keyboard)
  }
}

/** Old end-to-end flows still open a real confirmed location through the UI. */
export async function openInitialLocation(page:Page, touch=false, name='Точка 1') {
  const launcher=page.getByRole('button',{name:/^Открыть ларёк \(\d+(?:[.,]\d+)? KRD\)$/})
  if(touch)await launcher.tap();else await launcher.click()
  const dialog=page.getByRole('dialog',{name:'Открыть точку',exact:true})
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('Имя точки',{exact:true}).fill(name)
  const confirm=dialog.getByRole('button',{name:/^Открыть ·/})
  if(touch)await confirm.tap();else await confirm.click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('scene-selected-building')).toBeVisible()
}

export async function openAnotherLocation(page:Page, name?:string) {
  const count=(await stored(page)).locations.length
  await closeHud(page)
  await page.getByLabel('Выбранная точка',{exact:true}).click()
  await page.getByRole('option',{name:'Открыть точку',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'Открыть точку',exact:true})
  await dialog.getByLabel('Имя точки',{exact:true}).fill(name ?? `Точка ${count+1}`)
  await dialog.getByRole('button',{name:/^Открыть ·/}).click()
  await expect(dialog).toHaveCount(0)
}

export async function selectQuasar(page: Page, control: Locator, option: string | {label:string}) {
  const value = typeof option === 'string' ? option : option.label
  const selection = (await control.getAttribute('aria-label')) === 'Выбранная точка'
  const state = selection || value.startsWith('location-') ? await stored(page) : undefined
  let locationIndex = state?.locations.findIndex((location:{id:string}) => location.id === value) ?? -1
  if(selection && locationIndex < 0) {
    const matching = state.locations.map((location:{name:string}, index:number) => ({location,index})).filter(({location}:{location:{name:string}}) => location.name === value)
    if(matching.length > 1) throw new Error(`Неоднозначное имя точки «${value}»: передайте ID точки`)
    if(matching.length === 1) locationIndex = matching[0].index
  }
  const location = locationIndex >= 0 ? state.locations[locationIndex] : undefined
  await control.click()
  await expect(control).toHaveAttribute('aria-controls', /.+/)
  const listId = (await control.getAttribute('aria-controls'))!
  const list = page.locator(`[id="${listId}"]`)
  await expect(list).toBeVisible()
  await expect(page.locator('.q-menu[class*="-enter-active"], .q-dialog [class*="-enter-active"]')).toHaveCount(0)
  await expect.poll(() => list.getByRole('option').count()).toBeGreaterThan(0)
  // The location picker includes its opening action before state.locations.
  // Its ARIA position identifies the requested ID even when names are equal.
  const target = location && selection
    ? list.getByRole('option').and(page.locator(`[aria-posinset="${locationIndex + 2}"]`))
    : list.getByRole('option', { name:location?.name ?? value, exact:true })
  if (!await target.count()) {
    await control.press('End')
    await expect.poll(async () => {
      const last = list.getByRole('option').last()
      return (await last.getAttribute('aria-posinset')) === (await last.getAttribute('aria-setsize'))
    }).toBe(true)
    if (!await target.count()) {
      await control.press('Home')
      await expect(list.getByRole('option').first()).toHaveAttribute('aria-posinset', '1')
      const count = Number(await list.getByRole('option').first().getAttribute('aria-setsize'))
      for(let index=0; index<count && !await target.count(); index++) await control.press('ArrowDown')
    }
  }
  if(location && selection) await expect(target).toContainText(`${location.name} · `)
  await target.click()
  await expect(control).toHaveAttribute('aria-expanded', 'false')
  await expect(list).toHaveCount(0)
  if(selection) await expect(page.getByRole('status')).toHaveText('Точка выбрана')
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
