/**
 * Real-engine balance research, with no production parameter overrides by default.
 * node --import ./tools/register-typescript.mjs tools/economy-baseline.ts [config.json] [output.json] [seeds=32] [days=90]
 * Configuration JSON replaces demoConfig, so candidate inputs are self-contained.
 * Same seed is paired, but strategies consume different amounts of the shared RNG.
 */
import { cliArguments, readJsonFile, writeJsonFile, sha256Json, isMainModule } from './economy-runtime.mjs'
import { applyAction, type Action } from '../src/game-core/actions'
import { advanceMinutes } from '../src/game-core/day-simulation'
import { purchaseProbability } from '../src/game-core/demand'
import { earliestDeliveryDay } from '../src/game-core/delivery-date'
import { demoConfig, moneyConfig, levelDescriptor, levelTransition, type GameConfig } from '../src/game-core/game-config'
import { available, newGame, synchronizeGameMinute, validateGameState, type GameState } from '../src/game-core/game-state'
import { moneyAdd, moneySubtract, moneyUnits, moneyFromUnits, sumMoney, lineTotal } from '../src/game-core/ledger'
import { periodSummary } from '../src/game-core/period-summary'

export const strategies = ['default', 'thoughtful', 'high-prices', 'bad-assortment', 'random-buying', 'early-upgrade', 'prudent-upgrade'] as const
export type Strategy = typeof strategies[number] | 'markup-only' | 'assortment-only' | 'one-mistake'
const rounded = (n:number) => Number(n.toFixed(6))
const quantile = (xs:number[], p:number) => [...xs].sort((a,b)=>a-b)[Math.min(xs.length-1,Math.floor(xs.length*p))] ?? 0
const expectedExpense = (config:GameConfig, level:'kiosk'|'store') => levelDescriptor(config,level).expenses.reduce((sum,r)=>sum+(r.amount??((r.min??0)+(r.max??0))/2)/r.periodDays,0)
const inventoryCost = (state:GameState) => sumMoney(state.location!.products!.flatMap(item=>item.lots.map(lot=>lineTotal(lot.price,lot.quantity))))

/** Static pricing maximises expected 30-day gross margin including popularity drift. */
export function thoughtfulMarkups(config:GameConfig):number[] {
  const r=config.retail!, products=r.products, values=products.map(()=>r.markup.initial)
  const score=(marks:number[])=>{
    const weights=products.reduce((sum,p)=>sum+p.demand,0)
    const weighted=products.reduce((sum,p,i)=>sum+p.demand*marks[i]!,0)/(weights||1)
    const target=Math.min(r.popularity.max,Math.max(r.popularity.min,100+(r.popularity.referenceMarkup-weighted)*r.popularity.influence))
    let pop=r.popularity.initial, factor=0
    for(let d=0;d<30;d++){factor+=pop/100;pop+=(target-pop)*r.popularity.adjustmentRate}
    return factor*products.reduce((sum,p,i)=>sum+p.basePrice*marks[i]!/100*purchaseProbability(p,marks[i]!),0)
  }
  for(let pass=0;pass<8;pass++){
    let changed=false
    for(let i=0;i<values.length;i++){
      let best=values[i]!, bestScore=score(values)
      for(let m=r.markup.min;m<=r.markup.max;m++){
        const candidate=[...values];candidate[i]=m
        const candidateScore=score(candidate)
        if(candidateScore>bestScore+1e-10){best=m;bestScore=candidateScore}
      }
      if(best!==values[i]){values[i]=best;changed=true}
    }
    if(!changed)break
  }
  return values
}

export function runScenario(input:GameConfig, strategy:Strategy, seed:number, days=90, policySeed=seed+100003, options:{initialTransfer?:number}={}) {
  const config=moneyConfig(structuredClone(input)), r=config.retail!
  let state=newGame(config.ownerStart,{initialMinute:r.time.initialMinute,randomSeed:seed})
  const decisions:Record<string,unknown>[]=[], daily:Record<string,unknown>[]=[]
  const act=(action:Action)=>{state=applyAction(state,action,config)}
  act({type:'open'});act({type:'transfer',direction:'in',amount:Math.min(state.owner,options.initialTransfer??state.owner)})
  const thoughtful=['thoughtful','early-upgrade','prudent-upgrade','markup-only','one-mistake'].includes(strategy)
  const markups=thoughtful?thoughtfulMarkups(config):r.products.map(()=>strategy==='high-prices'?150:r.markup.initial)
  r.products.forEach((product,i)=>act({type:'set-markup',productId:product.id,markup:Math.max(r.markup.min,Math.min(r.markup.max,markups[i]!))}))
  let policyState=policySeed>>>0
  const policyRandom=()=>{policyState=(Math.imul(policyState,1664525)+1013904223)>>>0;return policyState/4294967296}
  // Policy randomness is independent of the economic RNG and remains fixed for the run.
  const randomWeights=r.products.map(()=>policyRandom()<0.5?0:0.25+policyRandom()*2)
  if(randomWeights.find(n=>n>0)===undefined)randomWeights[0]=1
  const expensive=new Set([...r.products].sort((a,b)=>b.basePrice-a.basePrice).slice(0,Math.max(1,Math.ceil(r.products.length/3))).map(p=>p.id))
  let cumulativeRevenue=0, cumulativeProfit=0, minAvailable=available(state), minCompanyLiquidity=state.owner+available(state)
  let paybackDay:number|null=null, cashRecoveryDay:number|null=null, upgradeDay:number|null=null
  let upgradeBaseline=0, postUpgradeOperatingRecoveryDay:number|null=null
  let previousEntries=state.entries.length, previousVisits=0
  for(let day=0;day<days;day++){
    const loc=state.location!, level=loc.level??'kiosk', expense=expectedExpense(config,level)
    const baseFlow=r.customersPerDay[level]*(loc.popularity??100)/100
    const means=r.products.map((product,i)=>baseFlow*purchaseProbability(product,markups[i]!)*(1+(r.maxUnitsPerProduct??1))/2)
    const refill=sumMoney(r.products.map((product,i)=>lineTotal(product.basePrice,Math.ceil(means[i]!))))
    const transition=levelTransition(config,level)
    const upgrade=strategy==='early-upgrade'&&day===0 || strategy==='prudent-upgrade'&&day>=7&&transition&&available(state)>=transition.cost+refill*3+expectedExpense(config,'store')*3
    if(upgrade&&transition){
      try{act({type:'upgrade'});upgradeDay=day;upgradeBaseline=cumulativeProfit;decisions.push({day,action:'upgrade',cost:transition.cost})}catch(error){decisions.push({day,action:'upgrade-rejected',reason:String(error)})}
    }
    const currentLoc=state.location!, nextLevel=currentLoc.level??'kiosk'
    const flow=r.customersPerDay[nextLevel]*(currentLoc.popularity??100)/100
    const projected=r.products.map((product,i)=>flow*purchaseProbability(product,markups[i]!)*(1+(r.maxUnitsPerProduct??1))/2)
    const meanUnits=projected.reduce((sum,n)=>sum+n,0)/r.products.length
    const lines=r.products.map((product,i)=>{
      const item=currentLoc.products!.find(x=>x.productId===product.id)!
      const units=item.lots.reduce((sum,l)=>sum+l.quantity,0)
      const inbound=currentLoc.orders.filter(o=>o.status==='planned').flatMap(o=>o.lines??[]).filter(l=>l.productId===product.id).reduce((sum,l)=>sum+l.quantity,0)
      const demand=['default','markup-only'].includes(strategy)?meanUnits:projected[i]!
      let target=Math.ceil(demand*2+Math.sqrt(Math.max(0,demand))*1.5)
      if(strategy==='bad-assortment')target=expensive.has(product.id)?Math.ceil(meanUnits*r.products.length*5/expensive.size):0
      if(strategy==='random-buying')target=Math.ceil(meanUnits*randomWeights[i]!*3)
      if(strategy==='one-mistake'&&day===0){
        const slow=[...r.products].sort((a,b)=>a.demand-b.demand).slice(0,Math.ceil(r.products.length/3))
        if(slow.some(p=>p.id===product.id))target+=Math.floor(available(state)*.25/slow.length/product.basePrice)
      }
      return {productId:product.id,quantity:Math.max(0,target-units-inbound),unitPrice:product.basePrice}
    }).filter(line=>line.quantity>0)
    // Same 3-day expense floor for all policies; reserve never creates borrowing.
    let budget=Math.max(0,available(state)-expectedExpense(config,nextLevel)*3)
    const desiredCost=lines.reduce((sum,l)=>sum+l.quantity*l.unitPrice,0)
    const ratio=desiredCost>budget?budget/desiredCost:1
    const affordable=lines.map(line=>({...line,quantity:Math.floor(line.quantity*ratio)})).filter(line=>line.quantity>0)
    // Rounding leaves liquidity available rather than silently favouring list order.
    const cost=sumMoney(affordable.map(line=>lineTotal(line.unitPrice,line.quantity)))
    if(affordable.length){
      const arrivalDay=earliestDeliveryDay(state.day,state.hour,config)
      act({type:'order-products',lines:affordable.map(({productId,quantity})=>({productId,quantity})),arrivalDay})
      decisions.push({day,action:'order',arrivalDay,amount:cost,lines:affordable.map(({productId,quantity})=>({productId,quantity}))})
    }
    minAvailable=Math.min(minAvailable,available(state));minCompanyLiquidity=Math.min(minCompanyLiquidity,state.owner+available(state))
    const minute=Math.round(state.hour*60)
    advanceMinutes(state,config,r.time.endMinute-minute);state.revision++;synchronizeGameMinute(state)
    const newEntries=state.entries.slice(previousEntries), result=periodSummary(newEntries,state.location!.id)
    previousEntries=state.entries.length
    const visits=(state.visitors??[]).slice(previousVisits).filter(v=>v.status==='completed');previousVisits=state.visitors!.length
    const buying=visits.filter(v=>v.result?.outcome==='purchase').length
    const items=visits.flatMap(v=>v.result?.items??[])
    const requested=items.reduce((sum,item)=>sum+item.requested,0), sold=items.reduce((sum,item)=>sum+item.sold,0)
    const times=[r.time.startMinute,...new Set(visits.map(v=>v.minute)),r.time.endMinute].sort((a,b)=>a-b)
    const gaps=times.slice(1).map((minute,i)=>(minute-times[i]!)*r.time.dayRealSecondsPerHour/60)
    const perMinute=new Map<number,number>();visits.forEach(v=>perMinute.set(v.minute,(perMinute.get(v.minute)??0)+1))
    let nextStart=0,maxConcurrentPresentations=0
    const waits:number[]=[],activeUntil:number[]=[]
    const startInterval=config.scenePresentation?.customerStartIntervalMs??500
    for(const visit of visits){
      const arrival=(visit.minute-r.time.startMinute)*r.time.dayRealSecondsPerHour/60*1000
      const start=Math.max(arrival,nextStart);nextStart=start+startInterval
      waits.push((start-arrival)/1000)
      for(let j=activeUntil.length-1;j>=0;j--)if(activeUntil[j]!<=start)activeUntil.splice(j,1)
      activeUntil.push(start+4500);maxConcurrentPresentations=Math.max(maxConcurrentPresentations,activeUntil.length)
    }
    const unpaid=sumMoney(state.location!.accruals!.filter(a=>!a.paid).map(a=>a.amount))
    const invCost=inventoryCost(state), value=moneySubtract(moneyAdd(state.owner,moneyAdd(state.location!.cash,invCost)),unpaid)
    cumulativeRevenue=moneyAdd(cumulativeRevenue,result.revenue);cumulativeProfit=moneyAdd(cumulativeProfit,result.profit)
    const capex=sumMoney(state.entries.filter(e=>e.kind==='Открытие'||e.kind==='Улучшение').map(e=>e.amount))
    const identity=moneyFromUnits(moneyUnits(value)-moneyUnits(config.ownerStart)-moneyUnits(cumulativeProfit)+moneyUnits(capex))
    if(identity!==0)throw new Error(`Accounting identity failed: ${strategy}/${seed}/${day}: ${identity}`)
    if(paybackDay===null&&cumulativeProfit>=capex)paybackDay=day
    if(cashRecoveryDay===null&&state.owner+state.location!.cash-unpaid>=config.ownerStart)cashRecoveryDay=day
    if(upgradeDay!==null&&postUpgradeOperatingRecoveryDay===null&&cumulativeProfit-upgradeBaseline>=(levelTransition(config,'kiosk')?.cost??0))postUpgradeOperatingRecoveryDay=day
    daily.push({day,elapsedCompletedDays:day+1,level:state.location!.level,popularity:rounded(state.location!.popularity!),revenue:result.revenue,cogs:result.cost,accrued:result.accrued,paid:result.expenseOut,profit:result.profit,cumulativeRevenue,cumulativeProfit,owner:state.owner,cash:state.location!.cash,reserved:state.location!.reserved,available:available(state),companyLiquidity:state.owner+available(state),unpaid,inventoryCost:invCost,plannedOrderCost:sumMoney(state.location!.orders.filter(o=>o.status==='planned').map(o=>o.amount)),economicValue:value,accountingIdentityResidual:identity,visits:visits.length,buyingVisits:buying,noDemandVisits:visits.filter(v=>v.result?.outcome==='no-demand').length,unavailableVisits:visits.filter(v=>v.result?.outcome==='unavailable').length,visitsWithUnfulfilled:visits.filter(v=>v.result?.items.some(item=>item.unfulfilled>0)).length,requested,sold,lost:requested-sold,conversion:rounded(buying/(visits.length||1)),basketUnconditional:rounded(sold/(visits.length||1)),basketConditional:rounded(sold/(buying||1)),unitFill:rounded(sold/(requested||1)),gapP50Seconds:quantile(gaps,.5),gapP95Seconds:quantile(gaps,.95),maxGapSeconds:Math.max(...gaps),presentationWaitP95Seconds:quantile(waits,.95),presentationWaitMaxSeconds:Math.max(0,...waits),maxConcurrentPresentations,simultaneousVisitMinutes:[...perMinute.values()].filter(n=>n>1).length,visitsByThird:[0,1,2].map(n=>visits.filter(v=>v.minute>=r.time.startMinute+n*(r.time.endMinute-r.time.startMinute)/3&&v.minute<r.time.startMinute+(n+1)*(r.time.endMinute-r.time.startMinute)/3).length),perItem:r.products.map(product=>{const demands=items.filter(x=>x.productId===product.id);const summary=periodSummary(newEntries.filter(e=>e.productId===product.id),state.location!.id);return {id:product.id,markup:markups[r.products.indexOf(product)],requested:demands.reduce((sum,x)=>sum+x.requested,0),sold:summary.revenue?demands.reduce((sum,x)=>sum+x.sold,0):0,revenue:summary.revenue,cogs:summary.cost,stock:state.location!.products!.find(x=>x.productId===product.id)!.lots.reduce((sum,x)=>sum+x.quantity,0)}})})
    minAvailable=Math.min(minAvailable,available(state));minCompanyLiquidity=Math.min(minCompanyLiquidity,state.owner+available(state))
    if(day+1<days){advanceMinutes(state,config,1440-r.time.endMinute+r.time.initialMinute);state.revision++;synchronizeGameMinute(state)}
  }
  validateGameState(state,r.products,r.markup)
  const finalCapex=sumMoney(state.entries.filter(e=>e.kind==='Открытие'||e.kind==='Улучшение').map(e=>e.amount))
  const totalInvestmentPaybackDay=daily.find(row=>Number(row.day)>=(upgradeDay??0)&&Number(row.cumulativeProfit)>=finalCapex)?.day??null
  const finalCashRecoveryDay=daily.find(row=>Number(row.day)>=(upgradeDay??0)&&Number(row.owner)+Number(row.cash)-Number(row.unpaid)>=config.ownerStart)?.day??null
  return {strategy,seed,policySeed,options,markups,minAvailable,minCompanyLiquidity,paybackDay,totalInvestmentPaybackDay,cashRecoveryDay,finalCashRecoveryDay,upgradeDay,postUpgradeOperatingRecoveryDay,decisions,daily}
}

export function runMatrix(config:GameConfig,seeds=32,days=90) {
  return {schemaVersion:1,config,configHash:sha256Json(config),rngCoupling:'Paired initial engine seeds, not full common random numbers: strategies consume different RNG draws. Separate policy RNG.',days,seeds,runs:strategies.flatMap(strategy=>Array.from({length:seeds},(_,i)=>runScenario(config,strategy,i+1,days)))}
}

if(isMainModule(import.meta.url)){
  const config=cliArguments[2]&&cliArguments[2]!=='-'?readJsonFile(cliArguments[2]) as GameConfig:demoConfig
  const result=runMatrix(config,Number(cliArguments[4]??32),Number(cliArguments[5]??90))
  const out=cliArguments[3]??'/tmp/economy-baseline.json'
  writeJsonFile(out,result)
  console.log(JSON.stringify({output:out,configHash:result.configHash,runs:result.runs.length,days:result.days,strategies:strategies.map(strategy=>{const runs=result.runs.filter(run=>run.strategy===strategy);return {strategy,profitD7Median:quantile(runs.map(run=>Number(run.daily[Math.min(6,result.days-1)]!.cumulativeProfit)),.5),profitD30Median:quantile(runs.map(run=>Number(run.daily[Math.min(29,result.days-1)]!.cumulativeProfit)),.5),paybackMedian:quantile(runs.map(run=>run.paybackDay??result.days),.5),minAvailableP10:quantile(runs.map(run=>run.minAvailable),.1)}})},null,2))
}
