import type { GameConfig } from './game-config'
import type { Location } from './game-state'

export function targetPopularity(location:Location, config:GameConfig):number {
 const retail=config.retail;if(!retail)return location.popularity??100
 const p=retail.popularity
 let weight=0,total=0
 for(const item of location.products??[]){const product=retail.products.find(x=>x.id===item.productId);if(product){weight+=product.demand;total+=product.demand*item.currentMarkup}}
 const target=weight?100+(p.referenceMarkup-total/weight)*p.influence:100
 return Math.min(p.max,Math.max(p.min,target))
}
export function updatePopularity(location:Location,config:GameConfig):void {
 const p=config.retail?.popularity;if(!p)return
 const current=location.popularity??p.initial
 location.popularity=Math.min(p.max,Math.max(p.min,current+(targetPopularity(location,config)-current)*p.adjustmentRate))
}
