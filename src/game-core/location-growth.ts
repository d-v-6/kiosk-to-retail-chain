import type { GameState } from './game-state'
import { available } from './game-state'
import type { GameConfig } from './game-config'
import { record } from './ledger'
export function openLocation(state:GameState, config:GameConfig):void {
 if(!Number.isSafeInteger(config.openingCost)||config.openingCost<0)throw new Error('Стоимость открытия не настроена')
 if(state.owner<config.openingCost) throw new Error('Недостаточно денег на личном счёте')
 state.owner-=config.openingCost; state.locations ??= state.location?[state.location]:[]
 const index=state.locations.length+1; const location={id:`location-${index}`,name:`Точка ${index}`,openedDay:state.day,demandStartDay:state.day+(state.hour>(config.tradeStart??10)?1:0),level:'kiosk' as const,levelStartDay:state.day,accruals:[],cash:0,reserved:0,lots:[],orders:[],purchasePrice:config.purchasePrice,salePrice:config.salePrice}
 state.locations.push(location); state.location=location; state.selectedLocationId=location.id
 record(state,{kind:'Открытие',amount:config.openingCost,quantity:0,cashDelta:0,stockDelta:0,detail:'Вложение владельца'})
}
export function upgradeLocation(state:GameState,config:GameConfig):void {
 const loc=state.location;if(!loc)throw new Error('Сначала откройте ларёк');if(loc.level==='store')throw new Error('Точка уже улучшена')
 const cost=config.upgradeCost;if(!Number.isSafeInteger(cost)||cost<0)throw new Error('Стоимость улучшения не настроена')
 if(available(state)<cost)throw new Error('Недостаточно свободных денег в кассе')
 loc.cash-=cost;loc.previousLevelStartDay=loc.levelStartDay??0;loc.level='store';loc.upgradedDay=state.day;loc.levelStartDay=state.day+1;record(state,{kind:'Улучшение',amount:cost,quantity:0,cashDelta:-cost,stockDelta:0,detail:'Вложение в развитие'})
}
