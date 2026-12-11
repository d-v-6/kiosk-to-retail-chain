import {openHud} from './hud-helpers'
import { expect, test } from '@playwright/test'
import { applyAction, type Action } from '../../src/game-core/actions'
import { demoConfig, type GameConfig } from '../../src/game-core/game-config'
import { newGame } from '../../src/game-core/game-state'
import { seed } from './audit-helpers'

const config:GameConfig = {
  ...demoConfig,
  expenses:{ kiosk:[], store:[] },
  retail:{ ...demoConfig.retail!, products:demoConfig.retail!.products.map(product=>product.id==='water'?{...product,name:'Минеральная вода'}:product), customersPerDay:{ kiosk:0, store:0 }, time:{ ...demoConfig.retail!.time, dayRealSecondsPerHour:3600000, nightRealSecondsPerHour:3600000 } },
}

test('журнал показывает остатки, поставки и поиск по названию из настроенного каталога', async ({page})=>{
  await page.addInitScript(value=>{ (window as Window & {__retailTestConfig?:unknown}).__retailTestConfig=value },config)
  await page.goto('/')
  await expect(page.getByTestId('owner')).toHaveText('1000')
  let state=newGame(config.ownerStart)
  const actions:Action[]=[
    {type:'open'}, {type:'transfer',direction:'in',amount:100},
    {type:'order-products',lines:[{productId:'water',quantity:2}],arrivalDay:1},
    {type:'advance-time',minutes:1470},
    {type:'order-products',lines:[{productId:'juice',quantity:3}],arrivalDay:2},
  ]
  for(const action of actions) state=applyAction(state,action,config)
  await seed(page,state)
  await openHud(page,'Журнал')
  const dialog=page.getByRole('dialog',{name:'Статистика',exact:true})
  await expect(dialog).toBeVisible()
  await expect(dialog.getByTestId('inventory-row').filter({hasText:'Минеральная вода'})).toContainText('Остаток 2 · В пути 0 · Закупка 5 KRD')
  await expect(dialog.getByTestId('inventory-row').filter({hasText:'Сок'})).toContainText('Остаток 0 · В пути 3 · Закупка 8 KRD')
  await dialog.getByLabel('Поиск товара').fill('минеральная вода')
  await expect(dialog.getByTestId('inventory-row')).toHaveCount(1)
  await expect(dialog.getByTestId('filtered-totals')).toContainText('Найдено: 1 · Деньги: -10 KRD · Товар: 2')
  const delivery=dialog.locator('tbody tr').filter({hasText:'Поставка'})
  await expect(delivery).toHaveCount(1)
  await expect(delivery).toContainText('Минеральная вода')
  await expect(delivery).toContainText('10 KRD')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button',{name:'Статистика',exact:true})).toBeFocused()
})
