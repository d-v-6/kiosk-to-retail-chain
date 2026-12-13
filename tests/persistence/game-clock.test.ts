import { afterEach, describe, expect, it, vi } from 'vitest'
import { GameService } from '../../src/app/game-service'
import { type GameConfig } from '../../src/game-core/game-config'
import { contractDemoConfig as demoConfig } from '../fixtures/retail-contract-config'
import type { GameState } from '../../src/game-core/game-state'
import type { GameRepository } from '../../src/persistence/game-repository'

const config: GameConfig = {
  ...demoConfig,
  retail: {
    ...demoConfig.retail!,
    time: { ...demoConfig.retail!.time, initialMinute: 539, nightRealSecondsPerHour: 60, dayRealSecondsPerHour: 240 },
    customersPerDay: { kiosk: 0, store: 0 },
  },
}

class MemoryRepository implements GameRepository {
  state: GameState | null = null
  fail = false
  async load(): Promise<GameState | null> { return structuredClone(this.state) }
  async save(state:GameState, expectedRevision:number | null): Promise<void> {
    if (this.fail) throw new Error('forced clock failure')
    if ((this.state?.revision ?? null) !== expectedRevision) throw new Error('conflict')
    this.state = structuredClone(state)
  }
}

afterEach(() => { vi.useRealTimers() })

describe('живые часы игры', () => {
  it('публикует минуту в её субсекундный срок, не ожидая секундного тика',async()=>{
    vi.useFakeTimers()
    const active:GameConfig={...config,retail:{...config.retail!,time:{...config.retail!.time,initialMinute:600}}}
    const repo=new MemoryRepository(),service=new GameService(repo,active),updates=vi.fn(),errors=vi.fn()
    await service.initialize()
    service.setTimeScale(120)
    service.startClock(updates,errors)
    try{
      await vi.advanceTimersByTimeAsync(499)
      expect(service.state!.hour).toBe(10)
      expect(updates).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(service.state!.hour).toBe(10+1/60)
      expect(updates).toHaveBeenCalledOnce()
      expect(repo.state).toEqual(service.state)
      await vi.advanceTimersByTimeAsync(500)
      expect(service.state!.hour).toBe(10+2/60)
      expect(updates).toHaveBeenCalledTimes(2)
      expect(errors).not.toHaveBeenCalled()
    }finally{service.stopClock()}
  })

  it('перепланирует срок при смене скорости, сохраняя уже прошедшую долю минуты',async()=>{
    vi.useFakeTimers()
    const active:GameConfig={...config,retail:{...config.retail!,time:{...config.retail!.time,initialMinute:600}}}
    const repo=new MemoryRepository(),service=new GameService(repo,active),updates=vi.fn(),errors=vi.fn()
    await service.initialize()
    service.setTimeScale(1)
    service.startClock(updates,errors)
    try{
      await vi.advanceTimersByTimeAsync(30_000)
      service.setTimeScale(2)
      await vi.advanceTimersByTimeAsync(14_999)
      expect(updates).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(service.state!.hour).toBe(10+1/60)
      expect(updates).toHaveBeenCalledOnce()
      expect(errors).not.toHaveBeenCalled()
    }finally{service.stopClock()}
  })

  it('ограничивает частоту очень быстрой модели, объединяя все наступившие минуты',async()=>{
    vi.useFakeTimers()
    const active:GameConfig={...config,retail:{...config.retail!,time:{...config.retail!.time,initialMinute:600}}}
    const repo=new MemoryRepository(),service=new GameService(repo,active),updates=vi.fn(),errors=vi.fn()
    await service.initialize()
    service.setTimeScale(6000)
    service.startClock(updates,errors)
    try{
      await vi.advanceTimersByTimeAsync(99)
      expect(updates).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(901)
      expect(updates).toHaveBeenCalledTimes(10)
      expect(service.state!.hour).toBe(11+40/60)
      expect(repo.state).toEqual(service.state)
      expect(errors).not.toHaveBeenCalled()
    }finally{service.stopClock()}
  })

  it('при медленном сохранении держит одну запись и затем объединяет накопившиеся минуты',async()=>{
    vi.useFakeTimers()
    const active:GameConfig={...config,retail:{...config.retail!,time:{...config.retail!.time,initialMinute:600}}}
    const repo=new MemoryRepository(),service=new GameService(repo,active),updates=vi.fn(),errors=vi.fn()
    await service.initialize()
    const save=repo.save.bind(repo)
    let release!:()=>void,blocked=true
    const gate=new Promise<void>(resolve=>{release=resolve})
    const saves=vi.fn(async(next:GameState,revision:number|null)=>{
      if(blocked){blocked=false;await gate}
      await save(next,revision)
    })
    repo.save=saves
    service.setTimeScale(6000)
    service.startClock(updates,errors)
    try{
      await vi.advanceTimersByTimeAsync(600)
      expect(saves).toHaveBeenCalledOnce()
      expect(updates).not.toHaveBeenCalled()
      expect(service.state!.hour).toBe(10)
      release()
      await vi.advanceTimersByTimeAsync(0)
      expect(updates).toHaveBeenCalledOnce()
      expect(service.state!.hour).toBe(10+10/60)
      await vi.advanceTimersByTimeAsync(100)
      expect(saves).toHaveBeenCalledTimes(2)
      expect(updates).toHaveBeenCalledTimes(2)
      expect(service.state!.hour).toBe(11+10/60)
      expect(repo.state).toEqual(service.state)
      expect(errors).not.toHaveBeenCalled()
    }finally{release();service.stopClock()}
  })

  it('частые команды и установки скорости не отодвигают уже назначенную минуту',async()=>{
    vi.useFakeTimers()
    const active:GameConfig={...config,retail:{...config.retail!,time:{...config.retail!.time,initialMinute:600}}}
    const repo=new MemoryRepository(),service=new GameService(repo,active),updates=vi.fn(),errors=vi.fn()
    await service.initialize()
    service.setTimeScale(6000)
    service.startClock(updates,errors)
    try{
      await vi.advanceTimersByTimeAsync(50)
      await service.dispatch({type:'open'})
      service.setTimeScale(6000)
      await vi.advanceTimersByTimeAsync(49)
      expect(updates).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(updates).toHaveBeenCalledOnce()
      expect(service.state!.hour).toBe(10+10/60)
      expect(repo.state).toEqual(service.state)
      expect(errors).not.toHaveBeenCalled()
    }finally{service.stopClock()}
  })

  it('после ручной перемотки перепланирует следующую минуту по скорости нового периода',async()=>{
    vi.useFakeTimers()
    const active:GameConfig={...config,retail:{...config.retail!,time:{...config.retail!.time,initialMinute:1079}}}
    const repo=new MemoryRepository(),service=new GameService(repo,active),updates=vi.fn(),errors=vi.fn()
    await service.initialize()
    service.startClock(updates,errors)
    try{
      const advancing=service.dispatch({type:'advance-to',day:0,minute:1080})
      await vi.advanceTimersByTimeAsync(0)
      await advancing
      await vi.advanceTimersByTimeAsync(999)
      expect(service.state!.hour).toBe(18)
      expect(updates).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(service.state!.hour).toBe(18+1/60)
      expect(updates).toHaveBeenCalledOnce()
      expect(repo.state).toEqual(service.state)
      expect(errors).not.toHaveBeenCalled()
    }finally{service.stopClock()}
  })

  it('учитывает смену ночной скорости на дневную и публикует только сохранённый снимок', async () => {
    vi.useFakeTimers()
    const repo = new MemoryRepository(), service = new GameService(repo, config)
    await service.initialize()
    const updates: Array<[GameState,GameState]> = []
    const errors = vi.fn()
    service.startClock((next, previous) => updates.push([structuredClone(next), structuredClone(previous)]), errors)
    await vi.advanceTimersByTimeAsync(5000)
    expect(service.state!.hour).toBe(9 + 1 / 60)
    expect(repo.state).toEqual(service.state)
    expect(updates[0]![1].hour).toBe(8 + 59 / 60)
    expect(updates.at(-1)![0]).toEqual(repo.state)
    expect(errors).not.toHaveBeenCalled()
    service.stopClock()
  })

  it('догоняет прошедшее время при задержке таймера в открытой вкладке', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    const repo = new MemoryRepository(), service = new GameService(repo, config)
    await service.initialize()
    const errors = vi.fn()
    service.startClock(() => {}, errors)
    // A throttled tab receives its next timer callback after the system clock has advanced.
    vi.setSystemTime(new Date('2026-01-01T00:01:00Z'))
    await vi.advanceTimersByTimeAsync(1000)
    expect(service.state!.hour).toBe(9 + 15 / 60)
    expect(repo.state).toEqual(service.state)
    expect(errors).not.toHaveBeenCalled()
    service.stopClock()
  })

  it('остановка и перезапуск не пересчитывают время закрытой игры', async () => {
    vi.useFakeTimers()
    const repo = new MemoryRepository(), service = new GameService(repo, config)
    await service.initialize()
    service.startClock(() => {}, () => {})
    await vi.advanceTimersByTimeAsync(1000)
    service.stopClock()
    const saved = structuredClone(repo.state)
    await vi.advanceTimersByTimeAsync(60000)
    expect(repo.state).toEqual(saved)
    const restored = new GameService(repo, config)
    expect(await restored.initialize()).toEqual(saved)
    restored.startClock(() => {}, () => {})
    await vi.advanceTimersByTimeAsync(4000)
    expect(restored.state!.hour).toBe(9 + 1 / 60)
    restored.stopClock()
  })

  it('при ошибке сохранения сообщает её, не публикует результат и останавливает часы', async () => {
    vi.useFakeTimers()
    const repo = new MemoryRepository(), service = new GameService(repo, config)
    await service.initialize()
    const before = structuredClone(service.state), stored = structuredClone(repo.state), updates = vi.fn(), errors = vi.fn()
    repo.fail = true
    service.startClock(updates, errors)
    await vi.advanceTimersByTimeAsync(1000)
    expect(errors).toHaveBeenCalledOnce()
    expect(errors.mock.calls[0]![0]).toMatchObject({ message:'forced clock failure' })
    expect(updates).not.toHaveBeenCalled()
    expect(service.state).toEqual(before)
    expect(repo.state).toEqual(stored)
    repo.fail = false
    await vi.advanceTimersByTimeAsync(10000)
    expect(service.state).toEqual(before)
  })

  it('тик и пользовательская команда сериализуются с сохранением обоих результатов', async () => {
    vi.useFakeTimers()
    const repo = new MemoryRepository(), service = new GameService(repo, config)
    await service.initialize()
    await service.dispatch({type:'open'})
    const errors = vi.fn()
    service.startClock(() => {}, errors)
    const tick = vi.advanceTimersByTimeAsync(1000)
    const command = service.dispatch({type:'transfer',direction:'in',amount:10})
    await Promise.all([tick, command])
    expect(service.state!.hour).toBe(9)
    expect(service.state!.location!.cash).toBe(10)
    expect(repo.state).toEqual(service.state)
    expect(errors).not.toHaveBeenCalled()
    service.stopClock()
  })
})
