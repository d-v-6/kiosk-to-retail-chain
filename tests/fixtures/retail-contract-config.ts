// Frozen cf4d263 retail fixture: exact rule/UI contracts are independent of demo balance.
import type { GameConfig, RetailSimulationConfig } from '../../src/game-core/game-config'
import { defaultDayPhase } from '../../src/game-core/game-config'
import { defaultTimeScaleStepMinutes } from '../../src/game-core/time-scale-selection'
export const contractRetailConfig:RetailSimulationConfig = {
 currency:'KRD', minorUnitsPerKrd:1,
 products:[{id:'water',name:'Вода',description:'Питьевая вода',basePrice:5,demand:0.6,priceSensitivity:0.5},{id:'juice',name:'Сок',description:'Фруктовый сок',basePrice:8,demand:0.4,priceSensitivity:1}],
 markup:{min:0,max:200,initial:30}, time:{initialMinute:510,dayRealSecondsPerHour:900,nightRealSecondsPerHour:225,startMinute:540,endMinute:1080},
 customersPerDay:{kiosk:10,store:20}, visitorVariation:0.2, maxUnitsPerProduct:1, popularity:{initial:100,min:20,max:150,referenceMarkup:30,adjustmentRate:0.1,influence:1}, randomSeed:1,
}
export const contractDemoConfig: GameConfig = { dayPhase:defaultDayPhase, timeScaleStepMinutes:defaultTimeScaleStepMinutes, scenePresentation:{customerStartIntervalMs:500}, retail:contractRetailConfig, ownerStart: 1000, openingCost: 100, upgradeCost: 200, purchasePrice: 5, salePrice: 20, cutoffHour: 18, minimumDeliveryDays: 1, arrivalHour: 9, tradeStart: contractRetailConfig.time.startMinute/60, tradeEnd: contractRetailConfig.time.endMinute/60, startingDemand: 5, storeCustomerMultiplier: 2, expenses: { kiosk: [{ name: 'Содержание ларька', description: 'Ежедневные расходы точки', periodDays: 1, min: 2, max: 4 }], store: [{ name: 'Содержание магазина', description: 'Ежедневные расходы магазина', periodDays: 1, min: 4, max: 6 }] } }

