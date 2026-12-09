import type { GameState } from './game-state'
import {levelDescriptor,type GameConfig,type ExpenseRule} from './game-config'
import { available } from './game-state'
import { record } from './ledger'
export function closeExpenses(state:GameState, config:GameConfig):void {
 const loc=state.location;if(!loc)return;loc.accruals??=[]
 const level=loc.upgradedDay===state.day?(loc.previousLevel??'kiosk'):loc.level??'kiosk'; const start=loc.upgradedDay===state.day ? (loc.previousLevelStartDay??0) : (loc.levelStartDay??0)
 const rules:ExpenseRule[]=levelDescriptor(config,level).expenses
 for(const [ruleIndex,rule] of rules.entries()){if(!Number.isSafeInteger(rule.periodDays)||rule.periodDays<1)throw new Error('Некорректная периодичность расхода');if(start!==undefined && (state.day-start)%rule.periodDays!==0)continue
 if(loc.accruals.some(a=>a.day===state.day && (a.ruleIndex===ruleIndex || (a.ruleIndex===undefined && a.name===rule.name))))continue
 const amount=rule.amount??(Math.floor((config.random?.()??Math.random())*((rule.max??0)-(rule.min??0)+1))+(rule.min??0));if(!Number.isSafeInteger(amount)||amount<0||amount<(rule.min??amount)||amount>(rule.max??amount))throw new Error('Некорректная сумма расхода')
 const accrual={ruleIndex,id:`expense-${state.revision+1}-${loc.accruals.length}`,day:state.day,name:rule.name,amount,paid:false};loc.accruals.push(accrual);record(state,{kind:'Начисление',amount,quantity:0,cashDelta:0,stockDelta:0,detail:`${rule.name} · ${accrual.id}`}) }
 for(const debt of loc.accruals){if(debt.paid)continue;if(available(state)<debt.amount)break;loc.cash-=debt.amount;debt.paid=true;record(state,{kind:'Оплата расхода',amount:debt.amount,quantity:0,cashDelta:-debt.amount,stockDelta:0,detail:`${debt.name} · ${debt.id}`})}
}
