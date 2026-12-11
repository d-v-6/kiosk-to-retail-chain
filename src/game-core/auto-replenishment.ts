import {forecastEvidence,formatAutoOrderExplanation,type AutoOrderForecastEvidence} from './forecast-evidence'
import { earliestDeliveryDay } from './delivery-date'
import { available, stock, type GameState, type Location, type Order, type ReplenishmentRule } from './game-state'
import { tradingHours, type GameConfig } from './game-config'
import { demandUntil } from './demand'
import { initialProductForecast } from './demand-adaptation'
import { lineTotal, moneyAdd, moneyUnits, moneyFromUnits } from './ledger'

/** Compute one product's evidence from actual demand, stock and its own inbound lines. */
export function productOrderForecast(state:GameState, config:GameConfig, productId:string,rule?:ReplenishmentRule):AutoOrderForecastEvidence {
 const loc=state.location, retail=config.retail
 const item=loc?.products?.find(p=>p.productId===productId), product=retail?.products.find(p=>p.id===productId)
 if(!loc||!retail||!item||!product)throw new Error('Товар не найден')
 const arrivalDay=earliestDeliveryDay(state.day,state.hour,config), hours=tradingHours(config)
 const initial=initialProductForecast(state,config,product,item)
 const daily=forecastEvidence(state,state.day,initial,productId)
 const demand=demandUntil(state,arrivalDay,config.retail ? config.retail.time.startMinute/60 : config.arrivalHour,daily.value,hours.start,hours.end)
 const inbound=loc.orders.filter(o=>o.status==='planned'&&o.arrivalDay<=arrivalDay).reduce((sum,o)=>sum+(o.lines?.find(line=>line.productId===productId)?.quantity??0),0)
 const onHand=item.lots.reduce((sum,lot)=>sum+lot.quantity,0), projected=onHand-demand+inbound,minimum=rule?.minimum??loc.automation?.minimum??0
 const quantity=rule?.quantity??Math.max(0,minimum-projected)
 if(!Number.isSafeInteger(inbound)||!Number.isSafeInteger(onHand)||!Number.isSafeInteger(quantity))throw new Error('Количество автозаказа слишком велико')
 return {version:1,day:state.day,hour:state.hour,arrivalDay,daily,demandUntilArrival:demand,inbound,stock:onHand,projected,minimum,quantity,unitPrice:product.basePrice,...(rule?{ruleId:rule.id,quantityMode:'fixed' as const}:{})}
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
  const needed=forecasts.filter(x=>x.forecast.quantity>0&&!autoAttempted(loc,state.day,x.productId))
  let remaining=moneyUnits(available(state)),reserved=moneyUnits(loc.reserved)
  const drafts=needed.map(({productId,forecast},index)=>{
   const amount=lineTotal(forecast.unitPrice,forecast.quantity),units=moneyUnits(amount),enough=remaining>=units
   if(enough){remaining-=units;reserved+=units}
   return {id:`auto-${state.revision+1}-${loc.orders.length+index}`,quantity:forecast.quantity,amount,arrivalDay:forecast.arrivalDay,status:enough?'planned' as const:'failed' as const,source:'auto' as const,createdDay:state.day,createdHour:state.hour,explanation:formatAutoOrderExplanation(forecast),forecast,...(productId===null?{}:{lines:[{productId,quantity:forecast.quantity,unitPrice:forecast.unitPrice}]}),...(!enough?{reason:'Недостаточно средств'}:{})}
  })
  const nextReserved=moneyFromUnits(reserved);moneyFromUnits(remaining)
  loc.orders.push(...drafts);loc.reserved=nextReserved;rule.lastCheckedDay=state.day;return
 }
 if(autoAttempted(loc,state.day,null)){rule.lastCheckedDay=state.day;return}
 const arrivalDay=earliestDeliveryDay(state.day,state.hour,config)
 const dailyEvidence=forecastEvidence(state,state.day,config.startingDemand??5)
 const daily=dailyEvidence.value
 const {start,end}=tradingHours(config)
 const demand=demandUntil(state,arrivalDay,config.retail ? config.retail.time.startMinute/60 : config.arrivalHour,daily,start,end)
 // A basket is never incoming legacy tea.
 const inbound=loc.orders.filter(o=>!o.lines&&o.status==='planned'&&o.arrivalDay<=arrivalDay).reduce((n,o)=>n+o.quantity,0)
 const projected=stock(state)-demand+inbound; const quantity=Math.max(0,rule.minimum-projected); if(!quantity){rule.lastCheckedDay=state.day;return}
 if(!Number.isSafeInteger(quantity))throw new Error('Сумма автозаказа слишком велика')
 const amount=lineTotal(config.purchasePrice,quantity);moneyAdd(loc.reserved,amount); const enough=available(state)>=amount
 if(enough)moneyFromUnits(moneyUnits(available(state))-moneyUnits(amount))
 rule.lastCheckedDay=state.day
 const forecast:AutoOrderForecastEvidence={version:1,day:state.day,hour:state.hour,arrivalDay,daily:dailyEvidence,demandUntilArrival:demand,inbound,stock:stock(state),projected,minimum:rule.minimum,quantity,unitPrice:config.purchasePrice}
 const explanation=formatAutoOrderExplanation(forecast)
 loc.orders.push({id:`auto-${state.revision+1}-${loc.orders.length}`,quantity,amount,arrivalDay,status:enough?'planned':'failed',source:'auto',createdDay:state.day,createdHour:state.hour,explanation,forecast,...(!enough?{reason:'Недостаточно средств'}:{})})
 if(enough)loc.reserved=moneyAdd(loc.reserved,amount)
}

/** Both successful and failed actual attempts suppress another automatic order of that product today. */
function autoAttempted(loc:Location,day:number,productId:string|null):boolean {
 return loc.orders.some(order=>order.source==='auto'&&order.createdDay===day&&(productId===null?!order.lines:order.lines?.some(line=>line.productId===productId)))
}

export function createReplenishmentRule(state:GameState,config:GameConfig,input:Omit<ReplenishmentRule,'id'|'lastCheckedDay'>):void {
 const loc=state.locations?.find(location=>location.id===input.locationId)
 const integer=(value:number)=>Number.isSafeInteger(value)&&value>=0
 if(!loc||!config.retail?.products.some(product=>product.id===input.productId)||!loc.products?.some(product=>product.productId===input.productId)||!Number.isFinite(input.hour)||input.hour<0||input.hour>=24||Math.round(input.hour*60)>=1440||Math.abs(input.hour*60-Math.round(input.hour*60))>1e-8||!integer(input.minimum)||!integer(input.quantity)||input.quantity===0||typeof input.active!=='boolean')throw new Error('Проверьте точку, товар и параметры правила')
 const existing=new Set((state.locations??[]).flatMap(location=>location.replenishmentRules??[]).map(rule=>rule.id))
 let suffix=loc.replenishmentRules?.length??0
 let id:string
 do{id=`rule-${String(state.revision+1).padStart(12,'0')}-${loc.id}-${String(suffix++).padStart(8,'0')}`}while(existing.has(id))
 const rule:ReplenishmentRule={id,locationId:input.locationId,productId:input.productId,hour:input.hour,minimum:input.minimum,quantity:input.quantity,active:input.active,lastCheckedDay:null}
 loc.replenishmentRules??=[];loc.replenishmentRules.push(rule)
}
export function setReplenishmentRuleActive(state:GameState,id:string,active:boolean):void {
 const rule=(state.locations??[]).flatMap(loc=>loc.replenishmentRules??[]).find(rule=>rule.id===id)
 if(!rule||typeof active!=='boolean')throw new Error('Правило не найдено или неверная активность')
 rule.active=active
}
export function deleteReplenishmentRule(state:GameState,id:string):void {
 const loc=state.locations?.find(loc=>loc.replenishmentRules?.some(rule=>rule.id===id))
 if(!loc)throw new Error('Правило не найдено')
 loc.replenishmentRules=loc.replenishmentRules!.filter(rule=>rule.id!==id)
}
export function deleteLegacyAuto(state:GameState,locationId:string):void {
 const loc=state.locations?.find(loc=>loc.id===locationId)
 if(!loc||!loc.automation)throw new Error('Старое правило не найдено')
 loc.automation=null
}

/** Calculate the whole due batch privately before publishing markers, orders, or reserve. */
export function checkReplenishmentRules(state:GameState,config:GameConfig):void {
 const loc=state.location
 if(!loc)return
 const due=(loc.replenishmentRules??[]).filter(rule=>rule.active&&rule.lastCheckedDay!==state.day&&Math.round(rule.hour*60)===Math.round(state.hour*60)).slice().sort((a,b)=>a.id.localeCompare(b.id))
 if(!due.length)return
 let remaining=moneyUnits(available(state)),reserved=moneyUnits(loc.reserved)
 const attempted=new Set<string>(),drafts:Order[]=[]
 for(const rule of due){
  if(attempted.has(rule.productId)||autoAttempted(loc,state.day,rule.productId))continue
  const forecast=productOrderForecast(state,config,rule.productId,rule)
  if(forecast.projected>=rule.minimum)continue
  const amount=lineTotal(forecast.unitPrice,rule.quantity),units=moneyUnits(amount),enough=remaining>=units
  if(enough){remaining-=units;reserved+=units}
  attempted.add(rule.productId)
  drafts.push({id:`auto-${state.revision+1}-${loc.orders.length+drafts.length}`,ruleId:rule.id,quantity:rule.quantity,amount,arrivalDay:forecast.arrivalDay,status:enough?'planned':'failed',source:'auto',createdDay:state.day,createdHour:state.hour,forecast,explanation:formatAutoOrderExplanation(forecast),lines:[{productId:rule.productId,quantity:rule.quantity,unitPrice:forecast.unitPrice}],...(!enough?{reason:'Недостаточно средств'}:{})})
 }
 const nextReserved=moneyFromUnits(reserved);moneyFromUnits(remaining)
 loc.orders.push(...drafts);loc.reserved=nextReserved
 for(const rule of due)rule.lastCheckedDay=state.day
}
