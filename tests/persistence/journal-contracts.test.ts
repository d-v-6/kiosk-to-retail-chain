import {expect,it} from 'vitest'
import {queryJournal} from '../../src/persistence/journal-query'
import {periodSummary} from '../../src/game-core/period-summary'
import type {Entry} from '../../src/game-core/game-state'
import {newGame,validateGameState} from '../../src/game-core/game-state'
import { contractDemoConfig as demoConfig } from '../fixtures/retail-contract-config'
import {applyAction} from '../../src/game-core/actions'
const rows:Entry[]=Array.from({length:10000},(_,i)=>({id:String(i),locationId:i%3===0?'b':'a',day:i%4,kind:i%2?'Продажа':'Пополнение',...(i%2?{product:'Чай'}:{}),amount:i%2?20:10,quantity:i%2?1:0,cashDelta:i%2?20:10,stockDelta:i%2?-1:0,detail:i%2?'Себестоимость 5':'Перевод владельца'}))
it('смешанный журнал: комбинация фильтров порядок страниц и итоги всего результата',()=>{const expected=rows.filter(e=>e.locationId==='a'&&e.day===1&&e.kind==='Продажа');const filter={locationId:'a',search:'  ЧАЙ ',kind:'Продажа',day:1,pageSize:7};for(const page of [1,2,Math.ceil(expected.length/7)]){const result=queryJournal(rows,{...filter,page});expect(result.rows.map(e=>e.id)).toEqual(expected.slice().reverse().slice((page-1)*7,page*7).map(e=>e.id));expect(result.count).toBe(expected.length);expect(result.totals).toEqual({cash:expected.length*20,stock:-expected.length,amount:expected.length*20})}expect(queryJournal(rows,{...filter,search:'не существует'})).toEqual({rows:[],count:0,totals:{cash:0,stock:0,amount:0}})})
it('период включает обе границы пустой и обратный диапазоны дают ноль',()=>{const summary=periodSummary(rows,'a',1,1);const expected=rows.filter(e=>e.locationId==='a'&&e.day===1);expect(summary.revenue).toBe(expected.length*20);expect(summary.profit).toBe(expected.length*15);for(const [from,to] of [[10,11],[3,1]])expect(periodSummary(rows,'a',from,to)).toMatchObject({revenue:0,cost:0,profit:0,cashChange:0});expect(periodSummary(rows,'missing')).toMatchObject({revenue:0,cost:0,profit:0,cashChange:0})})
it('поиск по настроенному названию находит поставки и продажи товара с учётом точки и итогов',()=>{
 const entries:Entry[]=[
  {id:'1',locationId:'a',day:1,kind:'Поставка',product:'water',productId:'water',amount:10,quantity:2,cashDelta:-10,stockDelta:2,detail:'order-1'},
  {id:'2',locationId:'a',day:1,kind:'Продажа',product:'Вода',productId:'water',amount:7,quantity:1,cashDelta:7,stockDelta:-1,detail:'Себестоимость 5'},
  {id:'3',locationId:'b',day:1,kind:'Поставка',product:'water',productId:'water',amount:5,quantity:1,cashDelta:-5,stockDelta:1,detail:'order-2'},
  {id:'4',locationId:'a',day:1,kind:'Продажа',amount:20,quantity:1,cashDelta:20,stockDelta:-1,detail:'Себестоимость 5'},
 ]
 const products=[{id:'water',name:'Вода'}]
 const result=queryJournal(entries,{locationId:'a',search:'  ВоДа ',page:1,pageSize:1},products)
 expect(result.count).toBe(2);expect(result.rows.map(row=>row.id)).toEqual(['2']);expect(result.totals).toEqual({cash:-3,stock:1,amount:17})
 expect(queryJournal(entries,{locationId:'a',search:'water',kind:'Поставка'},products).rows.map(row=>row.id)).toEqual(['1'])
 expect(queryJournal(entries,{search:'чай'}).rows.map(row=>row.id)).toEqual(['4'])
})
it('поставка воды после настоящего заказа находится по названию каталога',()=>{
 let state=newGame(1000)
 state=applyAction(state,{type:'open'},demoConfig)
 state=applyAction(state,{type:'transfer',direction:'in',amount:100},demoConfig)
 state=applyAction(state,{type:'order-products',lines:[{productId:'water',quantity:2}],arrivalDay:1},demoConfig)
 state=applyAction(state,{type:'advance-time',minutes:1470},demoConfig)
 const result=queryJournal(state.entries,{search:'Вода',kind:'Поставка'},demoConfig.retail!.products)
 expect(result.count).toBe(1);expect(result.rows[0]).toMatchObject({productId:'water',quantity:2,amount:10,cashDelta:-10})
})

it('валидная история MAX in/out/in сохраняет все строки и точный net cash при overflow общего amount',()=>{
 const maximum=Number.MAX_SAFE_INTEGER
 const settings={...demoConfig,ownerStart:maximum,openingCost:0}
 let state=applyAction(newGame(maximum),{type:'open'},settings)
 for(const direction of ['in','out','in'] as const)state=applyAction(state,{type:'transfer',direction,amount:maximum},settings)
 expect(()=>validateGameState(state,settings.retail!.products,settings.retail!.markup)).not.toThrow()
 expect(state.location!.cash).toBe(maximum)
 const transfers=state.entries.filter(entry=>entry.kind==='Пополнение'||entry.kind==='Вывод')
 expect(transfers).toHaveLength(3)
 const before=structuredClone(transfers)
 for(const page of [1,2]){
  const result=queryJournal(transfers,{page,pageSize:2}) as ReturnType<typeof queryJournal>&{totalsErrors?:{cash?:string;amount?:string}}
  expect(result.count).toBe(3)
  expect(result.rows).toEqual(transfers.slice().reverse().slice((page-1)*2,page*2))
  expect(result.totals.cash).toBe(maximum)
  expect(result.totals.stock).toBe(0)
  expect(result.totals.amount).toBeNull()
  expect(result.totalsErrors?.amount).toEqual(expect.any(String))
  expect(result.totalsErrors!.amount!.length).toBeGreaterThan(0)
  expect(result.totalsErrors?.cash).toBeUndefined()
 }
 expect(transfers).toEqual(before)
 // A valid filter may overflow cash independently of the unfiltered net.
 const inflows=queryJournal(transfers,{kind:'Пополнение'}) as ReturnType<typeof queryJournal>&{totalsErrors?:{cash?:string;amount?:string}}
 expect(inflows.count).toBe(2)
 expect(inflows.rows).toEqual([transfers[2],transfers[0]])
 expect(inflows.totals).toEqual({cash:null,amount:null,stock:0})
 expect(inflows.totalsErrors?.cash).toEqual(expect.any(String))
 expect(inflows.totalsErrors?.amount).toEqual(expect.any(String))
 const withdrawal=queryJournal(transfers,{kind:'Вывод'})
 expect(withdrawal).toEqual({rows:[transfers[1]],count:1,totals:{cash:-maximum,amount:maximum,stock:0}})
 expect(transfers).toEqual(before)
})

it('представимые дробные итоги журнала точны и не получают ложную ошибку агрегата',()=>{
 const entries:Entry[]=[0.1,0.2].map((amount,index)=>({id:`decimal-${index}`,locationId:'a',day:0,kind:'Пополнение',amount,quantity:0,cashDelta:amount,stockDelta:0,detail:'Перевод владельца'}))
 expect(queryJournal(entries,{})).toEqual({rows:entries.slice().reverse(),count:2,totals:{cash:0.3,amount:0.3,stock:0}})
})
