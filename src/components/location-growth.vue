<script setup lang="ts">
import { computed } from 'vue'
import { available, type GameState } from '../game-core/game-state'
import ActionFeedback from './action-feedback.vue'
import type { ActionFeedback as Feedback } from './action-feedback'
import type { Action } from '../game-core/actions'
import { levelDescriptor, type GameConfig } from '../game-core/game-config'
import { transitionEligibility } from '../game-core/location-growth'
import { formatMoney, moneySubtract } from '../game-core/ledger'

const props=defineProps<{state:GameState;busy:boolean;config:GameConfig;feedback?:Feedback | undefined;pending?:boolean}>()
const emit=defineEmits<{action:[action:Action,message:string]}>()
const eligibility=computed(()=>transitionEligibility(props.state,props.config))
const currentName=computed(()=>levelDescriptor(props.config,props.state.location?.level??'kiosk').name)
const currentExpenses=computed(()=>levelDescriptor(props.config,props.state.location?.level??'kiosk',props.state.location).expenses)
const targetName=computed(()=>eligibility.value.transition ? levelDescriptor(props.config,eligibility.value.transition.to).name : '')
const targetExpenses=computed(()=>eligibility.value.transition ? levelDescriptor(props.config,eligibility.value.transition.to).expenses : [])
const upgradeLabel=computed(()=>eligibility.value.transition ? `Улучшить до ${targetName.value} (${money(eligibility.value.transition.cost)})` : '')
const reason=computed(()=>{
  if(eligibility.value.reason==='Точка уже улучшена')return null
  if(eligibility.value.reason==='Недостаточно свободных денег в кассе'&&eligibility.value.transition){
    try {return `В кассе не хватает ${money(moneySubtract(eligibility.value.transition.cost,available(props.state)))}`}
    catch {return eligibility.value.reason}
  }
  return eligibility.value.reason
})
function money(value:number):string {return `${formatMoney(value)} ${props.config.retail?.currency??'KRD'}`}
function expenseAmounts(rule:(typeof targetExpenses.value)[number]):string[] {
  return rule.amount !== undefined ? [money(rule.amount)] : rule.min !== undefined && rule.max !== undefined
    ? [money(rule.min), money(rule.max)] : ['по правилам точки']
}
function upgrade():void {
  if(props.busy||!eligibility.value.allowed)return
  emit('action',{type:'upgrade'},targetName.value==='Магазин'?'Ларёк улучшен до магазина':`Точка улучшена до «${targetName.value}»`)
}
</script>

<template>
  <section class="location-growth" aria-label="Развитие точки" :aria-busy="pending">
    <div class="row items-stretch q-col-gutter-sm">
      <div :class="eligibility.transition ? 'col-12 col-sm' : 'col-12'">
        <q-card flat bordered class="full-height" data-testid="growth-current-level">
          <q-card-section><div class="text-body2 text-grey-7">Текущий уровень</div><div class="text-subtitle1 text-weight-medium">{{ currentName }}</div></q-card-section>
          <template v-if="currentExpenses.length">
            <q-separator />
            <q-card-section class="text-body2 text-grey-8">
              <div v-for="(expense, index) in currentExpenses" :key="index">
                <div>Содержание:</div>
                <div><template v-for="(amount, amountIndex) in expenseAmounts(expense)" :key="amountIndex"><template v-if="amountIndex"> – </template><span class="text-no-wrap">{{ amount }}</span></template> {{ expense.periodDays === 1 ? 'в день' : `каждые ${expense.periodDays} дн.` }}</div>
              </div>
            </q-card-section>
          </template>
        </q-card>
      </div>
      <div v-if="eligibility.transition" class="col-12 col-sm-auto self-center text-center" aria-hidden="true">
        <q-icon class="gt-xs" name="sym_r_east" size="24px" color="primary" />
        <q-icon class="lt-sm" name="sym_r_south" size="24px" color="primary" />
      </div>
      <div v-if="eligibility.transition" class="col-12 col-sm">
        <q-card flat bordered class="full-height bg-blue-1" data-testid="growth-next-level">
          <q-card-section><div class="text-body2 text-grey-7">Следующий уровень</div><div class="text-subtitle1 text-weight-medium text-primary">{{ targetName }}</div></q-card-section>
          <template v-if="targetExpenses.length">
            <q-separator />
            <q-card-section class="text-body2 text-grey-8">
              <div v-for="(expense, index) in targetExpenses" :key="index">
                <div>Содержание:</div>
                <div><template v-for="(amount, amountIndex) in expenseAmounts(expense)" :key="amountIndex"><template v-if="amountIndex"> – </template><span class="text-no-wrap">{{ amount }}</span></template> {{ expense.periodDays === 1 ? 'в день' : `каждые ${expense.periodDays} дн.` }}</div>
              </div>
            </q-card-section>
          </template>
        </q-card>
      </div>
    </div>
    <div v-if="eligibility.transition" class="q-mt-md" data-testid="upgrade-control" :tabindex="reason ? 0 : undefined" :role="reason ? 'group' : undefined" :aria-label="reason ? `${upgradeLabel}. Недоступно` : undefined" :aria-description="reason ?? undefined">
      <q-btn class="full-width" no-caps color="primary" padding="12px 16px" :label="upgradeLabel" :loading="pending" :disable="busy || !eligibility.allowed" :aria-describedby="reason ? 'upgrade-reason' : undefined" @click="upgrade" />
      <template v-if="reason"><span id="upgrade-reason" class="sr-only">{{ reason }}</span><q-tooltip>{{ reason }}</q-tooltip></template>
    </div>
    <action-feedback id="growth-feedback" :feedback="feedback" :pending="pending" />
  </section>
</template>
