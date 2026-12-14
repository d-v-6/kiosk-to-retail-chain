import {dailyVisitors,startingKiosk,startingProductProbability} from './visit-demand'
import {futureDay} from './delivery-date'
import {forecastEvidence} from './forecast-evidence'
import type { GameState, LocationProduct, ProductDefinition } from './game-state'
import type { GameConfig } from './game-config'
import { purchaseProbability } from './demand'
export function initialProductForecast(state:GameState, config:GameConfig, product:ProductDefinition, item:LocationProduct):number {
 const retail=config.retail
 if(!retail)throw new Error('Ассортимент не настроен')
 const loc=state.location
 if(loc&&startingKiosk(config,loc))return dailyVisitors(config,loc)*startingProductProbability(config,product,item.currentMarkup)
 return retail.customersPerDay[loc?.level??'kiosk']*purchaseProbability(product,item.currentMarkup)
}
export function resetDemand(state:GameState, initial:number, config?:GameConfig):void {
 const loc=state.location
 if(!loc)throw new Error('Сначала откройте ларёк')
 futureDay(state.day,1)
 // Compute snapshots before advancing the shared reset horizon, including repeated resets.
 const snapshots=(loc.products??[]).map(item=>{
  const product=config?.retail?.products.find(value=>value.id===item.productId)
  const baseline=product&&config?initialProductForecast(state,config,product,item):initial
  return {item,value:forecastAt(state,state.day,baseline,item.productId)}
 })
 const legacy=forecastAt(state,state.day,initial)
 for(const snapshot of snapshots)snapshot.item.demandBeforeReset=snapshot.value
 loc.demandBeforeReset=legacy;loc.demandResetDay=state.day
}
export function forecastAt(state:GameState,day:number,initial:number,productId?:string):number { return forecastEvidence(state,day,initial,productId).value }
