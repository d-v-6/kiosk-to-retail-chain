import type { GameConfig } from './game-config'
import type { GameState, Location, ProductDefinition, VisitIntentItem } from './game-state'
import { purchaseProbability } from './demand'
import { randomValue } from './visitors'

/** Only the persisted first-point profile opts into the calibrated visit model. */
export function startingKiosk(config:GameConfig,location:Location|null|undefined) {
 return location?.startingKioskProfile&&location.level!=='store'?config.startingKiosk:undefined
}
export function dailyVisitors(config:GameConfig,location:Location):number {
 return startingKiosk(config,location)?.customersPerDay??config.retail!.customersPerDay[location.level??'kiosk']
}
function weightedProducts(config:GameConfig) {
 const profile=config.startingKiosk!
 return config.retail!.products.map(product=>({product,weight:purchaseProbability(product,profile.referenceMarkup)})).filter(item=>item.weight>0)
}
/** Wishlist is frozen before arrival. Price rejection never substitutes another SKU. */
export function chooseStartingIntent(state:GameState,config:GameConfig,location:Location):VisitIntentItem[] {
 const profile=startingKiosk(config,location)!,intent:VisitIntentItem[]=[]
 if(randomValue(state)>=profile.intentProbability)return intent
 const count=randomValue(state)<profile.twoProductProbability?2:1,remaining=weightedProducts(config)
 for(let index=0;index<count&&remaining.length;index++){
  const total=remaining.reduce((sum,item)=>sum+item.weight,0)
  let draw=randomValue(state)*total,selected=remaining.length-1
  for(let i=0;i<remaining.length;i++){draw-=remaining[i]!.weight;if(draw<0){selected=i;break}}
  const {product,weight}=remaining.splice(selected,1)[0]!
  const item=location.products?.find(item=>item.productId===product.id)
  const acceptance=item?Math.min(1,purchaseProbability(product,item.currentMarkup)/weight):0
  if(randomValue(state)<acceptance)intent.push({productId:product.id,name:product.name,requested:1})
 }
 return intent
}
/** Exact inclusion probability for weighted selection without replacement. */
export function startingProductProbability(config:GameConfig,product:ProductDefinition,markup:number):number {
 const profile=config.startingKiosk!,weighted=weightedProducts(config),total=weighted.reduce((sum,item)=>sum+item.weight,0)
 const weight=weighted.find(item=>item.product.id===product.id)?.weight??0
 if(!weight||!total)return 0
 const first=weight/total
 const second=weighted.reduce((sum,item)=>item.product.id===product.id||total<=item.weight?sum:sum+item.weight/total*weight/(total-item.weight),0)
 return profile.intentProbability*(first+profile.twoProductProbability*second)*Math.min(1,purchaseProbability(product,markup)/weight)
}
