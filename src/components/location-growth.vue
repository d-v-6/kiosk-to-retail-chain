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
const currentExpenses=computed(()=>levelDescriptor(props.config,props.state.location?.level??'kiosk').expenses)
const targetName=computed(()=>eligibility.value.transition ? levelDescriptor(props.config,eligibility.value.transition.to).name : '')
const targetExpenses=computed(()=>eligibility.value.transition ? levelDescriptor(props.config,eligibility.value.transition.to).expenses : [])
const upgradeLabel=computed(()=>targetName.value==='Магазин' ? 'Улучшить до магазина' : `Улучшить до «${targetName.value}»`)
const reason=computed(()=>{
  if(eligibility.value.reason==='Точка уже улучшена')return null
  if(eligibility.value.reason==='Недостаточно свободных денег в кассе'&&eligibility.value.transition){
    try {return `В кассе не хватает ${money(moneySubtract(eligibility.value.transition.cost,available(props.state)))}`}
    catch {return eligibility.value.reason}
  }
  return eligibility.value.reason
})
function money(value:number):string {return `${formatMoney(value)} ${props.config.retail?.currency??'KRD'}`}
function expenseDescription(rule:(typeof targetExpenses.value)[number]):string {
  const amount=rule.amount !== undefined ? money(rule.amount) : rule.min !== undefined && rule.max !== undefined
    ? `${money(rule.min)} – ${money(rule.max)}` : 'по правилам точки'
  return `${rule.name}: ${amount} ${rule.periodDays === 1 ? 'в день' : `каждые ${rule.periodDays} дн.`}`
}
function upgrade():void {
  if(props.busy||!eligibility.value.allowed)return
  emit('action',{type:'upgrade'},targetName.value==='Магазин'?'Ларёк улучшен до магазина':`Точка улучшена до «${targetName.value}»`)
}
</script>

<template>
  <section class="location-growth" aria-label="Развитие точки" :aria-busy="pending">
    <div class="row items-stretch q-col-gutter-md location-growth-levels">
      <div :class="eligibility.transition ? 'col-12 col-sm-auto' : 'col-12'">
        <q-card flat bordered class="full-height">
          <q-card-section style="padding: 12px 16px"><div class="text-body2 text-grey-7 text-no-wrap">Текущий уровень</div><div class="text-body1 text-weight-medium text-no-wrap">{{ currentName }}</div></q-card-section>
        </q-card>
      </div>
      <div v-if="eligibility.transition" class="col-12 col-sm">
        <q-btn class="full-width full-height" no-caps no-wrap color="primary" padding="12px 16px" :loading="pending" :disable="busy || !eligibility.allowed" :aria-describedby="reason ? 'upgrade-reason' : undefined" @click="upgrade">
          <q-icon name="sym_r_trending_up" size="48px" class="q-mr-md" aria-hidden="true" />
          <span class="column items-start"><span class="text-body2">Улучшить до</span><span class="text-body1 text-weight-medium">{{ targetName }} ({{ money(eligibility.transition.cost) }})</span></span>
        </q-btn>
      </div>
      <!-- Previous presentation retained for rollback:
      <q-icon v-if="eligibility.transition" class="col-auto self-center location-growth-arrow" name="sym_r_east" size="42px" color="primary" aria-hidden="true" />
      <q-card v-if="eligibility.transition" flat bordered class="col text-primary" style="border-color: currentColor">
        <q-card-section class="q-pa-sm"><div class="text-body2 text-no-wrap">Следующий уровень</div><div class="text-body1 text-weight-medium text-no-wrap">{{ targetName }}</div></q-card-section>
      </q-card>
      -->
    </div>
    <div v-if="currentExpenses.length" class="text-body2 text-grey-8 q-mt-sm">
      <div>Расходы текущего уровня:</div>
      <div v-for="(expense, index) in currentExpenses" :key="index">{{ expenseDescription(expense) }}</div>
    </div>
    <div v-if="eligibility.transition && targetExpenses.length" class="text-body2 text-grey-8 q-mt-sm">
      <div>Расходы следующего уровня:</div>
      <div v-for="(expense, index) in targetExpenses" :key="index">{{ expenseDescription(expense) }}</div>
      <div>После улучшения оставьте деньги на закупки и регулярные расходы.</div>
    </div>
    <!-- Previous upgrade control retained for rollback:
    <q-btn v-if="eligibility.transition" class="full-width" no-caps color="primary" padding="12px 16px" :loading="pending" :disable="busy || !eligibility.allowed" :aria-describedby="reason ? 'upgrade-reason' : undefined" @click="upgrade">{{ upgradeLabel }} · {{ money(eligibility.transition.cost) }}</q-btn>
    -->
    <p v-if="reason" id="upgrade-reason" class="text-body2 text-grey-8 q-mb-none" :class="eligibility.transition ? 'q-mt-sm' : 'q-mt-none'">{{ reason }}</p>
    <action-feedback id="growth-feedback" :feedback="feedback" :pending="pending" />
  </section>
</template>
