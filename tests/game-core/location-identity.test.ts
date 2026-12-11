import { describe, expect, it } from 'vitest'
import { applyAction, type Action } from '../../src/game-core/actions'
import { newGame, normalizeGame, validateGameState, type GameState, type Location } from '../../src/game-core/game-state'
import { testConfig } from './test-config'

// Test-first extension of the existing action; old unnamed internal actions remain compatible.
function open(state: GameState, name: string, openingCost = 100): GameState {
  return applyAction(state, { type: 'open', name } as Action, { ...testConfig, openingCost })
}
function palette(location: Location): unknown {
  return (location as Location & { palette?: unknown }).palette
}

describe('US1: имя и цветовая идентичность точки', () => {
  it('подтверждённое именованное открытие списывает стоимость один раз и выбирает новую точку', () => {
    const initial = newGame(1000)
    const before = structuredClone(initial)
    const state = open(initial, '  Северный ларёк  ')
    expect(initial).toEqual(before)
    expect(state.owner).toBe(900)
    expect(state.locations).toHaveLength(1)
    expect(state.location).toMatchObject({ name: 'Северный ларёк', level: 'kiosk', cash: 0, reserved: 0 })
    expect(state.location!.id).toBeTruthy()
    expect(state.selectedLocationId).toBe(state.location!.id)
    expect(state.entries).toHaveLength(1)
    expect(state.entries[0]).toMatchObject({ kind: 'Открытие', amount: 100, cashDelta: 0, locationId: state.selectedLocationId })
    expect(palette(state.location!)).toBeTruthy()
    expect(JSON.parse(JSON.stringify(palette(state.location!)))).toEqual(palette(state.location!))
  })

  it.each(['', ' ', '\t\n'])('пустое имя %j не создаёт точку, списание или запись', name => {
    const state = newGame(1000)
    const before = structuredClone(state)
    expect(() => open(state, name)).toThrow()
    expect(state).toEqual(before)
  })

  it('недостаток одного минимального шага отклоняет открытие без частичного эффекта', () => {
    const state = newGame(99.999999)
    const before = structuredClone(state)
    expect(() => open(state, 'Восток')).toThrow('Недостаточно')
    expect(state).toEqual(before)
    const exact = open(newGame(100), 'Восток')
    expect(exact.owner).toBe(0)
    expect(exact.location!.name).toBe('Восток')
  })

  it('одинаковые имена не становятся идентификатором и не смешивают две кассы или палитры', () => {
    let state = open(newGame(1000), 'Ларёк')
    const firstId = state.location!.id!
    const firstPalette = structuredClone(palette(state.location!))
    state = applyAction(state, { type: 'transfer', direction: 'in', amount: 200 }, testConfig)
    const first = structuredClone(state.location)
    state = open(state, 'Ларёк')
    const secondId = state.location!.id!
    expect(secondId).not.toBe(firstId)
    expect(state.locations![0]).toEqual(first)
    expect(state.location!.cash).toBe(0)
    expect(palette(state.location!)).toBeTruthy()
    expect(palette(state.location!)).not.toEqual(firstPalette)
    const second = structuredClone(state.location)
    state = applyAction(state, { type: 'select-location', id: firstId }, testConfig)
    expect(state.location).toEqual(first)
    expect(palette(state.location!)).toEqual(firstPalette)
    expect(state.locations!.find(location => location.id === secondId)).toEqual(second)
  })

  it('улучшение сохраняет имя, id и палитру и не меняет другую точку', () => {
    let state = open(newGame(1000), 'Север')
    state = applyAction(state, { type: 'transfer', direction: 'in', amount: 300 }, testConfig)
    const identity = { id: state.location!.id, name: state.location!.name, palette: structuredClone(palette(state.location!)) }
    expect(identity.palette).toBeTruthy()
    state = open(state, 'Юг')
    normalizeGame(state)
    const other = structuredClone(state.location)
    state = applyAction(state, { type: 'select-location', id: identity.id! }, testConfig)
    state = applyAction(state, { type: 'upgrade' }, testConfig)
    expect(state.location).toMatchObject({ id: identity.id, name: identity.name, level: 'store', cash: 100 })
    expect(palette(state.location!)).toEqual(identity.palette)
    expect(state.locations![1]).toEqual(other)
    expect(state.entries.at(-1)).toMatchObject({ kind: 'Улучшение', amount: 200, cashDelta: -200, locationId: identity.id })
  })

  it('JSON reload, смена выбора и порядок массива не меняют палитры или имена', () => {
    let state = open(newGame(1000), 'Север')
    state = open(state, 'Юг')
    const identities = state.locations!.map(location => ({ id: location.id!, name: location.name, palette: palette(location) }))
    expect(identities.every(identity => !!identity.palette)).toBe(true)
    const reloaded = normalizeGame(JSON.parse(JSON.stringify(state)) as GameState)
    reloaded.locations!.reverse()
    for (const identity of identities) {
      state = applyAction(reloaded, { type: 'select-location', id: identity.id }, testConfig)
      expect(state.location!.name).toBe(identity.name)
      expect(palette(state.location!)).toEqual(identity.palette)
    }
    expect(normalizeGame(structuredClone(state))).toEqual(state)
  })

  it('старые длинные имена, id, кассы и история не теряются при добавлении палитры', () => {
    const old = applyAction(newGame(1000), { type: 'open' }, testConfig)
    const name = `Старая точка «№7» ${'длинное имя '.repeat(30)}`
    old.location!.name = name
    old.location!.cash = 12.5
    delete (old.location as Location & { palette?: unknown }).palette
    const source = structuredClone(old)
    const state = normalizeGame(JSON.parse(JSON.stringify(old)) as GameState)
    expect(state.location).toMatchObject({ id: source.location!.id, name, cash: 12.5 })
    expect(state.entries).toEqual(source.entries)
    expect(palette(state.location!)).toBeTruthy()
    expect(normalizeGame(structuredClone(state))).toEqual(state)
  })

  it('старые точки без имени получают устойчивые непустые имена и различные палитры', () => {
    let old = applyAction(newGame(1000), { type: 'open' }, testConfig)
    old = applyAction(old, { type: 'open' }, testConfig)
    for (const location of old.locations!) {
      delete location.name
      delete (location as Location & { palette?: unknown }).palette
    }
    const first = normalizeGame(JSON.parse(JSON.stringify(old)) as GameState)
    const repeated = normalizeGame(JSON.parse(JSON.stringify(old)) as GameState)
    expect(first.locations!.every(location => !!location.name?.trim())).toBe(true)
    expect(first.locations!.every(location => !!palette(location))).toBe(true)
    expect(palette(first.locations![0]!)).not.toEqual(palette(first.locations![1]!))
    expect(first).toEqual(repeated)
  })

  it('дублирующиеся идентификаторы сохранения отклоняются до денежных действий', () => {
    let state = open(newGame(1000), 'Север')
    state = open(state, 'Юг')
    state.locations![1]!.id = state.locations![0]!.id
    expect(() => validateGameState(state)).toThrow()
  })
})
