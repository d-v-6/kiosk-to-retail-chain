import {futureDay} from './delivery-date'
import {forecastEvidence} from './forecast-evidence'
import type { GameState } from './game-state'
export function resetDemand(state:GameState, initial:number):void { if(!state.location)throw new Error('Сначала откройте ларёк');futureDay(state.day,1);state.location.demandBeforeReset=forecastAt(state,state.day,initial);state.location.demandResetDay=state.day }
export function forecastAt(state:GameState,day:number,initial:number):number { return forecastEvidence(state,day,initial).value }
