import { forecastAt } from './demand-adaptation'
import type { GameState, ProductDefinition } from './game-state'
export function purchaseProbability(product:ProductDefinition, markup:number):number { return Math.max(0,Math.min(1,product.demand*(1-product.priceSensitivity*markup/100))) }
export function addDemand(state: GameState, sold: number, unfulfilled: number): void { const loc=state.location!; loc.demand ??= []; let d=loc.demand.find(x=>x.day===state.day); if(!d){d={day:state.day,sold:0,unfulfilled:0};loc.demand.push(d)} d.sold+=sold; d.unfulfilled+=unfulfilled }
export function dailyForecast(state: GameState, initial: number): number { return forecastAt(state,state.day,initial) }
export function demandUntil(state: GameState, arrivalDay: number, arrivalHour: number, daily: number, start: number, end: number): number { let value=0; for(let day=state.day;day<=arrivalDay;day++){ const from=day===state.day?state.hour:0; const to=day===arrivalDay?arrivalHour:24; value+=daily*Math.max(0,Math.min(end,to)-Math.max(start,from))/(end-start) } return Math.ceil(value) }
