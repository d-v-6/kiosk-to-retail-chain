import {openAnotherLocation} from './hud-helpers'
import {prepareAction,prepareLegacyRule} from './audit-helpers'
import { openHud, closeHud, selectQuasar, visibleFocus } from './hud-helpers'
import {expect,test,type Locator,type Page} from '@playwright/test'
import {setup,stored,seed,tabTo,typeNativeOption,config} from './audit-helpers'
import {applyAction,type Action} from '../../src/game-core/actions'
import {newGame} from '../../src/game-core/game-state'
async function input(page:Page,control:Locator,value:string){await tabTo(page,control);await page.keyboard.press('ControlOrMeta+A');await page.keyboard.press('Backspace');if(value)await page.keyboard.type(value)}
async function activate(page:Page,control:Locator){await tabTo(page,control);await visibleFocus(control);await page.keyboard.press('Enter')}
async function choose(page:Page,control:Locator,text:string){
 await tabTo(page,control)
 await expect(control).toBeFocused()
 await page.keyboard.press('ArrowDown')
 await expect(control).toHaveAttribute('aria-expanded','true')
 await expect(control).toHaveAttribute('aria-controls',/.+/)
 const list=page.locator(`[id="${await control.getAttribute('aria-controls')}"]`)
 await expect(list).toBeVisible()
 // Opening QSelect schedules its initial option/focus after the portal renders.
 // Finish that lifecycle before Home/type-ahead so it cannot overwrite our choice.
 await expect(page.locator('.q-menu[class*="-enter-active"], .q-dialog [class*="-enter-active"]')).toHaveCount(0)
 await expect.poll(()=>list.getByRole('option').count()).toBeGreaterThan(0)
 await expect(control).toBeFocused()
 await page.keyboard.press('Home')
 if(text!=='Все'&&text!=='Все точки'&&text!=='Все дни')await typeNativeOption(page,text)
 await expect(control).toHaveAttribute('aria-activedescendant',/.+/)
 await expect.poll(()=>control.evaluate(element=>document.getElementById(element.getAttribute('aria-activedescendant')??'')?.textContent??'')).toContain(text)
 await page.keyboard.press('Enter')
 await expect(control).toHaveAttribute('aria-expanded','false')
 await expect(list).toHaveCount(0)
}

test('клавиатура охватывает цены переводы отказы заказы правило поток reset рост период и все фильтры',async({page})=>{
 const firstLocationName='Речной киоск',secondLocationName='Вокзальный павильон'
 let state=newGame(3000)
 for(const action of [{type:'open',name:firstLocationName},{type:'transfer',direction:'in',amount:1000},{type:'order',quantity:100,arrivalDay:1},{type:'next-day'},{type:'start-trading'},{type:'sell',quantity:10},{type:'open',name:secondLocationName},{type:'select-location',id:'location-1'}] satisfies Action[])state=applyAction(state,action,config)
 for(let i=0;i<3;i++){state=applyAction(state,{type:'transfer',direction:'in',amount:1},config);state=applyAction(state,{type:'transfer',direction:'out',amount:1},config)}
 await setup(page);await seed(page,state);await expect(page.getByTestId('cash')).toHaveText('700')
 await openHud(page,'Торговля',true); await input(page,page.getByLabel('Цена закупки'),'5');await openHud(page,'Торговля',true); await input(page,page.getByLabel('Цена продажи'),'20');await page.keyboard.press('Enter');await expect(page.locator('p.sr-only[role="status"]')).toHaveText('Цены точки сохранены')
 await openHud(page,'Торговля',true); await input(page,page.getByLabel('Сумма перевода'),'100');await page.keyboard.press('Enter');await expect(page.getByTestId('cash')).toHaveText('800');await openHud(page,'Торговля',true); await activate(page,page.getByRole('button',{name:'Забрать себе'}));await expect(page.getByTestId('cash')).toHaveText('700')
 await openHud(page,'Торговля',true); await input(page,page.getByLabel('Количество чая').first(),'9999');await page.keyboard.press('Enter');await expect(page.locator('p.sr-only[role="status"]')).toContainText('Недостаточно средств');await expect(page.getByTestId('reserved')).toHaveText('0');await openHud(page,'Торговля',true); await input(page,page.getByLabel('Количество чая').first(),'2');await openHud(page,'Торговля',true); await choose(page,page.getByRole('combobox',{name:'День прибытия',exact:true}),'2-й день');await activate(page,page.getByRole('button',{name:'Подтвердить заказ',exact:true}));await expect(page.getByTestId('reserved')).toHaveText('10')
 await prepareLegacyRule(page,10,1); await openHud(page,'Автозаказ',true); const time=page.getByLabel('Время старого правила');await tabTo(page,time);await page.keyboard.press('ArrowUp');await expect(time).toHaveValue('11:00');await openHud(page,'Автозаказ',true); await input(page,page.getByLabel('Минимум старого правила'),'1');await page.keyboard.press('Enter');await openHud(page,'Автозаказ',true); await expect(page.getByRole('switch',{name:'Старое динамическое правило активно'})).toBeChecked();expect((await stored(page)).location.automation.hour).toBe(11);await openHud(page,'Автозаказ',true); await activate(page,page.getByRole('switch',{name:'Старое динамическое правило активно'}));await openHud(page,'Автозаказ',true); await expect(page.getByRole('switch',{name:'Старое динамическое правило активно'})).not.toBeChecked()
 await prepareAction(page,{type:'simulate',days:1,customers:1});await expect(page.getByTestId('stock')).toHaveText('91')
 await openHud(page,'Торговля',true); await activate(page,page.getByRole('button',{name:'Начать торговый день'}));await openHud(page,'Торговля',true); await expect(page.getByRole('button',{name:'Продать',exact:true})).toBeEnabled();await openHud(page,'Торговля',true); await input(page,page.getByLabel('Количество чая').last(),'92');await page.keyboard.press('Enter');await expect(page.locator('p.sr-only[role="status"]')).toContainText('Недостаточно товара');await expect(page.getByTestId('stock')).toHaveText('91');await openHud(page,'Торговля',true); await input(page,page.getByLabel('Количество чая').last(),'1');await page.keyboard.press('Enter');await expect(page.getByTestId('cash')).toHaveText('730')
 await openHud(page,'Прогноз',true); await activate(page,page.getByRole('button',{name:'Сбросить прогноз точки'}));await expect(page.locator('p.sr-only[role="status"]')).toHaveText('Прогноз сброшен; история и заказы сохранены')
 await openHud(page,'Настройки',true); await activate(page,page.getByRole('button',{name:/Улучшить до.*[Мм]агазин/}));await expect(page.getByTestId('cash')).toHaveText('530');await openAnotherLocation(page,'Набережная');expect((await stored(page)).locations).toHaveLength(3);await closeHud(page); await choose(page,page.getByLabel('Выбранная точка'),firstLocationName);await expect(page.locator('p.sr-only[role="status"]')).toHaveText('Точка выбрана');await expect(page.getByTestId('cash')).toHaveText('530')
 await openHud(page,'Итоги',true); await choose(page,page.getByRole('combobox',{name:'Период',exact:true}),'Выбрать дни');await choose(page,page.getByRole('combobox',{name:'С дня',exact:true}),'День 1');await openHud(page,'Итоги',true); await choose(page,page.getByRole('combobox',{name:'По день',exact:true}),'День 2');await openHud(page,'Итоги',true); await expect(page.getByTestId('profit')).toHaveText('180 KRD')
 const journal=page.getByTestId('operation-journal');await openHud(page,'Журнал',true); await choose(page,journal.getByRole('combobox',{name:/^Точка/}),firstLocationName);await openHud(page,'Журнал',true); await expect(journal.getByRole('combobox',{name:/^Точка/}).locator('..')).toContainText(firstLocationName);await openHud(page,'Журнал',true); await choose(page,page.getByLabel('Тип операции'),'Продажа');await openHud(page,'Журнал',true); await choose(page,page.getByRole('combobox',{name:'День',exact:true}),'День 1');await openHud(page,'Журнал',true); await input(page,page.getByLabel('Поиск операций'),'чай');await openHud(page,'Журнал',true); await expect(page.getByTestId('filtered-totals')).toHaveText('Операций: 2 · Изменение кассы: +220 KRD')
 await openHud(page,'Журнал',true);await input(page,page.getByLabel('Поиск операций'),'');await choose(page,page.getByRole('combobox',{name:'День',exact:true}),'Все дни');await choose(page,page.getByLabel('Тип операции'),'Все');await choose(page,journal.getByRole('combobox',{name:/^Точка/}),'Все точки')
 await expect(page.getByTestId('filtered-totals')).toContainText('Операций: 18')
 const window=journal.locator('.evidence-table .q-table__middle');await window.focus();await expect(window).toBeFocused();await page.keyboard.press('End');await expect(page.getByRole('dialog',{name:'Статистика'})).toBeVisible();await page.keyboard.press('Home');await expect(window).toBeFocused()
})
