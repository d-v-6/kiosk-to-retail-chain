import { expect, type Page } from '@playwright/test'

/** Reveal optional evidence without replacing the user's filtered result set. */
export async function showJournalEvidence(page:Page) {
 const journal=page.getByTestId('operation-journal')
 await journal.getByRole('combobox',{name:'Колонки журнала',exact:true}).click()
 for(const name of ['Сумма операции','Подробности']) {
  const option=page.getByRole('option',{name,exact:true})
  if(await option.getAttribute('aria-selected')!=='true')await option.click()
 }
 await page.keyboard.press('Escape')
 await expect(journal.getByRole('columnheader',{name:'Подробности',exact:true})).toBeVisible()
}
