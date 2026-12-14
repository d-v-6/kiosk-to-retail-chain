import { isMoney } from './ledger'
import { checkAutoOrder, checkReplenishmentRules, createReplenishmentRule, setReplenishmentRuleActive, deleteReplenishmentRule, deleteLegacyAuto } from './auto-replenishment'
import { resetDemand } from './demand-adaptation'
import type { GameState } from './game-state'
import {levelDescriptor,type GameConfig} from './game-config'
import { transferMoney } from './owner-actions'
import { placeOrder, placeProductOrder, placeOpeningStockOrder } from './order-actions'
import { sell,receiveDeliveries } from './trade-actions'
import { advanceDay, advanceDaySteps, advanceMinutes, advanceDays, advanceDaysSteps, advanceTo, advanceToSteps, startTradingDay, addCurrentCustomer, prepareVisits, arriveVisits } from './day-simulation'
import { openLocation, upgradeLocation } from './location-growth'
import { normalizeGame, synchronizeGameMinute } from './game-state'
type PlayerAction = {type:'create-replenishment-rule';locationId:string;productId:string;hour:number;minimum:number;quantity:number;active:boolean} | {type:'set-replenishment-rule-active';id:string;active:boolean} | {type:'delete-replenishment-rule';id:string} | {type:'delete-legacy-auto';locationId:string} | { type:'reset-demand'; locationId?:string } | { type:'start-trading' } | { type:'open'; name?:string; startingStock?:boolean } | { type:'select-location'; id:string } | { type:'upgrade' } | { type:'set-prices'; purchase:number; sale:number } | { type:'set-markup'; productId:string; markup:number; locationId?:string } | { type:'transfer'; amount:number; direction:'in'|'out' } | { type:'order'; quantity:number; arrivalDay:number } | { type:'order-products'; lines:{productId:string;quantity:number}[]; arrivalDay:number } | { type:'next-day' } | {type:'advance-time';minutes:number} | {type:'advance-days';days:number} | {type:'advance-to';day:number;minute:number} | { type:'sell'; quantity:number; productId?:string } | { type:'configure-auto'; enabled:boolean; hour:number; minimum:number } | { type:'simulate'; days:number; customers:number }
export type Action = PlayerAction | {type:'debug-add-customer';absoluteMinute?:number} | {type:'prepare-visits';absoluteMinute:number} | {type:'arrive-visits';absoluteMinute:number}
function initializeProducts(state:GameState, config:GameConfig):void {
 for(const loc of state.locations??[])loc.replenishmentRules??=[]
 if(!config.retail)return
 for(const loc of state.locations??[]){
  loc.products??=[]
  for(const product of config.retail.products)if(!loc.products.some(p=>p.productId===product.id))loc.products.push({productId:product.id,lots:[],currentMarkup:config.retail.markup.initial,futureMarkup:config.retail.markup.initial,demand:[]})
  loc.popularity??=config.retail.popularity.initial
 }
}
/** Queue order defines the last committed edit; a captured location prevents cross-point autosaves. */
function setFutureMarkup(state:GameState,action:Extract<Action,{type:'set-markup'}>,config:GameConfig):void {
 const retail=config.retail,range=retail?.markup
 const location=action.locationId===undefined?state.location:state.locations?.find(loc=>loc.id===action.locationId)
 const item=location?.products?.find(product=>product.productId===action.productId)
 if(!range||!item||!retail?.products.some(product=>product.id===action.productId)||!Number.isSafeInteger(action.markup)||action.markup<range.min||action.markup>range.max)throw new Error('Проверьте товар и наценку')
 // The current trading-day price and all financial/history fields remain unchanged.
 item.futureMarkup=action.markup
}

/** Reset a report's captured point without switching the scene's selected point. */
function resetLocationDemand(state:GameState,action:Extract<Action,{type:'reset-demand'}>,config:GameConfig):void {
 const location=action.locationId===undefined?state.location:state.locations?.find(loc=>loc.id===action.locationId)
 if(action.locationId!==undefined&&!location)throw new Error('Точка не найдена')
 resetDemand({...state,location:location??null},config.startingDemand??5,config)
}

export function applyAction(previous: GameState, action: Action, config: GameConfig): GameState {
  const state=normalizeGame(structuredClone(previous)); initializeProducts(state,config); const selectedConfig={...config,purchasePrice:state.location?.purchasePrice??config.purchasePrice,salePrice:state.location?.salePrice??config.salePrice}
  switch(action.type) { case 'arrive-visits':arriveVisits(state,config,action.absoluteMinute);break; case 'prepare-visits':prepareVisits(state,config,action.absoluteMinute);break; case 'debug-add-customer':addCurrentCustomer(state,config,action.absoluteMinute);break; case 'create-replenishment-rule':createReplenishmentRule(state,config,action);break; case 'set-replenishment-rule-active':setReplenishmentRuleActive(state,action.id,action.active);break; case 'delete-replenishment-rule':deleteReplenishmentRule(state,action.id);break; case 'delete-legacy-auto':deleteLegacyAuto(state,action.locationId);break; case 'start-trading': startTradingDay(state,config); break; case 'reset-demand': resetLocationDemand(state,action,config); break; case 'open': {
 const first=!!state.startingStockEligible&&!!config.startingKiosk&&(state.locations?.length??0)===0
 if(action.startingStock&&!first)throw new Error('Первая закупка к открытию недоступна для этого сохранения')
 openLocation(state,config,action.name);initializeProducts(state,config)
 if(first){
  state.location!.startingKioskProfile=true
  if(action.startingStock){transferMoney(state,state.owner,'in');placeOpeningStockOrder(state,config);receiveDeliveries(state)}
  delete state.startingStockEligible
 }
 break
 };  case 'select-location': { const loc=state.locations?.find(x=>x.id===action.id); if(!loc)throw new Error('Точка не найдена'); state.location=loc;state.selectedLocationId=loc.id;break }; case 'upgrade': upgradeLocation(state,config); break; case 'set-prices': if(!state.location||!isMoney(action.purchase)||action.purchase<=0||!isMoney(action.sale)||action.sale<=0)throw new Error('Укажите положительные денежные цены');state.location.purchasePrice=action.purchase;state.location.salePrice=action.sale;break; case 'set-markup': setFutureMarkup(state,action,config);break; case 'transfer': transferMoney(state,action.amount,action.direction); break; case 'order': placeOrder(state,action.quantity,action.arrivalDay,selectedConfig); break; case 'order-products': placeProductOrder(state,action.lines,action.arrivalDay,selectedConfig); break; case 'next-day': advanceDay(state,config); break; case 'advance-time': advanceMinutes(state,config,action.minutes); break; case 'advance-days': advanceDays(state,config,action.days); break; case 'advance-to': advanceTo(state,config,action.day,action.minute);break; case 'configure-auto': if(!state.location) throw new Error('Сначала откройте ларёк'); if(!Number.isSafeInteger(action.minimum)||action.minimum<0||!Number.isFinite(action.hour)||action.hour<0||action.hour>=24) throw new Error('Проверьте время и минимум'); state.location.automation={enabled:action.enabled,hour:action.hour,minimum:action.minimum,lastCheckedDay:state.location.automation?.lastCheckedDay ?? null}; break; case 'simulate': validateSimulation(state,action,config); for(let i=0;i<action.days;i++) advanceDay(state,config,action.customers,true); break; case 'sell': { const rule=state.location?.automation;const marker=state.location?.lastManualSale;if(rule?.enabled && rule.hour===state.hour && !(marker?.day===state.day && marker.hour===state.hour))checkAutoOrder(state,selectedConfig);if(!(marker?.day===state.day&&marker.hour===state.hour))checkReplenishmentRules(state,selectedConfig);sell(state,action.quantity,selectedConfig,action.productId);break } }
  if(action.type==='sell'){ state.location!.lastManualSale={day:state.day,hour:state.hour};state.lastManualSale={day:state.day,hour:state.hour,locationId:state.location!.id!} }
  synchronizeGameMinute(state);state.revision++; return state
}

function validateSimulation(state:GameState, action:Extract<Action,{type:'simulate'}>, config:GameConfig):void {
 if(!Number.isSafeInteger(action.days)||action.days<1||!Number.isSafeInteger(action.customers)||action.customers<0||!Number.isSafeInteger(state.day+action.days))throw new Error('Проверьте параметры моделирования')
 for(const loc of state.locations??[]){const customers=Math.ceil(action.customers*levelDescriptor(config,loc.level??'kiosk').customerMultiplier);if(!Number.isSafeInteger(customers)||customers<0)throw new Error('Проверьте параметры моделирования')}
}
// All intermediate effects remain private until the repository accepts one final snapshot.
export async function applyActionCooperatively(previous:GameState, action:Action, config:GameConfig, signal?:AbortSignal):Promise<GameState> {
 if(signal?.aborted)throw new DOMException('Моделирование отменено','AbortError')
 if(action.type==='advance-days'||action.type==='advance-to'){
  const state=normalizeGame(structuredClone(previous));initializeProducts(state,config)
  const steps=action.type==='advance-to'?advanceToSteps(state,config,action.day,action.minute):advanceDaysSteps(state,config,action.days)
  for(const _ of steps){
   await new Promise<void>(resolve=>setTimeout(resolve,0))
   if(signal?.aborted)throw new DOMException('Моделирование отменено','AbortError')
  }
  synchronizeGameMinute(state);state.revision++;return state
 }
 if(action.type!=='simulate')return applyAction(previous,action,config)
 const state=normalizeGame(structuredClone(previous));initializeProducts(state,config);validateSimulation(state,action,config)
 for(let day=0;day<action.days;day++)for(const _ of advanceDaySteps(state,config,action.customers,true)){
  await new Promise<void>(resolve=>setTimeout(resolve,0))
  if(signal?.aborted)throw new DOMException('Моделирование отменено','AbortError')
 }
 synchronizeGameMinute(state);state.revision++;return state
}
