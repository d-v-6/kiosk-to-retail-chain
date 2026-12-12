import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GameService } from '../../src/app/game-service'
import { applyAction } from '../../src/game-core/actions'
import { type GameConfig } from '../../src/game-core/game-config'
import { contractRetailConfig as preliminaryRetailConfig } from '../fixtures/retail-contract-config'
import { newGame, normalizeGame, type GameState } from '../../src/game-core/game-state'
import type { GameRepository } from '../../src/persistence/game-repository'
import { IndexedDbRepository } from '../../src/persistence/indexed-db-repository'
import { testConfig } from '../game-core/test-config'

/** Public session API agreed with the coordinator before its implementation. */
type PauseState = 'running' | 'pausing' | 'paused' | 'resuming'
type PausableService = GameService & {
  readonly pauseState: PauseState
  pause(): Promise<void>
  resume(): Promise<void>
  reset(signal?: AbortSignal): Promise<GameState>
}
type ResetRepository = IndexedDbRepository & {
  reset(initialState: GameState, expectedRevision: number): Promise<void>
}

const config: GameConfig = {
  ...testConfig,
  retail: {
    ...structuredClone(preliminaryRetailConfig),
    time: { ...preliminaryRetailConfig.time, initialMinute: 539, dayRealSecondsPerHour: 60, nightRealSecondsPerHour: 60 },
    customersPerDay: { kiosk: 0, store: 0 },
  },
}
function initial(revision = 0): GameState {
  const state = normalizeGame(newGame(config.ownerStart, {
    initialMinute: config.retail!.time.initialMinute,
    randomSeed: config.retail!.randomSeed,
  }))
  state.revision = revision
  return state
}
function progressed(): GameState {
  let state = initial()
  state = applyAction(state, { type: 'open', name: 'До сброса' }, config)
  state = applyAction(state, { type: 'transfer', direction: 'in', amount: 300 }, config)
  state = applyAction(state, { type: 'order-products', lines: [{ productId: 'water', quantity: 2 }], arrivalDay: 1 }, config)
  state = applyAction(state, { type: 'set-markup', productId: 'water', markup: 75 }, config)
  return state
}
function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}
class MemoryRepository implements GameRepository {
  state: GameState
  writes = 0
  resets = 0
  saveGate?: { entered: ReturnType<typeof deferred>; release: ReturnType<typeof deferred> }
  resetGate?: { entered: ReturnType<typeof deferred>; release: ReturnType<typeof deferred> }
  resetError: Error | null = null
  constructor(state: GameState) { this.state = structuredClone(state) }
  async load(): Promise<GameState> { return structuredClone(this.state) }
  async save(next: GameState, expected: number | null): Promise<void> {
    this.writes++
    if (this.state.revision !== expected) throw new Error('conflict')
    if (this.saveGate) { this.saveGate.entered.resolve(); await this.saveGate.release.promise }
    this.state = structuredClone(next)
  }
  async reset(next: GameState, expected: number): Promise<void> {
    this.resets++
    if (this.resetError) throw this.resetError
    if (this.state.revision !== expected) throw new Error('conflict')
    if (this.resetGate) { this.resetGate.entered.resolve(); await this.resetGate.release.promise }
    this.state = structuredClone(next)
  }
}
const session = (repo: GameRepository) => new GameService(repo, config) as PausableService
const repository = (name: string) => new IndexedDbRepository(`pause-reset-${name}-${crypto.randomUUID()}`) as ResetRepository

afterEach(() => { vi.clearAllTimers(); vi.useRealTimers() })

describe('переиспользуемая пауза сессии', () => {
  it('повторные pause/resume безопасны, не сохраняют паузу в игре и блокируют игровые действия до продолжения', async () => {
    const repo = new MemoryRepository(progressed()), service = session(repo)
    const before = structuredClone(await service.initialize())
    expect(service.pauseState).toBe('running')
    await Promise.all([service.pause(), service.pause()])
    expect(service.pauseState).toBe('paused')
    await expect(service.dispatch({ type: 'transfer', direction: 'in', amount: 1 })).rejects.toThrow()
    expect(service.state).toEqual(before)
    expect(repo.state).toEqual(before)
    expect([repo.writes, repo.resets]).toEqual([0, 0])
    await Promise.all([service.resume(), service.resume()])
    expect(service.pauseState).toBe('running')
    const after = await service.dispatch({ type: 'transfer', direction: 'in', amount: 1 })
    expect(after.location!.cash).toBe(before.location!.cash + 1)
    expect(repo.state).toEqual(after)
    expect(Object.keys(after)).not.toContain('pauseState')
    expect(before).toEqual(progressed())
  })

  it('пауза ждёт уже начатую атомарную запись и не публикуется раньше её завершения', async () => {
    const repo = new MemoryRepository(progressed()), service = session(repo)
    const before = structuredClone(await service.initialize())
    repo.saveGate = { entered: deferred(), release: deferred() }
    const operation = service.dispatch({ type: 'transfer', direction: 'in', amount: 1 })
    await repo.saveGate.entered.promise
    try {
      let completed = false
      const pausing = service.pause().then(() => { completed = true })
      await Promise.resolve()
      expect(service.pauseState).toBe('pausing')
      expect(completed).toBe(false)
      expect(service.state).toEqual(before)
      expect(repo.state).toEqual(before)
      const blocked = expect(service.dispatch({ type: 'transfer', direction: 'in', amount: 2 })).rejects.toThrow()
      repo.saveGate.release.resolve()
      const committed = await operation
      await pausing
      await blocked
      expect(service.pauseState).toBe('paused')
      expect(service.state).toEqual(committed)
      expect(repo.state).toEqual(committed)
      expect(committed.location!.cash).toBe(before.location!.cash + 1)
      expect(repo.writes).toBe(1)
    } finally { repo.saveGate.release.resolve() }
  })

  it('часы и callbacks заморожены, а resume начинает новый отсчёт без догоняющего времени', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    const repo = new MemoryRepository(initial()), service = session(repo)
    await service.initialize()
    const updates = vi.fn(), errors = vi.fn()
    service.startClock(updates, errors)
    try {
      await vi.advanceTimersByTimeAsync(2000)
      expect(service.state!.minute).toBe(541)
      await service.pause()
      const paused = structuredClone(service.state), calls = updates.mock.calls.length, writes = repo.writes
      await vi.advanceTimersByTimeAsync(60_000)
      expect(service.state).toEqual(paused)
      expect(repo.state).toEqual(paused)
      expect(updates).toHaveBeenCalledTimes(calls)
      expect(repo.writes).toBe(writes)
      await service.resume()
      await vi.advanceTimersByTimeAsync(1000)
      expect(service.state!.minute).toBe(542)
      expect(repo.state).toEqual(service.state)
      expect(updates).toHaveBeenCalledTimes(calls + 1)
      expect(errors).not.toHaveBeenCalled()
    } finally { service.stopClock() }
  })

  it.each([500, 1500])('пауза после %i мс сохраняет долю активной минуты без начисления времени паузы', async elapsed => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    const repo = new MemoryRepository(initial()), service = session(repo)
    await service.initialize()
    const updates = vi.fn(), errors = vi.fn()
    service.startClock(updates, errors)
    try {
      await vi.advanceTimersByTimeAsync(elapsed)
      await service.pause()
      const paused = structuredClone(service.state), calls = updates.mock.calls.length, writes = repo.writes
      expect(paused!.minute).toBe(539 + Math.floor(elapsed / 1000))
      await vi.advanceTimersByTimeAsync(60_000)
      expect(service.state).toEqual(paused)
      expect(repo.state).toEqual(paused)
      expect(updates).toHaveBeenCalledTimes(calls)
      expect(repo.writes).toBe(writes)
      await service.resume()
      await vi.advanceTimersByTimeAsync(499)
      expect(service.state).toEqual(paused)
      await vi.advanceTimersByTimeAsync(1)
      expect(service.state!.minute).toBe(540 + Math.floor(elapsed / 1000))
      expect(repo.state).toEqual(service.state)
      expect(updates).toHaveBeenCalledTimes(calls + 1)
      expect(errors).not.toHaveBeenCalled()
    } finally { service.stopClock() }
  })

  it('пауза во время clock save сохраняет остаток и ждёт публикации записи', async () => {
    vi.useFakeTimers()
    const repo = new MemoryRepository(initial()), service = session(repo)
    await service.initialize()
    repo.saveGate = { entered: deferred(), release: deferred() }
    const updates = vi.fn(), errors = vi.fn()
    service.startClock(updates, errors)
    try {
      await vi.advanceTimersByTimeAsync(1500)
      await repo.saveGate.entered.promise
      const pausing = service.pause()
      expect(service.pauseState).toBe('pausing')
      expect(service.state!.minute).toBe(539)
      await vi.advanceTimersByTimeAsync(60_000)
      repo.saveGate.release.resolve()
      await pausing
      expect(service.state!.minute).toBe(540)
      expect(repo.state).toEqual(service.state)
      expect(updates).toHaveBeenCalledTimes(1)
      await service.resume()
      await vi.advanceTimersByTimeAsync(499)
      expect(service.state!.minute).toBe(540)
      await vi.advanceTimersByTimeAsync(1)
      expect(service.state!.minute).toBe(541)
      expect(repo.state).toEqual(service.state)
      expect(updates).toHaveBeenCalledTimes(2)
      expect(errors).not.toHaveBeenCalled()
    } finally { repo.saveGate.release.resolve(); service.stopClock() }
  })

  it('отменённый до записи clock tick учитывает активное время после resume ровно один раз', async () => {
    vi.useFakeTimers()
    const repo = new MemoryRepository(initial()), service = session(repo)
    await service.initialize()
    const updates = vi.fn(), errors = vi.fn()
    service.startClock(updates, errors)
    try {
      vi.advanceTimersByTime(1000)
      await Promise.resolve()
      await service.pause()
      expect(repo.writes).toBe(0)
      expect(service.state!.minute).toBe(539)
      expect(updates).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(60_000)
      await service.resume()
      await vi.advanceTimersByTimeAsync(100)
      expect(service.state!.minute).toBe(540)
      expect(updates).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(899)
      expect(service.state!.minute).toBe(540)
      await vi.advanceTimersByTimeAsync(1)
      expect(service.state!.minute).toBe(541)
      expect(updates).toHaveBeenCalledTimes(2)
      expect(repo.writes).toBe(2)
      expect(repo.state).toEqual(service.state)
      expect(errors).not.toHaveBeenCalled()
    } finally { service.stopClock() }
  })

  it.each([false, true])('reset с ошибкой=%s сохраняет остаток только при отказе записи', async fails => {
    vi.useFakeTimers()
    const repo = new MemoryRepository(initial()), service = session(repo)
    await service.initialize()
    const errors = vi.fn()
    service.startClock(vi.fn(), errors)
    try {
      await vi.advanceTimersByTimeAsync(500)
      await service.pause()
      if (fails) {
        repo.resetError = new Error('forced reset write error')
        await expect(service.reset()).rejects.toThrow('forced reset write error')
      } else await service.reset()
      await service.resume()
      const remaining = fails ? 500 : 1000
      await vi.advanceTimersByTimeAsync(remaining - 1)
      expect(service.state!.minute).toBe(539)
      await vi.advanceTimersByTimeAsync(1)
      expect(service.state!.minute).toBe(540)
      expect(repo.state).toEqual(service.state)
      expect(errors).not.toHaveBeenCalled()
    } finally { service.stopClock() }
  })

  it('stop/start начинает новую сессию без остатка предыдущих часов', async () => {
    vi.useFakeTimers()
    const repo = new MemoryRepository(initial()), service = session(repo)
    await service.initialize()
    const updates = vi.fn(), errors = vi.fn()
    service.startClock(updates, errors)
    try {
      await vi.advanceTimersByTimeAsync(500)
      service.stopClock()
      await vi.advanceTimersByTimeAsync(60_000)
      service.startClock(updates, errors)
      await vi.advanceTimersByTimeAsync(999)
      expect(service.state!.minute).toBe(539)
      expect(repo.writes).toBe(0)
      await vi.advanceTimersByTimeAsync(1)
      expect(service.state!.minute).toBe(540)
      expect(repo.state).toEqual(service.state)
      expect(updates).toHaveBeenCalledTimes(1)
      expect(errors).not.toHaveBeenCalled()
    } finally { service.stopClock() }
  })

  it('stop/start не возвращает отменённое время незавершённого clock tick', async () => {
    vi.useFakeTimers()
    const repo = new MemoryRepository(initial()), service = session(repo)
    await service.initialize()
    const updates = vi.fn(), errors = vi.fn()
    service.startClock(updates, errors)
    try {
      vi.advanceTimersByTime(1000)
      await Promise.resolve()
      service.stopClock()
      service.startClock(updates, errors)
      await vi.advanceTimersByTimeAsync(999)
      expect(service.state!.minute).toBe(539)
      expect(repo.writes).toBe(0)
      expect(updates).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(service.state!.minute).toBe(540)
      expect(repo.writes).toBe(1)
      expect(repo.state).toEqual(service.state)
      expect(updates).toHaveBeenCalledTimes(1)
      expect(errors).not.toHaveBeenCalled()
    } finally { service.stopClock() }
  })
})

describe('полный сброс через сервис', () => {
  it('заменяет весь прогресс начальным снимком, очищает журнал и остаётся на паузе после reload', async () => {
    const repo = repository('service-success'), source = progressed()
    await repo.save(source, null)
    const service = session(repo), before = structuredClone(await service.initialize())
    await service.pause()
    const result = await service.reset()
    expect(result).toEqual(initial(before.revision + 1))
    expect(service.state).toEqual(result)
    expect(service.pauseState).toBe('paused')
    expect(await repo.load()).toEqual(result)
    const reloaded = session(repo)
    expect(await reloaded.initialize()).toEqual(result)
    expect(reloaded.pauseState).toBe('running')
    expect(source).toEqual(progressed())
    expect(before.entries.length).toBeGreaterThan(0)
    expect(result.entries).toEqual([])
    expect(result.locations).toEqual([])
    expect(result.visitors).toEqual([])
  })

  it('ошибка reset сохраняет опубликованную игру и журнал, допускает повтор без снятия паузы', async () => {
    const repo = new MemoryRepository(progressed()), service = session(repo)
    const before = structuredClone(await service.initialize())
    await service.pause()
    repo.resetError = new Error('forced reset write error')
    await expect(service.reset()).rejects.toThrow('forced reset write error')
    expect(service.state).toEqual(before)
    expect(repo.state).toEqual(before)
    expect(service.pauseState).toBe('paused')
    repo.resetError = null
    expect(await service.reset()).toEqual(initial(before.revision + 1))
    expect(service.pauseState).toBe('paused')
    expect(repo.resets).toBe(2)
  })

  it('отмена до начала reset не вызывает запись и оставляет прежний прогресс', async () => {
    const repo = new MemoryRepository(progressed()), service = session(repo)
    const before = structuredClone(await service.initialize()), controller = new AbortController()
    await service.pause()
    controller.abort()
    await expect(service.reset(controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect([repo.writes, repo.resets]).toEqual([0, 0])
    expect(service.state).toEqual(before)
    expect(repo.state).toEqual(before)
    expect(service.pauseState).toBe('paused')
  })

  it('начатый reset публикуется только после записи и завершается атомарно даже при поздней отмене', async () => {
    const repo = new MemoryRepository(progressed()), service = session(repo)
    const before = structuredClone(await service.initialize()), controller = new AbortController()
    await service.pause()
    repo.resetGate = { entered: deferred(), release: deferred() }
    const operation = service.reset(controller.signal)
    await repo.resetGate.entered.promise
    try {
      expect(service.state).toEqual(before)
      expect(repo.state).toEqual(before)
      controller.abort()
      repo.resetGate.release.resolve()
      const result = await operation
      expect(result).toEqual(initial(before.revision + 1))
      expect(repo.state).toEqual(result)
      expect(service.state).toEqual(result)
      expect(service.pauseState).toBe('paused')
      expect(repo.resets).toBe(1)
    } finally { repo.resetGate.release.resolve() }
  })

  it('переполнение ревизии отклоняется до вызова repository и не уничтожает историю', async () => {
    const source = progressed()
    source.revision = Number.MAX_SAFE_INTEGER
    const repo = new MemoryRepository(source), service = session(repo)
    const before = structuredClone(await service.initialize())
    await service.pause()
    await expect(service.reset()).rejects.toThrow()
    expect([repo.writes, repo.resets]).toEqual([0, 0])
    expect(service.state).toEqual(before)
    expect(repo.state).toEqual(before)
    expect(service.pauseState).toBe('paused')
  })

  it('устаревший сервис не сбрасывает победивший прогресс и сохраняет свой опубликованный снимок', async () => {
    const repo = repository('service-conflict'), source = progressed()
    await repo.save(source, null)
    const stale = session(repo), before = structuredClone(await stale.initialize())
    await stale.pause()
    const winner = session(repo)
    await winner.initialize()
    const changed = await winner.dispatch({ type: 'transfer', direction: 'in', amount: 1 })
    await expect(stale.reset()).rejects.toThrow('другой вкладке')
    expect(stale.state).toEqual(before)
    expect(stale.pauseState).toBe('paused')
    expect(await repo.load()).toEqual(changed)
  })
})

describe('атомарный reset IndexedDB', () => {
  it('очищает отдельное хранилище entries вместе со снимком и не мутирует аргументы', async () => {
    const repo = repository('atomic-success'), source = progressed(), before = structuredClone(source)
    await repo.save(source, null)
    const fresh = initial(source.revision + 1), freshBefore = structuredClone(fresh)
    await repo.reset(fresh, source.revision)
    expect(await repo.load()).toEqual(fresh)
    expect(source).toEqual(before)
    expect(fresh).toEqual(freshBefore)
  })

  it('неклонируемый начальный снимок отклоняется до замены и сохраняет старую базу', async () => {
    const repo = repository('transaction-abort'), source = progressed()
    await repo.save(source, null)
    const fresh = initial(source.revision + 1)
    Object.assign(fresh, { uncloneable: () => 1 })
    await expect(repo.reset(fresh, source.revision)).rejects.toThrow()
    expect(await repo.load()).toEqual(source)
    expect((await repo.load())!.entries).toEqual(source.entries)
  })

  it('abort после выполненных clear и put откатывает обе object stores, а повтор reset успешно очищает историю', async () => {
    const repo = repository('abort-after-clear'), source = progressed(), before = structuredClone(source)
    await repo.save(source, null)
    const fresh = initial(source.revision + 1), freshBefore = structuredClone(fresh)
    const clear = IDBObjectStore.prototype.clear
    let injected = false, journalInsideTransaction: unknown, revisionInsideTransaction: unknown
    const fault = vi.spyOn(IDBObjectStore.prototype, 'clear').mockImplementation(function (this: IDBObjectStore) {
      const request = clear.call(this)
      if (this.name === 'entries' && this.transaction.mode === 'readwrite') {
        const transaction = this.transaction
        request.addEventListener('success', () => {
          // Read within the still-active transaction only after clear has succeeded.
          // The queued state put also completes before these reads, so the abort
          // must roll back real mutations rather than a preflight failure.
          const journal = transaction.objectStore('entries').getAll()
          journal.addEventListener('success', () => { journalInsideTransaction = journal.result })
          const snapshot = transaction.objectStore('state').get('current')
          snapshot.addEventListener('success', () => {
            revisionInsideTransaction = snapshot.result?.revision
            injected = true
            transaction.abort()
          })
        })
      }
      return request
    })
    try {
      await expect(repo.reset(fresh, source.revision)).rejects.toThrow('Не удалось сбросить игру')
      expect(injected).toBe(true)
      expect(journalInsideTransaction).toEqual([])
      expect(revisionInsideTransaction).toBe(fresh.revision)
    } finally { fault.mockRestore() }
    expect(await repo.load()).toEqual(before)
    expect((await repo.load())!.entries).toEqual(before.entries)
    expect(source).toEqual(before)
    expect(fresh).toEqual(freshBefore)

    await repo.reset(fresh, source.revision)
    expect(await repo.load()).toEqual(fresh)
  })

  it('две конкурентные замены с одной expectedRevision коммитят только одного победителя', async () => {
    const name = `pause-reset-race-${crypto.randomUUID()}`
    const first = new IndexedDbRepository(name) as ResetRepository, second = new IndexedDbRepository(name) as ResetRepository
    const source = progressed()
    await first.save(source, null)
    const a = initial(source.revision + 1), b = initial(source.revision + 1)
    b.owner = 123
    const results = await Promise.allSettled([first.reset(a, source.revision), second.reset(b, source.revision)])
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter(result => result.status === 'rejected')).toHaveLength(1)
    const saved = await first.load()
    expect([a, b]).toContainEqual(saved)
    expect(saved!.entries).toEqual([])
    expect(saved!.revision).toBe(source.revision + 1)
  })

  it('монотонная ревизия не позволяет старой вкладке вернуть прогресс после сброса', async () => {
    const repo = repository('stale-save'), source = progressed()
    await repo.save(source, null)
    const stale = session(repo)
    const old = structuredClone(await stale.initialize())
    const fresh = initial(old.revision + 1)
    await repo.reset(fresh, old.revision)
    await expect(stale.dispatch({ type: 'transfer', direction: 'in', amount: 1 })).rejects.toThrow('другой вкладке')
    expect(stale.state).toEqual(old)
    expect(await repo.load()).toEqual(fresh)
  })

  it.each([0, 4, 6, 5.5, NaN, Infinity])('отклоняет nextRevision=%s вместо expectedRevision+1 до очистки', async revision => {
    const repo = repository('invalid-next-revision'), source = progressed()
    expect(source.revision).toBe(4)
    await repo.save(source, null)
    const fresh = initial(revision)
    await expect(repo.reset(fresh, source.revision)).rejects.toThrow()
    expect(await repo.load()).toEqual(source)
  })

  it('отклоняет переполнение nextRevision и непустую историю вместо начального снимка', async () => {
    const repo = repository('invalid-initial'), source = progressed()
    source.revision = Number.MAX_SAFE_INTEGER
    await repo.save(source, null)
    await expect(repo.reset(initial(Number.MAX_SAFE_INTEGER + 1), source.revision)).rejects.toThrow()
    expect(await repo.load()).toEqual(source)

    const historyRepo = repository('nonempty-initial'), history = progressed()
    await historyRepo.save(history, null)
    const fresh = initial(history.revision + 1)
    fresh.entries = structuredClone(history.entries)
    await expect(historyRepo.reset(fresh, history.revision)).rejects.toThrow()
    expect(await historyRepo.load()).toEqual(history)
  })
})
