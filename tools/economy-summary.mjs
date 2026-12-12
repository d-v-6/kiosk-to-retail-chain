// Rebuild the compact evidence artifact from raw research outputs.
// node tools/economy-summary.mjs /tmp/economy-baseline.json /tmp/economy-candidate-a-full.json tools/economy-research-summary.json
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const quantile=(values,p)=>[...values].sort((a,b)=>a-b)[Math.min(values.length-1,Math.floor(values.length*p))]??null
function summarize(path){
  const raw=readFileSync(path), data=JSON.parse(raw)
  const byStrategy=[...new Set(data.runs.map(run=>run.strategy))].map(strategy=>{
    const runs=data.runs.filter(run=>run.strategy===strategy)
    const snapshots=[1,3,7,14,30,60,90].filter(day=>day<=data.days).map(day=>{
      const rows=runs.map(run=>run.daily[day-1])
      return {elapsedCompletedDays:day,profitP10:quantile(rows.map(row=>row.cumulativeProfit),.1),profitMedian:quantile(rows.map(row=>row.cumulativeProfit),.5),profitP90:quantile(rows.map(row=>row.cumulativeProfit),.9),positiveProfitRuns:rows.filter(row=>row.cumulativeProfit>0).length,unpaidDebtRuns:rows.filter(row=>row.unpaid>0).length,availableMedian:quantile(rows.map(row=>row.available),.5),inventoryCostMedian:quantile(rows.map(row=>row.inventoryCost),.5),visitsMedian:quantile(rows.map(row=>row.visits),.5),conversionMedian:quantile(rows.map(row=>row.conversion),.5),unitFillMedian:quantile(rows.map(row=>row.unitFill),.5)}
    })
    const warm=runs.flatMap(run=>run.daily.filter(row=>row.day>0))
    const hasFinalPayback=runs.every(run=>Object.hasOwn(run,'totalInvestmentPaybackDay'))
    const hasQueueTiming=warm.every(row=>Object.hasOwn(row,'presentationWaitP95Seconds'))
    return {strategy,runs:runs.length,snapshots,minAvailableP10:quantile(runs.map(run=>run.minAvailable),.1),upgradedRuns:runs.filter(run=>run.upgradeDay!==null).length,upgradeDayMedian:quantile(runs.filter(run=>run.upgradeDay!==null).map(run=>run.upgradeDay),.5),totalInvestmentPaybackAvailable:hasFinalPayback,totalInvestmentPaybackDayMedian:hasFinalPayback?quantile(runs.map(run=>run.totalInvestmentPaybackDay??data.days),.5):null,paybackCensoredRuns:hasFinalPayback?runs.filter(run=>run.totalInvestmentPaybackDay==null).length:null,warmCadence:{dailyGapP50MedianSeconds:quantile(warm.map(row=>row.gapP50Seconds),.5),dailyGapP95MedianSeconds:quantile(warm.map(row=>row.gapP95Seconds),.5),dailyMaxGapP95Seconds:quantile(warm.map(row=>row.maxGapSeconds),.95),queueWaitP95MedianSeconds:hasQueueTiming?quantile(warm.map(row=>row.presentationWaitP95Seconds),.5):null,queueWaitMaxSeconds:hasQueueTiming?Math.max(...warm.map(row=>row.presentationWaitMaxSeconds)):null,maxConcurrentPresentations:hasQueueTiming?Math.max(...warm.map(row=>row.maxConcurrentPresentations)):null}}
  })
  return {config:data.config,configHash:data.configHash,rawFileSha256:createHash('sha256').update(raw).digest('hex'),rawBytes:raw.length,days:data.days,seeds:data.seeds,runs:data.runs.length,accountingIdentityResidualMax:Math.max(...data.runs.flatMap(run=>run.daily.map(row=>Math.abs(row.accountingIdentityResidual)))),byStrategy}
}
const baseline=summarize(process.argv[2]??'/tmp/economy-baseline.json')
const selected=summarize(process.argv[3]??'/tmp/economy-candidate-a-full.json')
const out=process.argv[4]??'tools/economy-research-summary.json'
writeFileSync(out,JSON.stringify({schemaVersion:1,quantileConvention:'Empirical upper rank floor(n*p), capped at n-1; median is upper middle for even n.',dayConvention:'day=0 is first completed close; D7 is daily[6].',rngCoupling:'Paired initial engine seeds, not full common random numbers; strategy decisions consume different RNG draws.',limitations:['No human-player enjoyment test.','Price ladder, relative incidence and sensitivity are explicit design assumptions; simulation verifies their consequences, not empirical market estimates.','Baseline older payback field crossed current capex before later upgrades; baseline total investment payback is unavailable in this compact artifact. Recompute from daily raw rows if needed.','Analytical queue timing assumes normal per-minute commits at default speed; browser overlap/readability/notification checks remain required.','All standard matrix policies transfer remaining owner funds into cash. Existing fixed UI400 is unsafe without a later top-up; first-deposit guidance requires a deliberate UI change.','Early-upgrade policy retains three expense days. Independent one-day-floor stress is needed to distinguish policy conservatism from engine constraints.'],baseline,selected},null,2)+'\n')
console.log(JSON.stringify({output:out,baselineRuns:baseline.runs,selectedRuns:selected.runs,selectedConfigHash:selected.configHash}))
