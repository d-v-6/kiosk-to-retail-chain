import { describe, expect, it, vi } from 'vitest'
import { applyAction } from '../../src/game-core/actions'
import { newGame, stock } from '../../src/game-core/game-state'
import { closeExpenses } from '../../src/game-core/regular-expenses'
import { sell } from '../../src/game-core/trade-actions'
import { testConfig } from './test-config'

function shop() { const s=applyAction(newGame(1000),{type:'open'},testConfig); s.location!.cash=1000;s.location!.lots=[{quantity:100,price:5}];return s }
describe('audit: event isolation and atomic boundaries',()=>{
 it('продажа А не подавляет проверку Б в тот же час',()=>{let s=shop();s=applyAction(s,{type:'open'},testConfig);s.location!.cash=100;s=applyAction(s,{type:'select-location',id:'location-1'},testConfig);s=applyAction(s,{type:'sell',quantity:1},testConfig);s=applyAction(s,{type:'select-location',id:'location-2'},testConfig);s=applyAction(s,{type:'configure-auto',enabled:true,hour:10,minimum:1},testConfig);const a=structuredClone(s.locations![0]);s=applyAction(s,{type:'next-day'},testConfig);expect(s.locations![0]!.cash).toBe(a!.cash);expect(s.locations![1]!.automation?.lastCheckedDay).toBe(0);expect(s.locations![1]!.orders).toHaveLength(1);expect(s.locations![1]!.orders[0]).toMatchObject({status:'delivered',quantity:6,amount:30,arrivalDay:1})})
 it('правило включённое до ручной продажи проверяется перед ней в том же часу',()=>{let s=shop();s.location!.lots=[];s=applyAction(s,{type:'configure-auto',enabled:true,hour:10,minimum:1},testConfig);s.location!.lots=[{quantity:1,price:5}];s=applyAction(s,{type:'sell',quantity:1},testConfig);expect(s.location!.orders).toHaveLength(1);expect(s.location!.orders[0]).toMatchObject({quantity:5,amount:25,createdDay:0,createdHour:10});expect(s.location!.reserved).toBe(25);expect(stock(s)).toBe(0)})
 it('повтор закрытия дня не повторяет начисление розыгрыш и оплату',()=>{const random=vi.fn(()=>.5);const cfg={...testConfig,random,expenses:{kiosk:[{name:'Аренда',description:'',periodDays:1,min:30,max:40}],store:[]}};const s=shop();closeExpenses(s,cfg);const once=structuredClone(s);closeExpenses(s,cfg);expect(s).toEqual(once);expect(random).toHaveBeenCalledTimes(1);s.day++;closeExpenses(s,cfg);expect(s.location!.accruals).toHaveLength(2);expect(random).toHaveBeenCalledTimes(2)})
 it('прямой отказ продажи по переполнению не изменяет FIFO',()=>{const s=shop();s.location!.lots=[{quantity:2,price:5}];const before=structuredClone(s);expect(()=>sell(s,2,{...testConfig,salePrice:Number.MAX_SAFE_INTEGER})).toThrow('велика');expect(s).toEqual(before)})
 it('перевод не допускает переполнение результирующей кассы',()=>{const s=shop();s.location!.cash=Number.MAX_SAFE_INTEGER;const before=structuredClone(s);expect(()=>applyAction(s,{type:'transfer',direction:'in',amount:1},testConfig)).toThrow();expect(s).toEqual(before)})
 it.each([Number.MAX_SAFE_INTEGER+1,Infinity,NaN,-1,1.5])('минимум автозаказа %s отклоняется атомарно',minimum=>{const s=shop(),before=structuredClone(s);expect(()=>applyAction(s,{type:'configure-auto',enabled:true,hour:10,minimum},testConfig)).toThrow();expect(s).toEqual(before)})
})
