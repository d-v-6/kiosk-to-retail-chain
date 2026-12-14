import { describe, expect, it } from 'vitest'
import { applyAction } from '../../src/game-core/actions'
import { demoConfig, levelDescriptor, moneyConfig } from '../../src/game-core/game-config'
import { newGame, validateGameState } from '../../src/game-core/game-state'
import { startingStockQuote } from '../../src/game-core/starting-stock'
import { chooseStartingIntent, dailyVisitors } from '../../src/game-core/visit-demand'
import { initialProductForecast } from '../../src/game-core/demand-adaptation'
import { advanceMinutes } from '../../src/game-core/day-simulation'

const config=moneyConfig(demoConfig)
function initial(seed=1){return newGame(config.ownerStart,{initialMinute:510,randomSeed:seed,startingStockEligible:true})}
function opened(seed=1){return applyAction(initial(seed),{type:'open',name:'Первый',startingStock:true},config)}
describe('paid first kiosk calibration',()=>{
 it('quotes the catalogue and pays opening, transfer and delivery exactly once',()=>{
  const quote=startingStockQuote(config)
  expect(quote.quantity).toBe(98);expect(quote.amount).toBe(968)
  const state=opened()
  expect(state.owner).toBe(0);expect(state.location!.cash).toBe(182);expect(state.location!.reserved).toBe(0)
  expect(state.location!.products!.reduce((sum,item)=>sum+item.lots.reduce((sum,lot)=>sum+lot.quantity,0),0)).toBe(98)
  expect(state.location!.orders).toHaveLength(1);expect(state.location!.orders[0]!.status).toBe('delivered')
  expect(state.entries.filter(entry=>entry.kind==='Поставка').reduce((sum,entry)=>sum+entry.amount,0)).toBe(968)
  expect(state.startingStockEligible).toBeUndefined()
  const restored=JSON.parse(JSON.stringify(state))
  expect(()=>applyAction(restored,{type:'open',name:'Повтор',startingStock:true},config)).toThrow('недоступна')
  expect(restored).toEqual(state)
  validateGameState(state,config.retail!.products,config.retail!.markup)
 })
 it('keeps manual opening and rejects legacy privilege without changing old orders or stock',()=>{
  const manual=applyAction(initial(),{type:'open'},config)
  expect(manual.owner).toBe(1150);expect(manual.location!.cash).toBe(0);expect(manual.location!.orders).toEqual([])
  expect(manual.location!.startingKioskProfile).toBe(true)
  const old=newGame(1100,{initialMinute:510,randomSeed:1})
  const oldSnapshot=structuredClone(old)
  expect(()=>applyAction(old,{type:'open',startingStock:true},config)).toThrow('недоступна')
  expect(old).toEqual(oldSnapshot)
  const legacy=applyAction(old,{type:'open'},config)
  expect(legacy.owner).toBe(1000);expect(legacy.location!.startingKioskProfile).toBeUndefined()
  expect(dailyVisitors(config,legacy.location!)).toBe(650)
  expect(levelDescriptor(config,'kiosk',legacy.location).expenses[0]!.min).toBe(33)
 })
 it('keeps later points and store traffic, basket model and expenses outside the profile',()=>{
  let state=applyAction(initial(),{type:'open'},config)
  state.owner=2000
  state=applyAction(state,{type:'open'},config)
  expect(state.location!.startingKioskProfile).toBeUndefined();expect(dailyVisitors(config,state.location!)).toBe(650)
  const first=state.locations![0]!
  expect(dailyVisitors(config,first)).toBe(44)
  expect(levelDescriptor(config,'kiosk',first).expenses[0]!.amount).toBe(50)
  first.level='store'
  expect(dailyVisitors(config,first)).toBe(2000)
  expect(levelDescriptor(config,'store',first).expenses[0]!.min).toBe(105)
 })
 it('matches the exact starting forecast and handles a zero-demand catalogue',()=>{
  const state=opened()
  const daily=config.retail!.products.reduce((sum,product)=>sum+initialProductForecast(state,config,product,state.location!.products!.find(item=>item.productId===product.id)!),0)
  expect(daily).toBeCloseTo(44*.54*1.25,10)
  const empty={...config,retail:{...config.retail!,products:config.retail!.products.map(product=>({...product,demand:0}))}}
  expect(chooseStartingIntent(state,empty,state.location!)).toEqual([])
  expect(initialProductForecast(state,empty,empty.retail.products[0]!,state.location!.products![0]!)).toBe(0)
 })
 it('uses diverse wishlists and preserves price rejection without consulting stock',()=>{
  const state=opened(991),loc=state.location!
  let buyers=0,multiple=0
  for(let i=0;i<20000;i++){
   const intent=chooseStartingIntent(state,config,loc)
   expect(new Set(intent.map(item=>item.productId)).size).toBe(intent.length)
   expect(intent.every(item=>item.requested===1)).toBe(true)
   if(intent.length)buyers++
   if(intent.length===2)multiple++
  }
  expect(buyers/20000).toBeGreaterThan(.52);expect(buyers/20000).toBeLessThan(.56)
  expect(multiple/buyers).toBeGreaterThan(.23);expect(multiple/buyers).toBeLessThan(.27)
  loc.products!.forEach(item=>{item.currentMarkup=150;item.lots=[]})
  let expensive=0
  for(let i=0;i<10000;i++)if(chooseStartingIntent(state,config,loc).length)expensive++
  expect(expensive/10000).toBeLessThan(.04)
 })
 it('finances a normal first week from the paid shelf with simple daily replacement',()=>{
  let allVisitors=0,allBuyers=0,allMulti=0
  for(let seed=1;seed<=32;seed++){
   let state=opened(Math.imul(seed+91001,2654435761)>>>0)
   for(let day=0;day<7;day++){
    const loc=state.location!
    const lines=config.startingKiosk!.stock.flatMap(target=>{
     const stock=loc.products!.find(item=>item.productId===target.productId)!.lots.reduce((sum,lot)=>sum+lot.quantity,0)
     const incoming=loc.orders.filter(order=>order.status==='planned').reduce((sum,order)=>sum+(order.lines?.find(line=>line.productId===target.productId)?.quantity??0),0)
     const quantity=Math.max(0,target.quantity-stock-incoming)
     return quantity?[{productId:target.productId,quantity}]:[]
    })
    if(lines.length)state=applyAction(state,{type:'order-products',lines,arrivalDay:day+1},config)
    advanceMinutes(state,config,570)
    const completed=state.visitors!.filter(visit=>visit.day===day&&visit.status==='completed')
    allVisitors+=completed.length;allBuyers+=completed.filter(visit=>visit.result!.outcome==='purchase').length
    allMulti+=completed.filter(visit=>visit.result!.items.filter(item=>item.sold>0).length===2).length
    expect(state.location!.cash-state.location!.reserved).toBeGreaterThanOrEqual(0)
    expect(state.location!.accruals!.every(expense=>expense.paid)).toBe(true)
    validateGameState(state,config.retail!.products,config.retail!.markup)
    if(day<6)advanceMinutes(state,config,870)
   }
  }
  expect(allBuyers/allVisitors).toBeGreaterThan(.45);expect(allBuyers/allVisitors).toBeLessThan(.55)
  expect(allMulti/allBuyers).toBeGreaterThan(.20);expect(allMulti/allBuyers).toBeLessThan(.27)
 })
 it('produces about half actual purchases on multiple fully stocked first days',()=>{
  let visitors=0,purchases=0,multi=0
  for(let i=1;i<=128;i++){
   const state=opened(Math.imul(i,2654435761)>>>0)
   state.location!.products!.forEach(item=>{item.lots=[{quantity:100,price:config.retail!.products.find(product=>product.id===item.productId)!.basePrice}]})
   advanceMinutes(state,config,570)
   const completed=state.visitors!.filter(visit=>visit.status==='completed')
   visitors+=completed.length;purchases+=completed.filter(visit=>visit.result!.outcome==='purchase').length
   multi+=completed.filter(visit=>visit.result!.items.filter(item=>item.sold>0).length===2).length
   expect(state.location!.accruals![0]!.amount).toBe(50)
   validateGameState(state,config.retail!.products,config.retail!.markup)
  }
  expect(visitors/128).toBeGreaterThan(42);expect(visitors/128).toBeLessThan(46)
  expect(purchases/visitors).toBeGreaterThan(.50);expect(purchases/visitors).toBeLessThan(.56)
  expect(multi/purchases).toBeGreaterThan(.22);expect(multi/purchases).toBeLessThan(.28)
 })
})
