import { openHud, closeHud, selectQuasar } from './hud-helpers'
import {expect,test} from '@playwright/test'
test('случайные расходы демо видны в журнале и сохраняются после перезагрузки',async({page})=>{
 await page.goto('/');await page.getByRole('button',{name:'Открыть ларёк'}).click();await openHud(page,'Торговля'); await page.getByRole('button',{name:'Пополнить кассу'}).click();await openHud(page,'Торговля'); await page.getByRole('button',{name:'Перейти к следующему дню'}).click()
 const journal=page.getByTestId('operation-journal');await openHud(page,'Журнал'); await expect(journal.getByRole('cell',{name:'Начисление',exact:true})).toBeVisible();await openHud(page,'Журнал'); await expect(journal.getByRole('cell',{name:'Оплата расхода',exact:true})).toBeVisible()
 await openHud(page,'Журнал'); const before=await journal.locator('tbody tr').allTextContents(); const cash=Number(await page.getByTestId('cash').textContent());expect(cash).toBeGreaterThanOrEqual(396);expect(cash).toBeLessThanOrEqual(398)
 await page.reload();await expect(page.getByTestId('cash')).toHaveText(String(cash));await openHud(page,'Журнал'); expect(await journal.locator('tbody tr').allTextContents()).toEqual(before)
})
