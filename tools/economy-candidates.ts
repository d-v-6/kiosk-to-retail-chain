/** Research inputs only. No imports from this file belong in production. */
import { writeJsonFile } from './economy-runtime.mjs'
import { demoConfig, type GameConfig } from '../src/game-core/game-config'
import type { ProductDefinition } from '../src/game-core/game-state'

// KRD are fictional. Water=5 and juice=8 retain the existing purchasing-power anchors.
// Costs form a relative shelf-price ladder (staples, packs, discretionary goods), not real-world prices.
// Raw demand is relative shopping incidence. Sensitivity expresses substitution/price comparison:
// staples are elastic; treats and small convenience goods tolerate a larger percentage margin.
const shelf:[string,string,string,number,number,number][] = [
  ['water','Вода','Базовая повседневная покупка; покупатели легко сравнивают цену',5,.9,1.8],
  ['juice','Сок','Необязательный напиток, замена воде; средняя чувствительность',8,.45,.9],
  ['bread','Хлеб','Частая покупка с хорошо знакомой ценой',6,.75,2],
  ['milk','Молоко','Частая покупка; высока чувствительность к цене',9,.65,1.6],
  ['eggs','Яйца','Более дорогая упаковка базового продукта',16,.33,1.5],
  ['rice','Рис','Запасаемый продукт, редкая покупка с сравнением цены',12,.2,1.7],
  ['pasta','Макароны','Недорогой запасаемый продукт',9,.28,1.5],
  ['tea','Чай','Упаковка на несколько дней; реже, дороже, умеренно эластично',18,.13,.8],
  ['coffee','Кофе','Дорогая редкая упаковка, предпочтения бренда снижают эластичность',25,.09,.6],
  ['sugar','Сахар','Ценовой ориентир среди базовых продуктов',10,.2,1.9],
  ['salt','Соль','Дешёвая редкая покупка; малая абсолютная разница цены',3,.12,.7],
  ['cookies','Печенье','Небольшая необязательная покупка к чаю',11,.4,.7],
  ['chocolate','Шоколад','Импульсная покупка, широкий выбор замен',12,.28,.8],
  ['soap','Мыло','Редкая бытовая покупка, удобство важнее небольшой разницы цены',14,.17,.6],
  ['tissues','Салфетки','Небольшая бытовая покупка с умеренной чувствительностью',7,.32,.5],
]

export function candidate(flow:number,storeFlow:number,incidence:number,kioskExpense:number,storeExpense:number,capital:number,upgrade:number):GameConfig {
  const config=structuredClone(demoConfig)
  config.ownerStart=capital;config.openingCost=100;config.upgradeCost=upgrade
  config.retail!.customersPerDay={kiosk:flow,store:storeFlow}
  config.retail!.products=shelf.map(([id,name,description,basePrice,weight,priceSensitivity]):ProductDefinition=>({id,name,description,basePrice,demand:Number((weight*incidence).toFixed(6)),priceSensitivity}))
  config.retail!.visitorVariation=.12
  config.expenses={kiosk:[{name:'Содержание ларька',description:'Аренда, электричество и ежедневное обслуживание',periodDays:1,min:kioskExpense-2,max:kioskExpense+2}],store:[{name:'Содержание магазина',description:'Аренда большей площади, электричество и персонал',periodDays:1,min:storeExpense-5,max:storeExpense+5}]}
  return config
}
export const candidates={
  a:candidate(650,2000,.012,35,110,1100,400),
  b:candidate(750,2300,.010,40,130,1200,450),
  c:candidate(700,2200,.011,45,145,1250,500),
}
for(const [id,config] of Object.entries(candidates))writeJsonFile(`/tmp/economy-candidate-${id}.json`,config,2)
