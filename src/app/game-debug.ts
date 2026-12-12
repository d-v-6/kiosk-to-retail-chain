import type { GameState } from '../game-core/game-state'
import type { GameService } from './game-service'

/** Session-only helpers. A speed of 1 means one game second per real second. */
export interface GameDebug {
  setTimeScale(value?:unknown, period?:'day'|'night'):void
  addCustomer(count?:number):Promise<GameState>
}

declare global {
  interface Window { gameDebug?:GameDebug }
}

type DebugService = Pick<GameService, 'setTimeScale'|'addCustomer'>
type Installation = { api:GameDebug }
type Installations = { original:PropertyDescriptor|undefined; entries:Installation[] }
const installations = new WeakMap<Window, Installations>()
const noop = ():void => {}

/**
 * Install only in Quasar development/debug builds. The commit callback publishes
 * the returned snapshot in the UI; it is never called for a rejected operation.
 * No window access or global registration occurs in a normal production build.
 */
export function installGameDebug(
  service:DebugService,
  onCommit:(next:GameState)=>void,
  target?:Window,
):()=>void {
  if (import.meta.env.QUASAR_DEBUG !== true) return noop
  const host = target ?? (typeof window === 'undefined' ? undefined : window)
  if (!host) return noop

  let group = installations.get(host)
  const current = group?.entries.at(-1)
  // A different owner may have replaced the property since our last mount.
  // Preserve that owner's descriptor and never remove it during old cleanup.
  if (!group || host.gameDebug !== current?.api) {
    group = { original:Object.getOwnPropertyDescriptor(host, 'gameDebug'), entries:[] }
    installations.set(host, group)
  }
  if (group.original?.configurable === false) {
    throw new Error('Глобальное свойство gameDebug недоступно для установки')
  }

  let active = true
  const requireActive = ():void => { if (!active) throw new Error('Отладочный интерфейс больше не активен') }
  const api:GameDebug = Object.freeze({
    setTimeScale:(value?:unknown, period?:'day'|'night'):void => {
      requireActive()
      service.setTimeScale(value, period)
    },
    addCustomer:async(count = 1):Promise<GameState> => {
      requireActive()
      if (!Number.isSafeInteger(count) || count < 1) throw new RangeError('Количество покупателей должно быть положительным целым числом')
      let next!:GameState
      for (let i = 0; i < count; i++) {
        requireActive()
        next = await service.addCustomer()
        if (active) onCommit(next)
      }
      return next
    },
  })
  const entry = { api }
  group.entries.push(entry)
  Object.defineProperty(host, 'gameDebug', { value:api, configurable:true, writable:true })

  return ():void => {
    if (!active) return
    active = false
    const index = group.entries.indexOf(entry)
    if (index >= 0) group.entries.splice(index, 1)
    if (host.gameDebug === api) {
      const previous = group.entries.at(-1)
      if (previous) Object.defineProperty(host, 'gameDebug', { value:previous.api, configurable:true, writable:true })
      else if (group.original) Object.defineProperty(host, 'gameDebug', group.original)
      else delete host.gameDebug
    }
    if (!group.entries.length && installations.get(host) === group) installations.delete(host)
  }
}
