import {futureDay} from './delivery-date'
import type { GameState } from './game-state'
import { available, locationPalette } from './game-state'
import {levelTransition,tradingHours,type GameConfig,type LevelTransition,type LocationLevel} from './game-config'
import { isMoney, moneySubtract, record } from './ledger'
export function openLocation(state:GameState, config:GameConfig, requestedName?:string):void {
 if(requestedName!==undefined&&typeof requestedName!=='string')throw new Error('Укажите имя точки')
 const name=requestedName===undefined?undefined:requestedName.trim()
 if(name!==undefined&&!name)throw new Error('Укажите имя точки')
 if(!isMoney(config.openingCost)||config.openingCost<0)throw new Error('Стоимость открытия не настроена')
 if(state.owner<config.openingCost) throw new Error('Недостаточно денег на личном счёте')
 const demandStartDay=futureDay(state.day,state.hour>tradingHours(config).start?1:0)
 state.owner=moneySubtract(state.owner,config.openingCost); state.locations ??= state.location?[state.location]:[]
 let index=state.locations.length+1;const ids=new Set(state.locations.map(location=>location.id));while(ids.has(`location-${index}`))index++;const id=`location-${index}`; const location={id,name:name??`Точка ${index}`,palette:locationPalette(id),openedDay:state.day,demandStartDay,level:'kiosk' as const,levelStartDay:state.day,accruals:[],cash:0,reserved:0,lots:[],orders:[],lastManualSale:null,demand:[],automation:null,purchasePrice:config.purchasePrice,salePrice:config.salePrice}
 state.locations.push(location); state.location=location; state.selectedLocationId=location.id
 record(state,{kind:'Открытие',amount:config.openingCost,quantity:0,cashDelta:0,stockDelta:0,detail:'Вложение владельца'})
}
export function transitionEligibility(state:GameState,config:GameConfig):{allowed:boolean;reason:string|null;transition:LevelTransition|null;from:LocationLevel} {
 const loc=state.location,from=loc?.level??'kiosk',transition=levelTransition(config,from)
 const refuse=(reason:string)=>({allowed:false,reason,transition,from})
 if(!loc)return refuse('Сначала откройте ларёк')
 if(!transition)return refuse('Точка уже улучшена')
 if(!isMoney(transition.cost)||transition.cost<0)return refuse('Стоимость улучшения не настроена')
 if(!['kiosk','store'].includes(transition.to)||transition.to===from)return refuse('Переход уровня не настроен')
 const minimum=transition.minimumCompletedDays??0
 if(!Number.isSafeInteger(minimum)||minimum<0)return refuse('Условие перехода не настроено')
 if(state.day-(loc.levelStartDay??loc.openedDay??0)<minimum)return refuse(`Нужно завершённых дней на уровне: ${minimum}`)
 if(!Number.isSafeInteger(state.day)||state.day<0||!Number.isSafeInteger(state.day+1))return refuse('Игровая дата выходит за безопасный диапазон')
 if(available(state)<transition.cost)return refuse('Недостаточно свободных денег в кассе')
 return {allowed:true,reason:null,transition,from}
}
export function upgradeLocation(state:GameState,config:GameConfig):void {
 const eligibility=transitionEligibility(state,config)
 if(!eligibility.allowed)throw new Error(eligibility.reason!)
 const loc=state.location!,transition=eligibility.transition!
 loc.cash=moneySubtract(loc.cash,transition.cost);loc.previousLevel=loc.level??'kiosk';loc.previousLevelStartDay=loc.levelStartDay??0;loc.level=transition.to;loc.upgradedDay=state.day;loc.levelStartDay=futureDay(state.day,1)
 record(state,{kind:'Улучшение',amount:transition.cost,quantity:0,cashDelta:-transition.cost,stockDelta:0,detail:'Вложение в развитие'})
}
