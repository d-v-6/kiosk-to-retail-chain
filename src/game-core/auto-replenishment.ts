import {forecastEvidence,formatAutoOrderExplanation,type AutoOrderForecastEvidence} from './forecast-evidence'
import { earliestDeliveryDay } from './delivery-date'
import { available, stock, type GameState } from './game-state'
import { tradingHours, type GameConfig } from './game-config'
import { demandUntil } from './demand'
import { initialProductForecast } from './demand-adaptation'
import { lineTotal } from './ledger'

/** Compute one product's evidence from actual demand, stock and its own inbound lines. */
export function productOrderForecast(state:GameState, config:GameConfig, productId:string):AutoOrderForecastEvidence {
 const loc=state.location, retail=config.retail
 const item=loc?.products?.find(p=>p.productId===productId), product=retail?.products.find(p=>p.id===productId)
 if(!loc||!retail||!item||!product)throw new Error('Товар не найден')
 const arrivalDay=earliestDeliveryDay(state.day,state.hour,config), hours=tradingHours(config)
 const initial=initialProductForecast(state,config,product,item)
 const daily=forecastEvidence(state,state.day,initial,productId)
 const demand=demandUntil(state,arrivalDay,config.retail ? config.retail.time.startMinute/60 : config.arrivalHour,daily.value,hours.start,hours.end)
 const inbound=loc.orders.filter(o=>o.status==='planned'&&o.arrivalDay<=arrivalDay).reduce((sum,o)=>sum+(o.lines?.find(line=>line.productId===productId)?.quantity??0),0)
 const onHand=item.lots.reduce((sum,lot)=>sum+lot.quantity,0), projected=onHand-demand+inbound,minimum=loc.automation?.minimum??0
 const quantity=Math.max(0,minimum-projected)
 if(!Number.isSafeInteger(inbound)||!Number.isSafeInteger(onHand)||!Number.isSafeInteger(quantity))throw new Error('Количество автозаказа слишком велико')
 return {version:1,day:state.day,hour:state.hour,arrivalDay,daily,demandUntilArrival:demand,inbound,stock:onHand,projected,minimum,quantity,unitPrice:product.basePrice}
}

function legacyOrderForecast(state:GameState, config:GameConfig):AutoOrderForecastEvidence {
 const loc=state.location!,arrivalDay=earliestDeliveryDay(state.day,state.hour,config),hours=tradingHours(config)
 const daily=forecastEvidence(state,state.day,config.startingDemand??5)
 const demand=demandUntil(state,arrivalDay,config.retail ? config.retail.time.startMinute/60 : config.arrivalHour,daily.value,hours.start,hours.end)
 const inbound=loc.orders.filter(o=>!o.lines&&o.status==='planned'&&o.arrivalDay<=arrivalDay).reduce((n,o)=>n+o.quantity,0)
 const onHand=stock(state),projected=onHand-demand+inbound,minimum=loc.automation?.minimum??0,quantity=Math.max(0,minimum-projected)
 if(!Number.isSafeInteger(inbound)||!Number.isSafeInteger(onHand)||!Number.isSafeInteger(quantity))throw new Error('Количество автозаказа слишком велико')
 return {version:1,day:state.day,hour:state.hour,arrivalDay,daily,demandUntilArrival:demand,inbound,stock:onHand,projected,minimum,quantity,unitPrice:config.purchasePrice}
}

export function checkAutoOrder(state: GameState, config: GameConfig): void {
 const loc=state.location; const rule=loc?.automation; if(!loc||!rule?.enabled||rule.lastCheckedDay===state.day) return
 // A retail rule applies the same minimum independently to each configured product.
 // Compute every decision before mutating state, so overflow never leaves a partial batch.
 if(config.retail && loc.products?.length){
  const forecasts:{productId:string|null;forecast:AutoOrderForecastEvidence}[]=config.retail.products.filter(p=>loc.products!.some(item=>item.productId===p.id)).map(p=>({productId:p.id,forecast:productOrderForecast(state,config,p.id)}))
  // Preserve tea replenishment for locations with existing tea stock, history or orders.
  if(loc.lots.length||loc.demand?.length||loc.orders.some(order=>!order.lines))forecasts.unshift({productId:null,forecast:legacyOrderForecast(state,config)})
  const needed=forecasts.filter(x=>x.forecast.quantity>0)
  let remaining=available(state),reserved=loc.reserved
  const drafts=needed.map(({productId,forecast},index)=>{
   const amount=lineTotal(forecast.unitPrice,forecast.quantity),enough=remaining>=amount
   if(enough){remaining-=amount;reserved+=amount;if(!Number.isSafeInteger(reserved))throw new Error('Сумма автозаказа слишком велика')}
   return {id:`auto-${state.revision+1}-${loc.orders.length+index}`,quantity:forecast.quantity,amount,arrivalDay:forecast.arrivalDay,status:enough?'planned' as const:'failed' as const,source:'auto' as const,createdDay:state.day,createdHour:state.hour,explanation:formatAutoOrderExplanation(forecast),forecast,...(productId===null?{}:{lines:[{productId,quantity:forecast.quantity,unitPrice:forecast.unitPrice}]}),...(!enough?{reason:'Недостаточно средств'}:{})}
  })
  loc.orders.push(...drafts);loc.reserved=reserved;rule.lastCheckedDay=state.day;return
 }
 const arrivalDay=earliestDeliveryDay(state.day,state.hour,config)
 const dailyEvidence=forecastEvidence(state,state.day,config.startingDemand??5)
 const daily=dailyEvidence.value
 const {start,end}=tradingHours(config)
 const demand=demandUntil(state,arrivalDay,config.retail ? config.retail.time.startMinute/60 : config.arrivalHour,daily,start,end)
 // A basket is never incoming legacy tea.
 const inbound=loc.orders.filter(o=>!o.lines&&o.status==='planned'&&o.arrivalDay<=arrivalDay).reduce((n,o)=>n+o.quantity,0)
 const projected=stock(state)-demand+inbound; const quantity=Math.max(0,rule.minimum-projected); if(!quantity){rule.lastCheckedDay=state.day;return}
 const amount=quantity*config.purchasePrice; if(!Number.isSafeInteger(quantity)||!Number.isSafeInteger(amount)||!Number.isSafeInteger(loc.reserved+amount))throw new Error('Сумма автозаказа слишком велика'); const enough=available(state)>=amount
 rule.lastCheckedDay=state.day
 const forecast:AutoOrderForecastEvidence={version:1,day:state.day,hour:state.hour,arrivalDay,daily:dailyEvidence,demandUntilArrival:demand,inbound,stock:stock(state),projected,minimum:rule.minimum,quantity,unitPrice:config.purchasePrice}
 const explanation=formatAutoOrderExplanation(forecast)
 loc.orders.push({id:`auto-${state.revision+1}-${loc.orders.length}`,quantity,amount,arrivalDay,status:enough?'planned':'failed',source:'auto',createdDay:state.day,createdHour:state.hour,explanation,forecast,...(!enough?{reason:'Недостаточно средств'}:{})})
 if(enough)loc.reserved+=amount
}
