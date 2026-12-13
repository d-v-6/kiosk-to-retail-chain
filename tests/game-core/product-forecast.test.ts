import { describe, expect, it } from 'vitest'
import { applyAction } from '../../src/game-core/actions'
import { checkAutoOrder, productOrderForecast } from '../../src/game-core/auto-replenishment'
import { forecastEvidence } from '../../src/game-core/forecast-evidence'
import { contractDemoConfig as demoConfig } from '../fixtures/retail-contract-config'
import { newGame } from '../../src/game-core/game-state'

function prepared() {
 let state=applyAction(newGame(1000),{type:'open'},demoConfig)
 state=applyAction(state,{type:'transfer',direction:'in',amount:500},demoConfig)
 state.day=4; state.hour=10
 const loc=state.location!
 loc.automation={enabled:true,hour:10,minimum:10,lastCheckedDay:null}
 loc.products!.find(p=>p.productId==='water')!.demand=[1,2,3].map(day=>({day,sold:4,unfulfilled:2}))
 loc.products!.find(p=>p.productId==='juice')!.demand=[1,2,3].map(day=>({day,sold:1,unfulfilled:0}))
 return state
}
describe('product forecasts and automated orders',()=>{
 it('keeps demand histories for products and the legacy tea independent',()=>{
  const state=prepared();state.location!.demand=[1,2,3].map(day=>({day,sold:9,unfulfilled:0}))
  expect(forecastEvidence(state,4,0,'water').value).toBe(6)
  expect(forecastEvidence(state,4,0,'juice').value).toBe(1)
  expect(forecastEvidence(state,4,0).value).toBe(9)
 })
 it('forecasts stock and inbound by product and snapshots each decision',()=>{
  const state=prepared(),loc=state.location!
  loc.products!.find(p=>p.productId==='water')!.lots=[{quantity:4,price:5}]
  loc.products!.find(p=>p.productId==='juice')!.lots=[{quantity:8,price:8}]
  loc.orders.push({id:'basket',quantity:7,amount:43,arrivalDay:5,status:'planned',lines:[{productId:'water',quantity:5,unitPrice:5},{productId:'juice',quantity:2,unitPrice:9}]})
  loc.reserved=43
  checkAutoOrder(state,demoConfig)
  const auto=loc.orders.filter(o=>o.source==='auto')
  expect(auto).toHaveLength(2)
  const water=auto.find(o=>o.lines?.[0]?.productId==='water')!
  const juice=auto.find(o=>o.lines?.[0]?.productId==='juice')!
  expect(water.forecast).toMatchObject({stock:4,inbound:5,unitPrice:5})
  expect(juice.forecast).toMatchObject({stock:8,inbound:2,unitPrice:8})
  expect(water.forecast!.daily.value).toBe(6);expect(juice.forecast!.daily.value).toBe(1)
  const snapshot=JSON.stringify(water.forecast);loc.products![0]!.demand.length=0;expect(JSON.stringify(water.forecast)).toBe(snapshot)
 })
 it('uses the actual retail opening time for expected arrival, not legacy arrivalHour',()=>{
  const state=prepared(),config={...demoConfig,arrivalHour:18}
  expect(productOrderForecast(state,config,'water').demandUntilArrival).toBe(6)
  checkAutoOrder(state,config)
  expect(state.location!.orders.find(order=>order.lines?.[0]?.productId==='water')?.forecast?.demandUntilArrival).toBe(6)
 })
 it('captures the configured initial forecast when resetting before three days of evidence',()=>{
  let state=prepared();state.day=1
  state=applyAction(state,{type:'reset-demand'},demoConfig)
  const water=state.location!.products!.find(product=>product.productId==='water')!
  expect(water.demandBeforeReset).toBeCloseTo(5.1)
 })
 it('snapshots each product forecast at every reset without mixing locations or earlier reset horizons',()=>{
  let state=prepared();state=applyAction(state,{type:'reset-demand'},demoConfig)
  let water=state.location!.products!.find(product=>product.productId==='water')!
  let juice=state.location!.products!.find(product=>product.productId==='juice')!
  expect(water.demandBeforeReset).toBe(6);expect(juice.demandBeforeReset).toBe(1)
  expect(forecastEvidence(state,4,0,'water').source).toBe('initial')
  state.day=8
  water.demand.push(...[5,6,7].map(day=>({day,sold:2,unfulfilled:1})))
  juice.demand.push(...[5,6,7].map(day=>({day,sold:4,unfulfilled:0})))
  state=applyAction(state,{type:'reset-demand'},demoConfig)
  water=state.location!.products!.find(product=>product.productId==='water')!
  juice=state.location!.products!.find(product=>product.productId==='juice')!
  expect(water.demandBeforeReset).toBe(3);expect(juice.demandBeforeReset).toBe(4)
  expect(JSON.parse(JSON.stringify(state)).location.products.find((product:{productId:string})=>product.productId==='water').demandBeforeReset).toBe(3)
 })
 it('records an insufficient-funds decision without reserving or mixing other product lines',()=>{
  const state=prepared(),loc=state.location!;loc.cash=7;loc.reserved=0
  checkAutoOrder(state,demoConfig)
  const auto=loc.orders.filter(order=>order.source==='auto')
  expect(auto).toHaveLength(2);expect(auto.every(order=>order.status==='failed')).toBe(true)
  expect(loc.reserved).toBe(0);expect(loc.cash).toBe(7)
  expect(auto.map(order=>order.lines?.[0]?.productId)).toEqual(['water','juice'])
  expect(auto.every(order=>order.reason==='Недостаточно средств')).toBe(true)
  checkAutoOrder(state,demoConfig);expect(loc.orders).toHaveLength(2)
 })
 it('retains existing tea automation when a saved location has legacy tea',()=>{
  const state=prepared(),loc=state.location!
  loc.lots=[{quantity:1,price:5}];loc.demand=[1,2,3].map(day=>({day,sold:3,unfulfilled:0}))
  checkAutoOrder(state,demoConfig)
  const legacy=loc.orders.find(order=>order.source==='auto'&&!order.lines)
  expect(legacy?.forecast?.daily.value).toBe(3)
  expect(loc.orders.some(order=>order.lines?.[0]?.productId==='water')).toBe(true)
 })
 it('uses only the selected location and retains legacy tea behaviour without retail',()=>{
  const state=prepared(),first=state.location!
  const second=structuredClone(first);second.id='second';second.products!.find(p=>p.productId==='water')!.demand=[1,2,3].map(day=>({day,sold:2,unfulfilled:0}))
  state.locations!.push(second);state.location=second;state.selectedLocationId='second'
  expect(forecastEvidence(state,4,0,'water').value).toBe(2)
  checkAutoOrder(state,demoConfig);expect(first.orders).toHaveLength(0);expect(second.orders.some(o=>o.source==='auto')).toBe(true)
  const legacy=prepared();legacy.location!.products=[];legacy.location!.demand=[1,2,3].map(day=>({day,sold:3,unfulfilled:0}))
  const {retail: _retail,...legacyConfig}=demoConfig
  checkAutoOrder(legacy,legacyConfig);expect(legacy.location!.orders[0]?.lines).toBeUndefined();expect(legacy.location!.orders[0]?.forecast?.daily.value).toBe(3)
 })
})
