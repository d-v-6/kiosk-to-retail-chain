<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useQuasar, type QBanner } from 'quasar'
import type { Action } from '../game-core/actions'
import type { GameConfig } from '../game-core/game-config'
import { available, type GameState } from '../game-core/game-state'
import ActionFeedback from './action-feedback.vue'
import type { ActionFeedback as Feedback } from './action-feedback'

const props = defineProps<{ state:GameState; config:GameConfig; busy:boolean; feedback?:Feedback; pending?:boolean }>()
const emit = defineEmits<{ action:[action:Action, message:string] }>()
const visible = defineModel<boolean>({ default:false })
const $q = useQuasar()
const transferVisible = ref(false)
const direction = ref<'in' | 'out'>('in')
const drafts = ref<Record<'in' | 'out', number | string | null>>({ in:400, out:400 })
const localError = ref('')
const feedbackAtOpen = ref<Feedback | undefined>()
const errorSummary = ref<QBanner | null>(null)
const compact = computed(() => $q.screen.lt.sm || $q.screen.height < 600)
const limit = computed(() => direction.value === 'in' ? props.state.owner : available(props.state))
const title = computed(() => direction.value === 'in' ? 'Пополнить кассу' : 'Забрать себе')
const currentFeedback = computed(() => props.feedback === feedbackAtOpen.value ? undefined : props.feedback)
const error = computed(() => localError.value || (currentFeedback.value?.type === 'error' ? currentFeedback.value.message : ''))
function money(value:number):string {
  return `${(value / (props.config.retail?.minorUnitsPerKrd ?? 1)).toLocaleString('ru-RU', { maximumFractionDigits:6 })} ${props.config.retail?.currency ?? 'KRD'}`
}
function amountRule(value:unknown):true|string {
  if (value === '' || value === null || !Number.isSafeInteger(Number(value)) || Number(value) < 1) return 'Введите положительную целую сумму'
  return Number(value) <= limit.value || `Доступно для перевода: ${money(limit.value)}`
}
function openTransfer(nextDirection:'in' | 'out'):void {
  if (props.busy || !props.state.location) return
  direction.value = nextDirection
  localError.value = ''
  feedbackAtOpen.value = props.feedback
  transferVisible.value = true
}
async function showError(message:string):Promise<void> {
  localError.value = message
  await nextTick()
  ;(errorSummary.value?.$el as HTMLElement | undefined)?.focus()
}
function submit():void {
  if (props.busy) return
  if (!props.state.location) { void showError('Сначала откройте торговую точку.'); return }
  const validation = amountRule(drafts.value[direction.value])
  if (validation !== true) { void showError(validation); return }
  localError.value = ''
  feedbackAtOpen.value = props.feedback
  emit('action', { type:'transfer', amount:Number(drafts.value[direction.value]), direction:direction.value }, direction.value === 'in' ? 'Касса пополнена' : 'Деньги переведены владельцу')
}
watch(() => props.feedback, async feedback => {
  if (!visible.value || !transferVisible.value || feedback === feedbackAtOpen.value || feedback?.type !== 'error') return
  localError.value = ''
  await nextTick()
  if (visible.value && transferVisible.value) (errorSummary.value?.$el as HTMLElement | undefined)?.focus()
})
watch(() => props.state.location?.id, () => {
  transferVisible.value = false
  drafts.value = { in:400, out:400 }
  localError.value = ''
  feedbackAtOpen.value = props.feedback
})
watch(visible, isVisible => { if (!isVisible) transferVisible.value = false })
</script>

<template>
  <q-dialog v-model="visible" :maximized="compact" aria-labelledby="cash-dialog-title">
    <q-card class="hud-dialog column no-wrap">
      <q-card-section class="row items-center no-wrap q-py-sm">
        <h2 id="cash-dialog-title" class="text-h6 q-ma-none col">Касса · {{ state.location?.name ?? 'Точка не открыта' }}</h2>
        <q-btn flat label="Закрыть" color="primary" v-close-popup />
      </q-card-section>
      <q-separator />
      <q-card-section class="col scroll">
        <template v-if="state.location">
          <q-list bordered separator>
            <q-item><q-item-section>Общая сумма</q-item-section><q-item-section side class="text-grey-10 text-weight-bold" data-testid="cash-dialog-total">{{ money(state.location.cash) }}</q-item-section></q-item>
            <q-item><q-item-section>Доступно</q-item-section><q-item-section side class="text-grey-10" data-testid="cash-dialog-available">{{ money(available(state)) }}</q-item-section></q-item>
            <q-item><q-item-section>Зарезервировано</q-item-section><q-item-section side class="text-grey-10" data-testid="cash-dialog-reserved">{{ money(state.location.reserved) }}</q-item-section></q-item>
          </q-list>
          <p id="cash-reserve-help" class="q-mt-md">Резерв отложен на запланированные поставки. Забрать себе можно только доступные деньги.</p>
          <p>Личный счёт: <strong>{{ money(state.owner) }}</strong></p>
          <div class="row q-gutter-sm">
            <q-btn id="cash-deposit" label="Пополнить кассу" color="primary" :disable="busy" @click="openTransfer('in')" />
            <q-btn id="cash-withdraw" label="Забрать себе" outline color="primary" :disable="busy" aria-describedby="cash-reserve-help" @click="openTransfer('out')" />
          </div>
          <action-feedback id="cash-feedback" :feedback="feedback" :pending="pending" />
        </template>
        <q-banner v-else class="bg-grey-2">Сначала откройте торговую точку.</q-banner>
      </q-card-section>
      <q-dialog v-model="transferVisible" :maximized="compact" aria-labelledby="cash-transfer-title">
        <q-card class="hud-dialog column no-wrap">
          <q-card-section class="row items-center no-wrap q-py-sm">
            <h2 id="cash-transfer-title" class="text-h6 q-ma-none col">{{ title }}</h2>
            <q-btn flat label="Отмена" color="primary" v-close-popup />
          </q-card-section>
          <q-separator />
          <q-card-section class="col scroll">
            <q-form :aria-busy="pending" @submit="submit">
              <p id="cash-transfer-help">{{ direction === 'in' ? 'Перевод с личного счёта в кассу выбранной точки.' : 'Перевод доступных денег из кассы на личный счёт.' }} Доступно: <strong>{{ money(limit) }}</strong>.</p>
              <q-input for="transfer-amount" v-model="drafts[direction]" outlined autofocus type="number" min="1" step="1" label="Сумма перевода" :rules="[amountRule]" lazy-rules :disable="busy" :aria-invalid="error ? true : undefined" aria-describedby="cash-transfer-help transfer-feedback" @update:model-value="localError = ''" />
              <q-banner v-if="error" id="transfer-feedback" ref="errorSummary" role="alert" tabindex="-1" class="bg-red-1 text-negative q-mt-md">{{ error }}</q-banner>
              <action-feedback id="cash-transfer-success" :feedback="currentFeedback?.type === 'success' ? currentFeedback : undefined" :pending="pending" />
              <q-btn class="q-mt-md" type="submit" :label="title" color="primary" :loading="pending" :disable="busy || !state.location" />
            </q-form>
          </q-card-section>
        </q-card>
      </q-dialog>
    </q-card>
  </q-dialog>
</template>
