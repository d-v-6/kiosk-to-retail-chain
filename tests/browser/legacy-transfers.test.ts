import { expect, test } from '@playwright/test'
import { applyAction } from '../../src/game-core/actions'
import { newGame } from '../../src/game-core/game-state'
import { config, instrumentStorage, seed, stored } from './audit-helpers'
import { openHud } from './hud-helpers'

for (const viewport of [{ width:1440, height:900 }, { width:390, height:500 }, { width:568, height:320 }]) {
  for (const direction of ['in','out'] as const) {
    test(`legacy raw ${direction}: literal rejection, commit focus, one Notify and reload ${viewport.width}×${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await instrumentStorage(page)
      await page.addInitScript(settings => { (window as Window & { __retailTestConfig?:unknown }).__retailTestConfig = settings }, config)
      await page.goto('/')
      await expect(page.getByTestId('owner')).toHaveText('1000')
      let state = applyAction(newGame(1000), { type:'open' }, config)
      state = applyAction(state, { type:'transfer', direction:'in', amount:400 }, config)
      await seed(page, state)
      await openHud(page, 'Торговля', true)
      const dialog = page.getByRole('dialog', { name:'Торговля', exact:true })
      const field = dialog.getByLabel('Сумма перевода', { exact:true })
      const label = direction === 'in' ? 'Пополнить кассу' : 'Забрать себе'
      const message = direction === 'in' ? 'Касса пополнена' : 'Деньги переведены владельцу'
      const before = await stored(page)
      const writes = await page.evaluate(() => (window as any).__putCount)
      for (const raw of ['9007199254740990.5','1.00000000000000001','0.0000001','Infinity']) {
        await field.fill(raw)
        await dialog.getByRole('button', { name:label, exact:true }).click()
        await expect(field).toBeFocused()
        await expect(field).toHaveValue(raw)
        await expect(field).toHaveAttribute('aria-invalid', 'true')
        await expect(dialog.locator('#transfer-feedback')).toHaveAttribute('role', 'alert')
        expect(await stored(page)).toEqual(before)
        expect(await page.evaluate(() => (window as any).__putCount)).toBe(writes)
        await expect(page.locator('#q-notify').getByText(message, { exact:true })).toHaveCount(0)
      }
      await field.fill('6.500000')
      await dialog.getByRole('button', { name:label, exact:true }).click()
      await expect(dialog).toHaveCount(0)
      const opener = page.getByRole('button', { name:'Торговля', exact:true })
      await expect(opener).toBeFocused()
      await expect(page.locator('#q-notify').getByText(message, { exact:true })).toHaveCount(1)
      const committed = await stored(page)
      expect(committed.location.cash).toBe(direction === 'in' ? 406.5 : 393.5)
      expect(committed.owner).toBe(direction === 'in' ? 493.5 : 506.5)
      expect(committed.entries).toHaveLength(before.entries.length + 1)
      expect(committed.entries.at(-1)).toMatchObject({ amount:6.5, cashDelta:direction === 'in' ? 6.5 : -6.5 })
      await openHud(page, 'Торговля')
      await expect(dialog.locator('#transfer-feedback')).toHaveCount(0)
      await expect(dialog.getByText(message, { exact:true })).toHaveCount(0)
      await page.keyboard.press('Escape')
      await expect(opener).toBeFocused()
      expect(await page.evaluate(() => [document.documentElement.scrollWidth > innerWidth, document.documentElement.scrollHeight > innerHeight, document.body.scrollWidth > innerWidth, document.body.scrollHeight > innerHeight])).toEqual([false,false,false,false])
      await page.reload()
      expect(await stored(page)).toEqual(committed)
      await expect(page.locator('#q-notify').getByText(message, { exact:true })).toHaveCount(0)
    })
  }
}
