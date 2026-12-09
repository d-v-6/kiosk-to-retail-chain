import { expect, type Locator, type Page } from '@playwright/test'
import { tabTo } from './audit-helpers'

export type HudArea = 'Торговля' | 'Настройки' | 'Автозаказ' | 'Прогноз' | 'Итоги' | 'Журнал'
const titles: Record<HudArea, string> = { Торговля:'Торговля', Настройки:'Настройки точки', Автозаказ:'Автозаказ', Прогноз:'Прогноз спроса', Итоги:'Как идут дела', Журнал:'Журнал' }

// Navigate through the same controls a player uses; never change product state.
export async function closeHud(page: Page) {
  if (await page.getByRole('dialog').count()) {
    await page.keyboard.press('Escape')
    await expect(page.locator('.q-dialog')).toHaveCount(0)
  }
}
export async function openHud(page: Page, area: HudArea, keyboard = false) {
  const dialog = page.getByRole('dialog', { name:titles[area], exact:true })
  if (await dialog.isVisible()) return
  await closeHud(page)
  const launcher = page.getByRole('button', { name:area, exact:true })
  if (keyboard) { await tabTo(page, launcher); await page.keyboard.press('Enter') }
  else await launcher.click()
  await expect(dialog).toBeVisible()
  await expect.poll(() => dialog.evaluate(el => el.contains(document.activeElement))).toBe(true)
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
    return el === document.activeElement && (outline.outlineStyle !== 'none' || (helper !== null && Number(getComputedStyle(helper).opacity) > 0))
  })).toBe(true)
}
