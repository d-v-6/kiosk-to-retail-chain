import { checkAutoOrder } from './auto-replenishment'
import { resetDemand } from './demand-adaptation'
import type { GameState } from './game-state'
import {levelDescriptor,type GameConfig} from './game-config'
import { transferMoney } from './owner-actions'
import { placeOrder, placeProductOrder } from './order-actions'
import { sell } from './trade-actions'
import { advanceDay, advanceDaySteps, advanceMinutes, advanceDays, advanceDaysSteps, startTradingDay } from './day-simulation'
import { openLocation, upgradeLocation } from './location-growth'
import { normalizeGame } from './game-state'
export type Action = { type:'reset-demand' } | { type:'start-trading' } | { type:'open' } | { type:'select-location'; id:string } | { type:'upgrade' } | { type:'set-prices'; purchase:number; sale:number } | { type:'set-markup'; productId:string; markup:number } | { type:'transfer'; amount:number; direction:'in'|'out' } | { type:'order'; quantity:number; arrivalDay:number } | { type:'order-products'; lines:{productId:string;quantity:number}[]; arrivalDay:number } | { type:'next-day' } | {type:'advance-time';minutes:number} | {type:'advance-days';days:number} | { type:'sell'; quantity:number; productId?:string } | { type:'configure-auto'; enabled:boolean; hour:number; minimum:number } | { type:'simulate'; days:number; customers:number }
function initializeProducts(state:GameState, config:GameConfig):void {
 if(!config.retail)return
 for(const loc of state.locations??[]){
  loc.products??=[]
  for(const product of config.retail.products)if(!loc.products.some(p=>p.productId===product.id))loc.products.push({productId:product.id,lots:[],currentMarkup:config.retail.markup.initial,futureMarkup:config.retail.markup.initial,demand:[]})
  loc.popularity??=config.retail.popularity.initial
 }
}
export function applyAction(previous: GameState, action: Action, config: GameConfig): GameState {
  const state=normalizeGame(structuredClone(previous)); initializeProducts(state,config); const selectedConfig={...config,purchasePrice:state.location?.purchasePrice??config.purchasePrice,salePrice:state.location?.salePrice??config.salePrice}
  switch(action.type) { case 'start-trading': startTradingDay(state,config); break; case 'reset-demand': resetDemand(state,config.startingDemand??5,config); break; case 'open': openLocation(state,config); initializeProducts(state,config); break; case 'select-location': { const loc=state.locations?.find(x=>x.id===action.id); if(!loc)throw new Error('Точка не найдена'); state.location=loc;state.selectedLocationId=loc.id;break }; case 'upgrade': upgradeLocation(state,config); break; case 'set-prices': if(!state.location||!Number.isSafeInteger(action.purchase)||action.purchase<1||!Number.isSafeInteger(action.sale)||action.sale<1)throw new Error('Укажите положительные целые цены');state.location.purchasePrice=action.purchase;state.location.salePrice=action.sale;break; case 'set-markup': { const range=config.retail?.markup, item=state.location?.products?.find(p=>p.productId===action.productId); if(!range||!item||!Number.isSafeInteger(action.markup)||action.markup<range.min||action.markup>range.max)throw new Error('Проверьте товар и наценку');item.futureMarkup=action.markup;break }; case 'transfer': transferMoney(state,action.amount,action.direction); break; case 'order': placeOrder(state,action.quantity,action.arrivalDay,selectedConfig); break; case 'order-products': placeProductOrder(state,action.lines,action.arrivalDay,selectedConfig); break; case 'next-day': advanceDay(state,config); break; case 'advance-time': advanceMinutes(state,config,action.minutes); break; case 'advance-days': advanceDays(state,config,action.days); break; case 'configure-auto': if(!state.location) throw new Error('Сначала откройте ларёк'); if(!Number.isSafeInteger(action.minimum)||action.minimum<0||!Number.isFinite(action.hour)||action.hour<0||action.hour>=24) throw new Error('Проверьте время и минимум'); state.location.automation={enabled:action.enabled,hour:action.hour,minimum:action.minimum,lastCheckedDay:state.location.automation?.lastCheckedDay ?? null}; break; case 'simulate': validateSimulation(state,action,config); for(let i=0;i<action.days;i++) advanceDay(state,config,action.customers,true); break; case 'sell': { const rule=state.location?.automation;const marker=state.location?.lastManualSale;if(rule?.enabled && rule.hour===state.hour && !(marker?.day===state.day && marker.hour===state.hour))checkAutoOrder(state,selectedConfig);sell(state,action.quantity,selectedConfig,action.productId);break } }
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
 if(action.type==='advance-days'){
  const state=normalizeGame(structuredClone(previous));initializeProducts(state,config)
  for(const _ of advanceDaysSteps(state,config,action.days)){
   await new Promise<void>(resolve=>setTimeout(resolve,0))
   if(signal?.aborted)throw new DOMException('Моделирование отменено','AbortError')
  }
  state.revision++;return state
 }
 if(action.type!=='simulate')return applyAction(previous,action,config)
 const state=normalizeGame(structuredClone(previous));initializeProducts(state,config);validateSimulation(state,action,config)
 for(let day=0;day<action.days;day++)for(const _ of advanceDaySteps(state,config,action.customers,true)){
  await new Promise<void>(resolve=>setTimeout(resolve,0))
  if(signal?.aborted)throw new DOMException('Моделирование отменено','AbortError')
 }
 state.revision++;return state
}
