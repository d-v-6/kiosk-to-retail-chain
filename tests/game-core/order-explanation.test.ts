import {expect,it} from 'vitest'
import {applyAction} from '../../src/game-core/actions'
import {newGame,type Order} from '../../src/game-core/game-state'
import {orderExplanation} from '../../src/game-core/forecast-evidence'
import {testConfig} from './test-config'
function actualAuto():Order {
 let state=applyAction(newGame(1000),{type:'open'},testConfig)
 state=applyAction(state,{type:'transfer',direction:'in',amount:400},testConfig)
 state=applyAction(state,{type:'configure-auto',enabled:true,hour:10,minimum:20},testConfig)
 state=applyAction(state,{type:'simulate',days:1,customers:0},testConfig)
 return state.location!.orders[0]!
}
it('legacy auto без строки и структуры явно сообщает недоступность исторического расчёта',()=>{
 const order:Order={id:'legacy-auto-empty',source:'auto',status:'planned',quantity:1,amount:5,arrivalDay:1}
 const before=structuredClone(order)
 expect(orderExplanation(order)).toBe('Расчёт недоступен для старого заказа')
 expect(order).toEqual(before)
})
it('auto со структурой без строки форматирует сохранённые входы',()=>{
 const {explanation,...order}=actualAuto(),before=structuredClone(order)
 expect(order.forecast).toMatchObject({day:0,hour:10,daily:{source:'initial',initial:5,value:5,days:[]},demandUntilArrival:5,inbound:0,stock:0,projected:-5,minimum:20,quantity:25,unitPrice:5})
 expect(orderExplanation(order)).toBe('День 0, 10:00 · спрос 5.00/день, до поставки 5, в пути 0, остаток 0, прогноз -5, минимум 20 · Источник: стартовый прогноз; старт 5; завершённых дней ещё нет; сброса не было')
 expect(order).toEqual(before)
})
it('сохранённая строка auto приоритетна даже при отличающейся структуре',()=>{
 const order=actualAuto()
 order.explanation='Неизменяемая сохранённая строка legacy auto'
 order.forecast!.daily.value=999
 order.forecast!.minimum=777
 const before=structuredClone(order)
 expect(orderExplanation(order)).toBe('Неизменяемая сохранённая строка legacy auto')
 expect(order).toEqual(before)
})
