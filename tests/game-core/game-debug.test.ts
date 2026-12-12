import { ModuleKind, ScriptTarget, transpileModule } from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import source from '../../src/app/game-debug.ts?raw'
import type { GameDebug } from '../../src/app/game-debug'
import { newGame, type GameState } from '../../src/game-core/game-state'

type Installer = typeof import('../../src/app/game-debug').installGameDebug

/** Quasar replaces this flag with a boolean at build time. Vitest's environment
 * proxy stringifies custom env values, so compile the actual source with only
 * that constant substituted. No installer logic is reproduced here. Production
 * bundle gating is additionally checked by the feature's build/browser tests. */
function installer(debug:boolean):Installer {
  if (!source.includes('import.meta.env.QUASAR_DEBUG')) throw new Error('Debug compile gate is missing from source')
  const compiled = transpileModule(source.replaceAll('import.meta.env.QUASAR_DEBUG', String(debug)), {
    compilerOptions:{ target:ScriptTarget.ES2022, module:ModuleKind.CommonJS },
  })
  const exports = {} as { installGameDebug:Installer }
  new Function('exports', compiled.outputText)(exports)
  return exports.installGameDebug
}
const host = () => ({}) as Window
function service() {
  const next = newGame(1000)
  return {
    next,
    setTimeScale:vi.fn((_value?:unknown, _period?:'day'|'night') => undefined),
    addCustomer:vi.fn(async () => next),
  }
}
function deferred<T>() {
  let resolve!:(value:T)=>void, reject!:(reason:unknown)=>void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('debug installer — compile gate и делегирование', () => {
  it('production не читает и не меняет ни target, ни глобальный window, ни service', () => {
    const install = installer(false), accesses = vi.fn(() => { throw new Error('Production touched debug host') })
    const target = new Proxy({} as Window, {
      get:accesses, getOwnPropertyDescriptor:accesses, defineProperty:accesses, deleteProperty:accesses,
    })
    const apiService = new Proxy(service(), { get:accesses })
    const onCommit = vi.fn()
    vi.stubGlobal('window', target)
    const explicit = install(apiService, onCommit, target)
    const implicit = install(apiService, onCommit)
    explicit(); explicit(); implicit(); implicit()
    expect(accesses).not.toHaveBeenCalled()
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('debug без window безопасно возвращает noop и не вызывает service', () => {
    vi.stubGlobal('window', undefined)
    const apiService = service(), onCommit = vi.fn(), cleanup = installer(true)(apiService, onCommit)
    cleanup(); cleanup()
    expect(apiService.setTimeScale).not.toHaveBeenCalled()
    expect(apiService.addCustomer).not.toHaveBeenCalled()
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('по умолчанию устанавливает API на window и передаёт точные аргументы/результат', async () => {
    const target = host(), apiService = service(), onCommit = vi.fn()
    vi.stubGlobal('window', target)
    const cleanup = installer(true)(apiService, onCommit), api = target.gameDebug!
    expect(Object.isFrozen(api)).toBe(true)
    api.setTimeScale(1.5, 'night')
    api.setTimeScale(null, 'day')
    api.setTimeScale()
    expect(apiService.setTimeScale.mock.calls).toEqual([[1.5, 'night'], [null, 'day'], [undefined, undefined]])
    expect(onCommit).not.toHaveBeenCalled()
    const result = await api.addCustomer()
    expect(result).toBe(apiService.next)
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(apiService.next)
    cleanup()
    expect(Object.hasOwn(target, 'gameDebug')).toBe(false)
  })

  it('ошибки service передаются вызывающему, rejected-визит не вызывает callback', async () => {
    const target = host(), apiService = service(), onCommit = vi.fn(), error = new Error('Магазин закрыт')
    apiService.setTimeScale.mockImplementation(() => { throw error })
    apiService.addCustomer.mockRejectedValueOnce(error)
    const cleanup = installer(true)(apiService, onCommit, target), api = target.gameDebug!
    expect(() => api.setTimeScale(-1)).toThrow(error)
    await expect(api.addCustomer()).rejects.toBe(error)
    expect(onCommit).not.toHaveBeenCalled()
    await expect(api.addCustomer()).resolves.toBe(apiService.next)
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(apiService.next)
    cleanup()
  })

  it('добавляет заданное количество покупателей последовательно и публикует каждый результат', async () => {
    const target = host(), apiService = service(), onCommit = vi.fn()
    const first = newGame(100), second = newGame(200), third = newGame(300)
    apiService.addCustomer.mockResolvedValueOnce(first).mockResolvedValueOnce(second).mockResolvedValueOnce(third)
    const cleanup = installer(true)(apiService, onCommit, target)
    await expect(target.gameDebug!.addCustomer(3)).resolves.toBe(third)
    expect(apiService.addCustomer).toHaveBeenCalledTimes(3)
    expect(onCommit.mock.calls).toEqual([[first], [second], [third]])
    cleanup()
  })

  it.each([0, -1, 1.5, NaN, Infinity])('отклоняет недопустимое количество %s до вызова service', async count => {
    const target = host(), apiService = service(), onCommit = vi.fn()
    const cleanup = installer(true)(apiService, onCommit, target)
    await expect(target.gameDebug!.addCustomer(count)).rejects.toThrow(RangeError)
    expect(apiService.addCustomer).not.toHaveBeenCalled()
    expect(onCommit).not.toHaveBeenCalled()
    cleanup()
  })

  it('прерывает добавление после ошибки, публикуя уже сохранённые результаты', async () => {
    const target = host(), apiService = service(), onCommit = vi.fn(), error = new Error('Магазин закрыт')
    apiService.addCustomer.mockResolvedValueOnce(apiService.next).mockRejectedValueOnce(error)
    const cleanup = installer(true)(apiService, onCommit, target)
    await expect(target.gameDebug!.addCustomer(3)).rejects.toBe(error)
    expect(apiService.addCustomer).toHaveBeenCalledTimes(2)
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(apiService.next)
    cleanup()
  })

  it('после очистки не начинает оставшиеся визиты и не публикует завершившийся', async () => {
    const target = host(), apiService = service(), onCommit = vi.fn(), pending = deferred<GameState>()
    apiService.addCustomer.mockReturnValueOnce(pending.promise)
    const cleanup = installer(true)(apiService, onCommit, target)
    const operation = target.gameDebug!.addCustomer(3)
    cleanup()
    pending.resolve(apiService.next)
    await expect(operation).rejects.toThrow('Отладочный интерфейс больше не активен')
    expect(apiService.addCustomer).toHaveBeenCalledTimes(1)
    expect(onCommit).not.toHaveBeenCalled()
  })
})

describe('debug installer — cleanup и несколько владельцев', () => {
  it('cleanup идемпотентен, удаляет только свой API и деактивирует сохранённую ссылку', async () => {
    const target = host(), apiService = service(), onCommit = vi.fn()
    const cleanup = installer(true)(apiService, onCommit, target), api = target.gameDebug!
    cleanup(); cleanup()
    expect(Object.hasOwn(target, 'gameDebug')).toBe(false)
    expect(() => api.setTimeScale(2)).toThrow()
    await expect(api.addCustomer()).rejects.toThrow()
    expect(apiService.setTimeScale).not.toHaveBeenCalled()
    expect(apiService.addCustomer).not.toHaveBeenCalled()
    expect(onCommit).not.toHaveBeenCalled()
  })

  it.each([[0, 1], [1, 0]])('перекрывающиеся mounts очищаются в порядке %j без потери активного владельца', async (first, second) => {
    const target = host(), install = installer(true), services = [service(), service()]
    const callbacks = [vi.fn(), vi.fn()]
    const cleanup = [install(services[0]!, callbacks[0]!, target)]
    const firstApi = target.gameDebug!
    cleanup.push(install(services[1]!, callbacks[1]!, target))
    const secondApi = target.gameDebug!, apis = [firstApi, secondApi]
    expect(secondApi).not.toBe(firstApi)
    cleanup[first]!()
    const surviving = first === 0 ? 1 : 0
    expect(target.gameDebug).toBe(apis[surviving])
    await target.gameDebug!.addCustomer()
    expect(callbacks[surviving]).toHaveBeenCalledExactlyOnceWith(services[surviving]!.next)
    expect(callbacks[first]).not.toHaveBeenCalled()
    expect(() => apis[first]!.setTimeScale(2)).toThrow()
    cleanup[second]!()
    expect(Object.hasOwn(target, 'gameDebug')).toBe(false)
  })

  it('последовательные mount/unmount после cleanup создают работающий новый интерфейс', async () => {
    const target = host(), install = installer(true), firstService = service(), nextService = service()
    const cleanupFirst = install(firstService, vi.fn(), target), oldApi = target.gameDebug!
    cleanupFirst()
    const onCommit = vi.fn(), cleanupNext = install(nextService, onCommit, target)
    cleanupFirst()
    expect(target.gameDebug).not.toBe(oldApi)
    await target.gameDebug!.addCustomer()
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(nextService.next)
    expect(firstService.addCustomer).not.toHaveBeenCalled()
    cleanupNext()
    expect(Object.hasOwn(target, 'gameDebug')).toBe(false)
  })

  it('восстанавливает исходный foreign accessor descriptor со всеми атрибутами', () => {
    const target = host(), foreign = {} as GameDebug, get = vi.fn(() => foreign), set = vi.fn()
    const descriptor:PropertyDescriptor = { get, set, enumerable:true, configurable:true }
    Object.defineProperty(target, 'gameDebug', descriptor)
    const cleanup = installer(true)(service(), vi.fn(), target)
    expect(target.gameDebug).not.toBe(foreign)
    cleanup()
    expect(Object.getOwnPropertyDescriptor(target, 'gameDebug')).toEqual(descriptor)
    expect(target.gameDebug).toBe(foreign)
    expect(set).not.toHaveBeenCalled()
  })

  it('не заменяет non-configurable foreign property', () => {
    const target = host(), foreign = {} as GameDebug, descriptor = { value:foreign, writable:false, configurable:false, enumerable:true }
    Object.defineProperty(target, 'gameDebug', descriptor)
    const apiService = service(), onCommit = vi.fn()
    expect(() => installer(true)(apiService, onCommit, target)).toThrow()
    expect(Object.getOwnPropertyDescriptor(target, 'gameDebug')).toEqual(descriptor)
    expect(apiService.setTimeScale).not.toHaveBeenCalled()
    expect(apiService.addCustomer).not.toHaveBeenCalled()
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('cleanup оставляет внешнюю замену свойства после установки нетронутой', () => {
    const target = host(), cleanup = installer(true)(service(), vi.fn(), target)
    const replacement:PropertyDescriptor = { value:{ owner:'foreign' }, writable:false, enumerable:true, configurable:true }
    Object.defineProperty(target, 'gameDebug', replacement)
    cleanup(); cleanup()
    expect(Object.getOwnPropertyDescriptor(target, 'gameDebug')).toEqual(replacement)
  })

  it.each([[0, 1], [1, 0]])('новый mount после внешней замены сохраняет нового foreign владельца при cleanup %j', (first, second) => {
    const target = host(), install = installer(true)
    const cleanupFirst = install(service(), vi.fn(), target), firstApi = target.gameDebug!
    const replacement:PropertyDescriptor = { value:{ owner:'replacement' }, writable:false, enumerable:true, configurable:true }
    Object.defineProperty(target, 'gameDebug', replacement)
    const cleanupSecond = install(service(), vi.fn(), target), secondApi = target.gameDebug!
    const cleanups = [cleanupFirst, cleanupSecond]
    cleanups[first]!()
    if (first === 0) expect(target.gameDebug).toBe(secondApi)
    else expect(Object.getOwnPropertyDescriptor(target, 'gameDebug')).toEqual(replacement)
    cleanups[second]!()
    expect(Object.getOwnPropertyDescriptor(target, 'gameDebug')).toEqual(replacement)
    expect(() => firstApi.setTimeScale(1)).toThrow()
  })
})

describe('debug installer — граница асинхронного commit', () => {
  it('публикует только resolved результат сервиса, после его завершения', async () => {
    const target = host(), apiService = service(), onCommit = vi.fn(), commit = deferred<GameState>()
    apiService.addCustomer.mockReturnValueOnce(commit.promise)
    const cleanup = installer(true)(apiService, onCommit, target)
    const operation = target.gameDebug!.addCustomer()
    expect(apiService.addCustomer).toHaveBeenCalledTimes(1)
    expect(onCommit).not.toHaveBeenCalled()
    commit.resolve(apiService.next)
    await expect(operation).resolves.toBe(apiService.next)
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(apiService.next)
    cleanup()
  })

  it('late success после cleanup возвращает результат вызывающему без callback старой поверхности', async () => {
    const target = host(), apiService = service(), onCommit = vi.fn(), commit = deferred<GameState>()
    apiService.addCustomer.mockReturnValueOnce(commit.promise)
    const cleanup = installer(true)(apiService, onCommit, target), api = target.gameDebug!
    const operation = api.addCustomer()
    cleanup()
    commit.resolve(apiService.next)
    await expect(operation).resolves.toBe(apiService.next)
    expect(onCommit).not.toHaveBeenCalled()
    expect(Object.hasOwn(target, 'gameDebug')).toBe(false)
  })

  it('late failure после cleanup не вызывает callback и не повреждает новый mount', async () => {
    const target = host(), install = installer(true), oldService = service(), newService = service()
    const oldCallback = vi.fn(), newCallback = vi.fn(), commit = deferred<GameState>(), error = new Error('Сохранение прервано')
    oldService.addCustomer.mockReturnValueOnce(commit.promise)
    const cleanupOld = install(oldService, oldCallback, target)
    const operation = target.gameDebug!.addCustomer()
    const rejection = expect(operation).rejects.toBe(error)
    cleanupOld()
    const cleanupNew = install(newService, newCallback, target), newApi = target.gameDebug!
    commit.reject(error)
    await rejection
    expect(oldCallback).not.toHaveBeenCalled()
    expect(newCallback).not.toHaveBeenCalled()
    expect(target.gameDebug).toBe(newApi)
    await newApi.addCustomer()
    expect(newCallback).toHaveBeenCalledExactlyOnceWith(newService.next)
    cleanupNew()
  })
})
