import { describe, expect, it } from 'vitest'
import { applyAction } from '../../src/game-core/actions'
import { forecastEvidence } from '../../src/game-core/forecast-evidence'
import { contractDemoConfig as demoConfig } from '../fixtures/retail-contract-config'
import { newGame, validateGameState } from '../../src/game-core/game-state'

describe('complete demand days follow the active trading schedule', () => {
  it.each([
    { openingMinute: 540, legacyStart: undefined, expectedStartDay: 1, source: 'initial', value: 5.1 },
    { openingMinute: 540, legacyStart: 10, expectedStartDay: 1, source: 'initial', value: 5.1 },
    { openingMinute: 600, legacyStart: 9, expectedStartDay: 0, source: 'average', value: 6 },
    { openingMinute: 570, legacyStart: 9, expectedStartDay: 0, source: 'average', value: 6 },
  ] as const)('retail opening $openingMinute takes precedence over legacy $legacyStart', ({ openingMinute, legacyStart, expectedStartDay, source, value }) => {
    const { tradeStart: _tradeStart, ...baseConfig } = demoConfig
    const config = {
      ...baseConfig,
      ...(legacyStart === undefined ? {} : { tradeStart: legacyStart }),
      retail: { ...demoConfig.retail!, time: { ...demoConfig.retail!.time, startMinute: openingMinute } },
    }
    const state = applyAction(newGame(1000, { initialMinute: 570, randomSeed: 1 }), { type: 'open' }, config)
    validateGameState(state, config.retail.products, config.retail.markup)
    expect(state.location!.demandStartDay).toBe(expectedStartDay)
    // At day 3, only a point opened before/on its opening boundary has three full days.
    state.location!.products![0]!.demand = [0, 1, 2].map(day => ({ day, sold: 6, unfulfilled: 0 }))
    state.day = 3
    expect(forecastEvidence(state, 3, 5.1, 'water')).toMatchObject({ source, value, eligibleFromDay: expectedStartDay })
  })

  it.each([
    { hour: 9.5, tradeStart: 10, expectedStartDay: 0 },
    { hour: 10.5, tradeStart: 10, expectedStartDay: 1 },
    { hour: 10, tradeStart: undefined, expectedStartDay: 0 },
    { hour: 10.5, tradeStart: undefined, expectedStartDay: 1 },
  ])('preserves legacy schedule at $hour with tradeStart $tradeStart', ({ hour, tradeStart, expectedStartDay }) => {
    const { retail: _retail, tradeStart: _tradeStart, ...legacyConfig } = demoConfig
    const config = { ...legacyConfig, ...(tradeStart === undefined ? {} : { tradeStart }) }
    const state = applyAction(newGame(1000, { initialMinute: hour * 60, randomSeed: 1 }), { type: 'open' }, config)
    expect(state.location!.demandStartDay).toBe(expectedStartDay)
  })
})
