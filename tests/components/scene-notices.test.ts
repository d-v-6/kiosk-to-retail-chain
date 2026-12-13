import { afterEach, describe, expect, it, vi } from 'vitest'
import { SceneNoticeQueue, sceneNoticeOffsets, visitNoticeContent, type SceneNotice } from '../../src/components/scene-notices'
import type { VisitResult } from '../../src/game-core/game-state'

describe('committed visit notification content',()=>{
  const money=(amount:number)=>`${amount} KRD`
  it('lists every actual purchase and separately reports partially missing quantities',()=>{
    const result:VisitResult={outcome:'purchase',amount:18,entryIds:['water-sale','juice-sale'],items:[
      {productId:'water',name:'Вода',requested:3,sold:2,unfulfilled:1,unitPrice:5,amount:10},
      {productId:'juice',name:'Сок',requested:1,sold:1,unfulfilled:0,unitPrice:8,amount:8},
    ]}
    const original=structuredClone(result)
    expect(visitNoticeContent(result,money)).toMatchObject({message:'Купил',lines:['Вода × 2','Сок × 1','Не хватило Вода × 1'],caption:'18 KRD',color:'positive',textColor:'white'})
    expect(result).toEqual(original)
  })

  it('lists all unavailable goods without inventing a purchase or payment',()=>{
    const result:VisitResult={outcome:'unavailable',amount:0,entryIds:[],items:[
      {productId:'water',name:'Вода',requested:2,sold:0,unfulfilled:2,unitPrice:5,amount:0},
      {productId:'juice',name:'Сок',requested:1,sold:0,unfulfilled:1,unitPrice:8,amount:0},
    ]}
    expect(visitNoticeContent(result,money)).toMatchObject({message:'Не хватило',lines:['Вода × 2','Сок × 1'],color:'amber-8',textColor:'white'})
    expect(visitNoticeContent(result,money).caption).toBeUndefined()
  })

  it('does not claim the no-demand visitor wanted the zero-quantity goods',()=>{
    const result:VisitResult={outcome:'no-demand',amount:0,entryIds:[],items:[{productId:'water',name:'Вода',requested:0,sold:0,unfulfilled:0,unitPrice:5,amount:0}]}
    expect(visitNoticeContent(result,money)).toMatchObject({message:'Ушёл без покупки',lines:[],compact:true})
    expect(visitNoticeContent(result,money).caption).toBeUndefined()
  })
})

describe('scene notification presentation',()=>{
  afterEach(()=>{vi.clearAllTimers();vi.useRealTimers()})
  function setup(){
    vi.useFakeTimers();vi.setSystemTime(0)
    let entries:SceneNotice[]=[]
    const queue=new SceneNoticeQueue(next=>{entries=next},()=>Date.now())
    return {queue,get entries(){return entries}}
  }

  it('keeps independent lifetimes, then fades each message out without changing its content',()=>{
    const state=setup()
    state.queue.show({message:'Покупка',caption:'5 KRD',color:'positive'})
    vi.advanceTimersByTime(1000)
    state.queue.show({message:'Не хватило',color:'amber-8',textColor:'dark'})
    expect(state.entries.map(entry=>[entry.message,entry.color,entry.textColor])).toEqual([['Покупка','positive','white'],['Не хватило','amber-8','dark']])
    vi.advanceTimersByTime(2000)
    expect(state.entries.map(entry=>entry.leaving)).toEqual([true,false])
    vi.advanceTimersByTime(450)
    expect(state.entries.map(entry=>entry.message)).toEqual(['Не хватило'])
    vi.advanceTimersByTime(1000)
    expect(state.entries).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('freezes both lifetime and outgoing animation timers during pause',()=>{
    const state=setup()
    state.queue.show({message:'Покупка'})
    vi.advanceTimersByTime(2900)
    state.queue.setPaused(true)
    vi.advanceTimersByTime(60_000)
    expect(state.entries[0]!.leaving).toBe(false)
    state.queue.setPaused(false)
    vi.advanceTimersByTime(100)
    expect(state.entries[0]!.leaving).toBe(true)
    vi.advanceTimersByTime(200)
    state.queue.setPaused(true)
    vi.advanceTimersByTime(60_000)
    expect(state.entries).toHaveLength(1)
    state.queue.setPaused(false)
    vi.advanceTimersByTime(250)
    expect(state.entries).toEqual([])
  })

  it('bounds rapid arrivals and cancels all stale work on location/reset cleanup',()=>{
    const state=setup()
    for(let i=0;i<20;i++)state.queue.show({message:`Визит ${i}`})
    expect(state.entries.filter(entry=>!entry.leaving).map(entry=>entry.message)).toEqual(['Визит 17','Визит 18','Визит 19'])
    expect(state.entries.filter(entry=>entry.leaving)).toHaveLength(1)
    expect(vi.getTimerCount()).toBe(4)
    state.queue.setPaused(true)
    state.queue.clear()
    state.queue.setPaused(false)
    vi.advanceTimersByTime(60_000)
    expect(state.entries).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
    state.queue.show({message:'Новая точка'})
    expect(state.entries.map(entry=>entry.message)).toEqual(['Новая точка'])
  })

  it('keeps the newest variable-height slot centred and the previous slots above it',()=>{
    expect(sceneNoticeOffsets([{id:1},{id:2},{id:3}],{1:90,2:50,3:70})).toEqual({1:-191,2:-93,3:-35})
    expect(sceneNoticeOffsets([{id:2},{id:3}],{2:50,3:70})).toEqual({2:-93,3:-35})
  })
})
