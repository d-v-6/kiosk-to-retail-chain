import {forecastEvidence,formatAutoOrderExplanation,type AutoOrderForecastEvidence} from './forecast-evidence'
import { earliestDeliveryDay } from './delivery-date'
import { available, stock, type GameState } from './game-state'
import type { GameConfig } from './game-config'
import { demandUntil } from './demand'
export function checkAutoOrder(state: GameState, config: GameConfig): void {
 const loc=state.location; const rule=loc?.automation; if(!loc||!rule?.enabled||rule.lastCheckedDay===state.day) return
 const arrivalDay=earliestDeliveryDay(state.day,state.hour,config)
 const dailyEvidence=forecastEvidence(state,state.day,config.startingDemand??5)
 const daily=dailyEvidence.value
 const demand=demandUntil(state,arrivalDay,config.arrivalHour,daily,config.tradeStart??10,config.tradeEnd??18)
 const inbound=loc.orders.filter(o=>o.status==='planned'&&o.arrivalDay<=arrivalDay).reduce((n,o)=>n+o.quantity,0)
 const projected=stock(state)-demand+inbound; const quantity=Math.max(0,rule.minimum-projected); if(!quantity){rule.lastCheckedDay=state.day;return}
 const amount=quantity*config.purchasePrice; if(!Number.isSafeInteger(quantity)||!Number.isSafeInteger(amount)||!Number.isSafeInteger(loc.reserved+amount))throw new Error('Сумма автозаказа слишком велика'); const enough=available(state)>=amount
 rule.lastCheckedDay=state.day
 const forecast:AutoOrderForecastEvidence={version:1,day:state.day,hour:state.hour,arrivalDay,daily:dailyEvidence,demandUntilArrival:demand,inbound,stock:stock(state),projected,minimum:rule.minimum,quantity,unitPrice:config.purchasePrice}
 const explanation=formatAutoOrderExplanation(forecast)
 loc.orders.push({id:`auto-${state.revision+1}-${loc.orders.length}`,quantity,amount,arrivalDay,status:enough?'planned':'failed',source:'auto',createdDay:state.day,createdHour:state.hour,explanation,forecast,...(!enough?{reason:'Недостаточно средств'}:{})})
 if(enough)loc.reserved+=amount
}
