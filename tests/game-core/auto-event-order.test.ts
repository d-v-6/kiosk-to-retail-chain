import { expect, it } from 'vitest'
import { applyAction } from '../../src/game-core/actions'
import { newGame, stock } from '../../src/game-core/game-state'
import { testConfig } from './test-config'

it('не проверяет новое правило задним числом после продажи в тот же час', () => {
 let s=applyAction(newGame(1000),{type:'open'},testConfig)
 s.owner=0; s.location!.cash=1000; s.location!.demand=[{day:0,sold:0,unfulfilled:10}]
 s.locations!.push({id:'location-2',name:'Б',level:'kiosk',cash:200,reserved:0,lots:[],orders:[]})
 s=applyAction(s,{type:'order',quantity:100,arrivalDay:1},testConfig)
 s=applyAction(s,{type:'next-day'},testConfig)
 s=applyAction(s,{type:'start-trading'},testConfig)
 s=applyAction(s,{type:'sell',quantity:10},testConfig)
 s=applyAction(s,{type:'next-day'},testConfig)
 s=applyAction(s,{type:'start-trading'},testConfig)
 s=applyAction(s,{type:'sell',quantity:10},testConfig)
 expect([s.day,s.hour,stock(s),s.location!.cash]).toEqual([2,10,80,900])
 s=applyAction(s,{type:'configure-auto',enabled:true,hour:10,minimum:90},testConfig)
 s=applyAction(s,{type:'next-day'},testConfig)
 expect(s.location!.orders.filter(o=>o.source==='auto')).toHaveLength(0)
 s=applyAction(s,{type:'start-trading'},testConfig)
 expect(s.location!.orders.filter(o=>o.source==='auto').map(o=>[o.createdDay,o.quantity,o.amount,o.arrivalDay])).toEqual([[3,20,100,4]])
 s=applyAction(s,{type:'configure-auto',enabled:false,hour:10,minimum:90},testConfig)
 s=applyAction(s,{type:'sell',quantity:10},testConfig)
 s=applyAction(s,{type:'next-day'},testConfig)
 expect(s.location!.orders.map(o=>[o.status,o.quantity,o.amount])).toEqual([['delivered',100,500],['delivered',20,100]])
 s=applyAction(s,{type:'transfer',direction:'out',amount:100},testConfig)
 expect([s.location!.cash,s.owner,stock(s)]).toEqual([900,100,90])
 const sales=s.entries.filter(e=>e.kind==='Продажа')
 expect(sales.reduce((n,e)=>n+e.amount-Number(e.detail.replace('Себестоимость ','')),0)).toBe(450)
 s=applyAction(s,{type:'select-location',id:'location-2'},testConfig)
 expect([s.location!.cash,stock(s)]).toEqual([200,0])
})

it('проверяет до открытия и более поздний час после продажи, сохраняя запрет после JSON roundtrip',()=>{
 let s=applyAction(newGame(1000),{type:'open'},testConfig);s.location!.cash=1000
 s=applyAction(s,{type:'order',quantity:100,arrivalDay:1},testConfig)
 s=applyAction(s,{type:'next-day'},testConfig)
 const morning=applyAction(s,{type:'configure-auto',enabled:true,hour:10,minimum:200},testConfig)
 const checked=applyAction(morning,{type:'start-trading'},testConfig)
 expect(checked.location!.orders.filter(o=>o.source==='auto')).toMatchObject([{quantity:105,amount:525,arrivalDay:2,status:'failed',reason:'Недостаточно средств',createdHour:10}])
 s=applyAction(s,{type:'start-trading'},testConfig)
 s=applyAction(s,{type:'sell',quantity:1},testConfig)
 const same=applyAction(s,{type:'configure-auto',enabled:true,hour:10,minimum:200},testConfig)
 const reloaded=JSON.parse(JSON.stringify(same)) as typeof same
 expect(applyAction(reloaded,{type:'next-day'},testConfig).location!.orders.filter(o=>o.source==='auto')).toHaveLength(0)
 const later=applyAction(s,{type:'configure-auto',enabled:true,hour:11,minimum:200},testConfig)
 expect(applyAction(later,{type:'next-day'},testConfig).location!.orders.filter(o=>o.source==='auto')).toMatchObject([{quantity:106,amount:530,createdHour:11,arrivalDay:2,status:'failed'}])
})

it.each(['transfer','upgrade'] as const)('старое сохранение восстанавливает продажу текущего дня перед операцией %s', operation=>{
 let s=applyAction(newGame(1500),{type:'open'},testConfig)
 s=applyAction(s,{type:'transfer',direction:'in',amount:1000},testConfig)
 s=applyAction(s,{type:'order',quantity:100,arrivalDay:1},testConfig)
 s=applyAction(s,{type:'next-day'},testConfig)
 s=applyAction(s,{type:'start-trading'},testConfig)
 s=applyAction(s,{type:'sell',quantity:1},testConfig)
 s=operation==='transfer' ? applyAction(s,{type:'transfer',direction:'out',amount:1},testConfig) : applyAction(s,{type:'upgrade'},testConfig)
 expect(s.entries.at(-1)?.kind).not.toBe('Продажа')
 delete s.lastManualSale
 delete s.location!.lastManualSale
 for(const loc of s.locations??[])delete loc.lastManualSale
 s=applyAction(JSON.parse(JSON.stringify(s)) as typeof s,{type:'configure-auto',enabled:true,hour:10,minimum:200},testConfig)
 expect(s.lastManualSale).toEqual({day:1,hour:10})
 expect(s.location!.lastManualSale).toEqual({day:1,hour:10})
 s=applyAction(s,{type:'next-day'},testConfig)
 expect(s.location!.orders.filter(o=>o.source==='auto')).toHaveLength(0)
 s=applyAction(s,{type:'start-trading'},testConfig)
 expect(s.location!.orders.filter(o=>o.source==='auto')).toHaveLength(1)
})
