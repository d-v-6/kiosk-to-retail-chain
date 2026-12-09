import { checkAutoOrder } from './auto-replenishment'
import { resetDemand } from './demand-adaptation'
import type { GameState } from './game-state'
import {levelDescriptor,type GameConfig} from './game-config'
import { transferMoney } from './owner-actions'
import { placeOrder } from './order-actions'
import { sell } from './trade-actions'
import { advanceDay, advanceDaySteps, startTradingDay } from './day-simulation'
import { openLocation, upgradeLocation } from './location-growth'
import { normalizeGame } from './game-state'
export type Action = { type:'reset-demand' } | { type:'start-trading' } | { type:'open' } | { type:'select-location'; id:string } | { type:'upgrade' } | { type:'set-prices'; purchase:number; sale:number } | { type:'transfer'; amount:number; direction:'in'|'out' } | { type:'order'; quantity:number; arrivalDay:number } | { type:'next-day' } | { type:'sell'; quantity:number } | { type:'configure-auto'; enabled:boolean; hour:number; minimum:number } | { type:'simulate'; days:number; customers:number }
export function applyAction(previous: GameState, action: Action, config: GameConfig): GameState {
  const state=normalizeGame(structuredClone(previous)); const selectedConfig={...config,purchasePrice:state.location?.purchasePrice??config.purchasePrice,salePrice:state.location?.salePrice??config.salePrice}
  switch(action.type) { case 'start-trading': startTradingDay(state,config); break; case 'reset-demand': resetDemand(state,config.startingDemand??5); break; case 'open': openLocation(state,config); break; case 'select-location': { const loc=state.locations?.find(x=>x.id===action.id); if(!loc)throw new Error('Точка не найдена'); state.location=loc;state.selectedLocationId=loc.id;break }; case 'upgrade': upgradeLocation(state,config); break; case 'set-prices': if(!state.location||!Number.isSafeInteger(action.purchase)||action.purchase<1||!Number.isSafeInteger(action.sale)||action.sale<1)throw new Error('Укажите положительные целые цены');state.location.purchasePrice=action.purchase;state.location.salePrice=action.sale;break; case 'transfer': transferMoney(state,action.amount,action.direction); break; case 'order': placeOrder(state,action.quantity,action.arrivalDay,selectedConfig); break; case 'next-day': advanceDay(state,config); break; case 'configure-auto': if(!state.location) throw new Error('Сначала откройте ларёк'); if(!Number.isSafeInteger(action.minimum)||action.minimum<0||!Number.isFinite(action.hour)||action.hour<0||action.hour>=24) throw new Error('Проверьте время и минимум'); state.location.automation={enabled:action.enabled,hour:action.hour,minimum:action.minimum,lastCheckedDay:state.location.automation?.lastCheckedDay ?? null}; break; case 'simulate': validateSimulation(state,action,config); for(let i=0;i<action.days;i++) advanceDay(state,config,action.customers); break; case 'sell': { const rule=state.location?.automation;const marker=state.location?.lastManualSale;if(rule?.enabled && rule.hour===state.hour && !(marker?.day===state.day && marker.hour===state.hour))checkAutoOrder(state,selectedConfig);sell(state,action.quantity,selectedConfig);break } }
  if(action.type==='sell'){ state.location!.lastManualSale={day:state.day,hour:state.hour};state.lastManualSale={day:state.day,hour:state.hour,locationId:state.location!.id!} }
  state.revision++; return state
}

function validateSimulation(state:GameState, action:Extract<Action,{type:'simulate'}>, config:GameConfig):void {
 if(!Number.isSafeInteger(action.days)||action.days<1||!Number.isSafeInteger(action.customers)||action.customers<0||!Number.isSafeInteger(state.day+action.days))throw new Error('Проверьте параметры моделирования')
 for(const loc of state.locations??[]){const customers=Math.ceil(action.customers*levelDescriptor(config,loc.level??'kiosk').customerMultiplier);if(!Number.isSafeInteger(customers)||customers<0)throw new Error('Проверьте параметры моделирования')}
}
// All intermediate effects remain private until the repository accepts one final snapshot.
export async function applyActionCooperatively(previous:GameState, action:Action, config:GameConfig, signal?:AbortSignal):Promise<GameState> {
 if(signal?.aborted)throw new DOMException('Моделирование отменено','AbortError')
 if(action.type!=='simulate')return applyAction(previous,action,config)
 const state=normalizeGame(structuredClone(previous));validateSimulation(state,action,config)
 for(let day=0;day<action.days;day++)for(const _ of advanceDaySteps(state,config,action.customers)){
  await new Promise<void>(resolve=>setTimeout(resolve,0))
  if(signal?.aborted)throw new DOMException('Моделирование отменено','AbortError')
 }
 state.revision++;return state
}
