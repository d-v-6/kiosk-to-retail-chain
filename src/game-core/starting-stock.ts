import type { GameConfig } from './game-config'
import { lineTotal, sumMoney } from './ledger'
/** Shared quote uses the same catalogue prices as the paid order. */
export function startingStockQuote(config:GameConfig) {
 const lines=(config.startingKiosk?.stock??[]).map(line=>{
  const product=config.retail?.products.find(product=>product.id===line.productId)
  if(!product)throw new Error('Товар первой закупки не найден')
  return {...line,name:product.name,unitPrice:product.basePrice,amount:lineTotal(product.basePrice,line.quantity)}
 })
 return {lines,quantity:lines.reduce((sum,line)=>sum+line.quantity,0),amount:sumMoney(lines.map(line=>line.amount))}
}
