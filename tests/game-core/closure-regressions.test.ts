import {describe,expect,it} from 'vitest'
import {applyAction,applyActionCooperatively} from '../../src/game-core/actions'
import {checkAutoOrder} from '../../src/game-core/auto-replenishment'
import {earliestDeliveryDay} from '../../src/game-core/delivery-date'
import {newGame,normalizeGame,type GameState,type Entry} from '../../src/game-core/game-state'
import {levelDescriptor,levelTransition}
from '../../src/game-core/game-config'
import {contractDemoConfig as demoConfig} from '../fixtures/retail-contract-config'
import type {GameConfig} from '../../src/game-core/game-config'
import {testConfig} from './test-config'
const cfg={...testConfig,tradeStart:10,tradeEnd:18,startingDemand:5,storeCustomerMultiplier:1,expenses:{kiosk:[{name:'А',description:'',periodDays:1,amount:1}],store:[{name:'Б',description:'',periodDays:1,amount:2}]}}
function shop(){const s=applyAction(newGame(1000),{type:'open'},testConfig);s.location!.cash=1000;return s}
function world(){const s=newGame(0);s.hour=9;s.locations=[{id:'a',name:'А',level:'kiosk',openedDay:0,levelStartDay:0,cash:100,reserved:5,lots:[{quantity:2,price:5}],orders:[{id:'incoming-a',quantity:1,amount:5,arrivalDay:1,status:'planned',source:'manual'}],salePrice:20},{id:'b',name:'Б',level:'store',openedDay:0,levelStartDay:0,cash:200,reserved:8,lots:[{quantity:2,price:8}],orders:[{id:'incoming-b',quantity:1,amount:8,arrivalDay:1,status:'planned',source:'manual'}],salePrice:30}];s.location=s.locations[0]!;s.selectedLocationId='a';return normalizeGame(s)}
function meaningful(rows:Entry[]){return rows.map(e=>({day:e.day,location:e.locationId,kind:e.kind,amount:e.amount,quantity:e.quantity,cash:e.cashDelta,stock:e.stockDelta,product:e.product??null,detail:e.detail.replace(/ · expense-.*/, '')}))}
const expected=[
 {day:0,location:'a',kind:'Продажа',amount:20,quantity:1,cash:20,stock:-1,product:'Чай',detail:'Себестоимость 5'},
 {day:0,location:'b',kind:'Продажа',amount:30,quantity:1,cash:30,stock:-1,product:'Чай',detail:'Себестоимость 8'},
 {day:0,location:'a',kind:'Начисление',amount:1,quantity:0,cash:0,stock:0,product:null,detail:'А'},
 {day:0,location:'a',kind:'Оплата расхода',amount:1,quantity:0,cash:-1,stock:0,product:null,detail:'А'},
 {day:0,location:'b',kind:'Начисление',amount:2,quantity:0,cash:0,stock:0,product:null,detail:'Б'},
 {day:0,location:'b',kind:'Оплата расхода',amount:2,quantity:0,cash:-2,stock:0,product:null,detail:'Б'},
 {day:1,location:'a',kind:'Поставка',amount:5,quantity:1,cash:-5,stock:1,product:'Чай',detail:'incoming-a'},
 {day:1,location:'b',kind:'Поставка',amount:8,quantity:1,cash:-8,stock:1,product:'Чай',detail:'incoming-b'}
]
describe('closure regressions with independent expected effects',()=>{
 it('cooperative путь совпадает с независимо заданным полным значимым журналом двух точек',async()=>{const s=await applyActionCooperatively(world(),{type:'simulate',days:1,customers:1},cfg);expect(meaningful(s.entries)).toEqual(expected);expect(s.locations!.map(l=>l.cash)).toEqual([114,220]);expect(s.locations!.map(l=>l.lots.reduce((n,lot)=>n+lot.quantity,0))).toEqual([2,2])})

 it('следующий день на MAX_SAFE_INTEGER отклоняется без частичного эффекта',()=>{const s=shop();s.day=Number.MAX_SAFE_INTEGER;const before=structuredClone(s);expect(()=>applyAction(s,{type:'next-day'},testConfig)).toThrow();expect(s).toEqual(before)})
 it('ближайшая дата не допускает переполнение ни до ни после cutoff',()=>{for(const hour of [18,18+1/60])expect(()=>earliestDeliveryDay(Number.MAX_SAFE_INTEGER,hour,testConfig)).toThrow()})
 it('автозаказ сохраняет источник среднее и входные завершённые дни навсегда',()=>{let s=shop();s.day=3;s.location!.demand=[{day:0,sold:4,unfulfilled:2},{day:1,sold:8,unfulfilled:0},{day:2,sold:7,unfulfilled:3}];s.location!.automation={enabled:true,hour:10,minimum:20,lastCheckedDay:null};checkAutoOrder(s,{...testConfig,startingDemand:5});const order=s.location!.orders[0]!;expect(order).toMatchObject({quantity:28,amount:140,forecast:{version:1,daily:{source:'average',initial:5,value:8,days:[{day:0,sold:4,unfulfilled:2,total:6},{day:1,sold:8,unfulfilled:0,total:8},{day:2,sold:7,unfulfilled:3,total:10}]}}});const historical=structuredClone(order);s.day=7;s.location!.demand!.push({day:3,sold:50,unfulfilled:0});s=applyAction(s,{type:'reset-demand'},testConfig);expect(s.location!.orders[0]).toEqual(historical)})
 it('переход и поток управляются конфигом без третьего уровня и изменения default баланса',()=>{const custom:GameConfig={...testConfig,levels:{kiosk:{name:'Киоск',description:'Локальный формат',scene:'kiosk',customerMultiplier:1,expenses:[]},store:{name:'Маркет',description:'Большая точка',scene:'store',customerMultiplier:3,expenses:[]}},transitions:{kiosk:{to:'store',cost:50,minimumCompletedDays:2},store:null}};let s=shop();const before=structuredClone(s);expect(()=>applyAction(s,{type:'upgrade'},custom)).toThrow('завершённых');expect(s).toEqual(before);s.day=2;s=applyAction(s,{type:'upgrade'},custom);expect([s.location!.level,s.location!.cash]).toEqual(['store',950]);s.location!.lots=[{quantity:20,price:5}];s=applyAction(s,{type:'simulate',days:1,customers:2},custom);expect(s.location!.demand?.find(d=>d.day===2)?.sold).toBe(6)})
 it('ручной путь совпадает с независимо заданным полным значимым журналом двух точек',()=>{let s=world();s=applyAction(s,{type:'start-trading'},cfg);s=applyAction(s,{type:'sell',quantity:1},cfg);s=applyAction(s,{type:'select-location',id:'b'},cfg);s=applyAction(s,{type:'sell',quantity:1},cfg);s=applyAction(s,{type:'select-location',id:'a'},cfg);s=applyAction(s,{type:'next-day'},cfg);expect(meaningful(s.entries)).toEqual(expected);expect(s.locations!.map(l=>l.cash)).toEqual([114,220]);expect(new Set(s.entries.map(e=>e.id)).size).toBe(8)})
 it('пакет совпадает с независимо заданным полным значимым журналом двух точек',()=>{const s=applyAction(world(),{type:'simulate',days:1,customers:1},cfg);expect(meaningful(s.entries)).toEqual(expected);expect(s.locations!.map(l=>l.cash)).toEqual([114,220])})
})

it('demoConfig сохраняет независимые defaults описателей и фактическую стоимость перехода',()=>{
 expect(demoConfig).toMatchObject({ownerStart:1000,openingCost:100,upgradeCost:200,purchasePrice:5,salePrice:20,cutoffHour:18,minimumDeliveryDays:1,arrivalHour:9,tradeStart:9,tradeEnd:18,startingDemand:5,storeCustomerMultiplier:2})
 expect(levelDescriptor(demoConfig,'kiosk')).toEqual({name:'Ларёк',description:'Небольшая торговая точка',scene:'kiosk',customerMultiplier:1,expenses:[{name:'Содержание ларька',description:'Ежедневные расходы точки',periodDays:1,min:2,max:4}]})
 expect(levelDescriptor(demoConfig,'store')).toEqual({name:'Магазин',description:'Большая торговая точка',scene:'store',customerMultiplier:2,expenses:[{name:'Содержание магазина',description:'Ежедневные расходы магазина',periodDays:1,min:4,max:6}]})
 expect(levelTransition(demoConfig,'kiosk')).toEqual({to:'store',cost:200});expect(levelTransition(demoConfig,'store')).toBeNull()
 let state=applyAction(newGame(demoConfig.ownerStart),{type:'open'},demoConfig)
 expect(state.owner).toBe(900);expect(state.location).toMatchObject({level:'kiosk',cash:0,reserved:0})
 state=applyAction(state,{type:'transfer',direction:'in',amount:400},demoConfig)
 state=applyAction(state,{type:'upgrade'},demoConfig)
 expect(state.owner).toBe(500);expect(state.location).toMatchObject({level:'store',cash:200,reserved:0})
 expect(state.entries.map(entry=>[entry.kind,entry.amount,entry.cashDelta])).toEqual([['Открытие',100,0],['Пополнение',400,400],['Улучшение',200,-200]])
})

it('торговля demoConfig начинается ровно в 09:00, а в 08:59 отклоняется без изменений',()=>{
 const state=applyAction(newGame(demoConfig.ownerStart),{type:'open'},demoConfig)
 state.location!.lots=[{quantity:1,price:5}]
 state.hour=8+59/60
 const before=structuredClone(state)
 expect(()=>applyAction(state,{type:'sell',quantity:1},demoConfig)).toThrow('торговые часы')
 expect(state).toEqual(before)
 state.hour=9
 const sold=applyAction(state,{type:'sell',quantity:1},demoConfig)
 expect(sold.location!.lots[0]!.quantity).toBe(0)
 expect(sold.entries.at(-1)).toMatchObject({kind:'Продажа',quantity:1,amount:20,cashDelta:20,stockDelta:-1})
})
