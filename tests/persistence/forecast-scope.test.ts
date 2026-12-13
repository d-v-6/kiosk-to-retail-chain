import { describe, expect, it } from 'vitest'
import { GameService } from '../../src/app/game-service'
import { applyAction } from '../../src/game-core/actions'
import { forecastEvidence } from '../../src/game-core/forecast-evidence'
import { contractDemoConfig as demoConfig } from '../fixtures/retail-contract-config'
import { newGame, type GameState } from '../../src/game-core/game-state'
import type { GameRepository } from '../../src/persistence/game-repository'

const config={...demoConfig,expenses:{kiosk:[],store:[]}}
function fixture(){
 let state=applyAction(newGame(1000,{initialMinute:540,randomSeed:1}),{type:'open',name:'Первая'},config)
 const first=state.selectedLocationId!
 state=applyAction(state,{type:'open',name:'Вторая'},config)
 const second=state.selectedLocationId!
 state=applyAction(state,{type:'select-location',id:first},config)
 state.day=4
 for(const [index,location] of state.locations!.entries()){
  location.demandStartDay=1
  location.demand=[1,2,3].map(day=>({day,sold:index?9:3,unfulfilled:0}))
  location.products!.forEach((product,productIndex)=>{product.demand=[1,2,3].map(day=>({day,sold:(index+1)*(productIndex+1)*3,unfulfilled:0}))})
 }
 return {state,first,second}
}
class Memory implements GameRepository{
 value:GameState
 saves=0
 fail=false
 constructor(state:GameState){this.value=structuredClone(state)}
 async load(){return structuredClone(this.value)}
 async save(state:GameState,revision:number|null){
  this.saves++
  if(this.fail)throw new Error('forced storage failure')
  if(this.value.revision!==revision)throw new Error('conflict')
  this.value=structuredClone(state)
 }
}

describe('forecast report location scope',()=>{
 it('resets the captured report point and every product without switching the scene or changing history',()=>{
  const {state,first,second}=fixture(),before=structuredClone(state)
  const next=applyAction(state,{type:'reset-demand',locationId:second},config)
  expect(state).toEqual(before)
  expect(next.selectedLocationId).toBe(first)
  expect(next.location?.id).toBe(first)
  expect(next.locations![0]).toEqual(before.locations![0])
  const target=next.locations![1]!
  expect(target.demandResetDay).toBe(4)
  expect(target.demandBeforeReset).toBe(9)
  expect(target.products!.map(product=>product.demandBeforeReset)).toEqual([6,12])
  expect(target.products!.map(product=>product.demand)).toEqual(before.locations![1]!.products!.map(product=>product.demand))
  expect(target.orders).toEqual(before.locations![1]!.orders)
  expect(target.cash).toBe(before.locations![1]!.cash)
  expect(next.entries).toEqual(before.entries)
  expect(next.revision).toBe(before.revision+1)
  expect(forecastEvidence({...next,location:target},4,5,'water').source).toBe('initial')
 })
 it('keeps calls without a location id backward compatible',()=>{
  const {state,first}=fixture()
  const explicit=applyAction(state,{type:'reset-demand',locationId:first},config)
  expect(applyAction(state,{type:'reset-demand'},config)).toEqual(explicit)
 })
 it('rejects a missing point before saving and preserves both points',async()=>{
  const {state}=fixture(),repository=new Memory(state),service=new GameService(repository,config)
  await service.initialize()
  const before=structuredClone(service.state)
  await expect(service.dispatch({type:'reset-demand',locationId:'missing'})).rejects.toThrow('Точка не найдена')
  expect(service.state).toEqual(before)
  expect(repository.value).toEqual(before)
  expect(repository.saves).toBe(0)
 })
 it('publishes neither point reset when storage rejects the atomic snapshot',async()=>{
  const {state,first,second}=fixture(),repository=new Memory(state),service=new GameService(repository,config)
  await service.initialize()
  const before=structuredClone(service.state)
  repository.fail=true
  await expect(service.dispatch({type:'reset-demand',locationId:second})).rejects.toThrow('forced storage failure')
  expect(service.state).toEqual(before)
  expect(repository.value).toEqual(before)
  expect(repository.saves).toBe(1)
  repository.fail=false
  const next=await service.dispatch({type:'reset-demand',locationId:second})
  expect(next.location?.id).toBe(first)
  expect(next.locations!.find(location=>location.id===second)?.demandResetDay).toBe(4)
  expect(repository.value).toEqual(next)
  expect(next.entries).toEqual(before!.entries)
 })
})
