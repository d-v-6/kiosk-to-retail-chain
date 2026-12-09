import type { GameConfig } from '../../src/game-core/game-config'
// Deterministic test fixture; independent of preliminary demo settings.
export const testConfig: GameConfig = { ownerStart: 1000, openingCost: 100, upgradeCost: 200, purchasePrice: 5, salePrice: 20, cutoffHour: 18, minimumDeliveryDays: 1, arrivalHour: 9 }
