import {expect,test} from '@playwright/test'
test('случайные расходы демо видны в журнале и сохраняются после перезагрузки',async({page})=>{
 await page.goto('/');await page.getByRole('button',{name:'Открыть ларёк'}).click();await page.getByRole('button',{name:'Пополнить кассу'}).click();await page.getByRole('button',{name:'Перейти к следующему дню'}).click()
 const journal=page.getByTestId('operation-journal');await expect(journal.getByRole('cell',{name:'Начисление',exact:true})).toBeVisible();await expect(journal.getByRole('cell',{name:'Оплата расхода',exact:true})).toBeVisible()
 const before=await journal.locator('tbody tr').allTextContents(); const cash=Number(await page.getByTestId('cash').textContent());expect(cash).toBeGreaterThanOrEqual(396);expect(cash).toBeLessThanOrEqual(398)
 await page.reload();await expect(page.getByTestId('cash')).toHaveText(String(cash));expect(await journal.locator('tbody tr').allTextContents()).toEqual(before)
})
