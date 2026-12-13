import { expect, test } from '@playwright/test'
import { demoConfig } from '../../src/game-core/game-config'
import type { GameState } from '../../src/game-core/game-state'
import { stored } from './audit-helpers'
import { cashDialog, openInitialLocation } from './hud-helpers'

// Genuine production defaults: no __retailTestConfig, seeded state, clock speed
// override, or pre-funded location. Existing contract suites use frozen fixtures.
// The live clock may legitimately save another pre-opening minute. Compare
// every financial/history field while allowing that unrelated time progress.
const finances = (state:GameState) => ({owner:state.owner,locations:state.locations,selectedLocationId:state.selectedLocationId,entries:state.entries,visitors:state.visitors,randomState:state.randomState})
for(const viewport of [{width:1440,height:900},{width:320,height:400}]) {
  test(`fresh demo funds and orders the complete catalog safely ${viewport.width}×${viewport.height}`, async ({page}) => {
    await page.setViewportSize(viewport)
    await page.goto('/')
    await expect(page.getByTestId('owner')).toHaveText('1100')
    await openInitialLocation(page)
    await expect(page.getByTestId('owner')).toHaveText('1000')
    await page.getByRole('button',{name:'Касса',exact:true}).click()
    const cash = cashDialog(page)
    await cash.getByRole('button',{name:'Пополнить кассу',exact:true}).click()
    const transfer = page.getByRole('dialog',{name:'Пополнить кассу',exact:true})
    await expect(transfer.getByLabel('Сумма перевода',{exact:true})).toHaveValue('1000')
    const before = await stored(page)
    await transfer.getByLabel('Сумма перевода',{exact:true}).fill('1001')
    await transfer.getByRole('button',{name:'Пополнить кассу',exact:true}).click()
    await expect(transfer.getByRole('alert')).toBeVisible()
    expect(finances(await stored(page))).toEqual(finances(before))
    await transfer.getByLabel('Сумма перевода',{exact:true}).fill('1000')
    await transfer.getByRole('button',{name:'Пополнить кассу',exact:true}).click()
    await expect(transfer).toHaveCount(0)
    await expect(cash.getByTestId('cash-dialog-total')).toHaveText('1000 KRD')
    await page.keyboard.press('Escape')
    await expect(cash).toHaveCount(0)

    const launcher = page.getByRole('button',{name:'Товары',exact:true})
    await launcher.click()
    const products = page.getByRole('dialog',{name:'Товары · Точка 1',exact:true})
    await products.getByLabel('Поиск товаров',{exact:true}).fill('Салфетки')
    const lastRow = products.getByRole('row').filter({has:page.getByRole('cell',{name:'Салфетки',exact:true})})
    await expect(lastRow).toBeVisible()
    await lastRow.click()
    const card = page.getByRole('dialog',{name:/^Салфетки(?: · .*)?$/})
    await expect(card).toBeVisible()
    await expect(card.getByLabel('Текущая наценка, %',{exact:true})).toHaveValue('30')
    await page.keyboard.press('Escape')
    await expect(card).toHaveCount(0)
    await expect(lastRow).toBeFocused()
    await products.getByLabel('Поиск товаров',{exact:true}).fill('')
    await products.getByRole('button',{name:'Заказать товары',exact:true}).click()
    const order = page.getByRole('dialog',{name:'Заказ товаров · Точка 1',exact:true})
    for(const product of demoConfig.retail!.products) {
      await order.getByLabel('Товар для заказа',{exact:true}).fill(product.name)
      await page.getByRole('option').filter({hasText:product.name}).click()
      await expect(order.getByLabel(`Количество: ${product.name}`,{exact:true})).toHaveValue('1')
    }
    await expect(order.getByTestId('product-order-total')).toHaveText('165 KRD')
    await order.getByRole('button',{name:'Подтвердить заказ',exact:true}).click()
    await expect(order).toHaveCount(0)
    const committed = await stored(page)
    expect(committed.owner).toBe(0)
    expect(committed.location).toMatchObject({cash:1000,reserved:165})
    expect(committed.location.products).toHaveLength(15)
    expect(committed.location.products.every((product:{lots:unknown[]}) => product.lots.length === 0)).toBe(true)
    expect(committed.location.orders).toHaveLength(1)
    expect(committed.location.orders[0]).toMatchObject({amount:165,quantity:15,arrivalDay:1,status:'planned',lines:demoConfig.retail!.products.map(product => ({productId:product.id,quantity:1,unitPrice:product.basePrice}))})
    await page.keyboard.press('Escape')
    await expect(products).toHaveCount(0)
    await expect(launcher).toBeFocused()
    expect(await page.evaluate(() => ({horizontal:document.documentElement.scrollWidth>innerWidth,vertical:document.documentElement.scrollHeight>innerHeight}))).toEqual({horizontal:false,vertical:false})
    await page.reload()
    await expect(page.getByTestId('cash-scene-available')).toHaveText('835 KRD')
    expect(finances(await stored(page))).toEqual(finances(committed))
  })
}
