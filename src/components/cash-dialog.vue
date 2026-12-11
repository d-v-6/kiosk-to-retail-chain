<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useQuasar, type QBanner } from 'quasar'
import type { Action } from '../game-core/actions'
import type { GameConfig } from '../game-core/game-config'
import { available, type GameState } from '../game-core/game-state'
import { formatMoney, moneyCompare, parseMoneyInput } from '../game-core/ledger'
import ActionFeedback from './action-feedback.vue'
import type { ActionFeedback as Feedback } from './action-feedback'

const props = defineProps<{ state:GameState; config:GameConfig; busy:boolean; feedback?:Feedback; pending?:boolean }>()
const emit = defineEmits<{ action:[action:Action, message:string] }>()
const visible = defineModel<boolean>({ default:false })
const $q = useQuasar()
const transferVisible = ref(false)
const transferHidden = ref(true)
let transferOpener:HTMLElement | null = null
const direction = ref<'in' | 'out'>('in')
const drafts = ref<Record<'in' | 'out', string | number | null>>({ in:'400', out:'400' })
const submitted = ref(false)
const localError = ref('')
const feedbackAtOpen = ref<Feedback | undefined>()
const errorSummary = ref<QBanner | null>(null)
const compact = computed(() => $q.screen.lt.sm || $q.screen.height < 600)
const limit = computed(() => direction.value === 'in' ? props.state.owner : available(props.state))
const title = computed(() => direction.value === 'in' ? 'Пополнить кассу' : 'Забрать себе')
const currentFeedback = computed(() => props.feedback === feedbackAtOpen.value ? undefined : props.feedback)
const error = computed(() => localError.value || (currentFeedback.value?.type === 'error' ? currentFeedback.value.message : ''))
function money(value:number):string {
  return `${formatMoney(value)} ${props.config.retail?.currency ?? 'KRD'}`
}
function amountRule(value:unknown):true|string {
  try {
    const amount = parseMoneyInput(String(value ?? ''))
    if (moneyCompare(amount, 0) <= 0) return 'Введите положительную сумму'
    return moneyCompare(amount, limit.value) <= 0 || `Доступно для перевода: ${money(limit.value)}`
  } catch (error) { return error instanceof Error ? error.message : 'Проверьте сумму перевода' }
}
function openTransfer(nextDirection:'in' | 'out'):void {
  if (props.busy || !props.state.location) return
  transferOpener = document.getElementById(nextDirection === 'in' ? 'cash-deposit' : 'cash-withdraw')
  transferHidden.value = false
  direction.value = nextDirection
  localError.value = ''
  submitted.value = false
  feedbackAtOpen.value = props.feedback
  transferVisible.value = true
}
async function restoreTransferFocus():Promise<void> {
  const opener = transferOpener
  if (!opener || !visible.value || transferVisible.value || !transferHidden.value || props.busy) return
  await nextTick()
  if (opener !== transferOpener || !opener.isConnected || !visible.value || transferVisible.value || props.busy || opener.hasAttribute('disabled')) return
  opener.focus({ preventScroll:true })
  transferOpener = null
}
function transferDidHide():void {
  transferHidden.value = true
  void restoreTransferFocus()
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
  submitted.value = true
  emit('action', { type:'transfer', amount:parseMoneyInput(String(drafts.value[direction.value] ?? '')), direction:direction.value }, direction.value === 'in' ? 'Касса пополнена' : 'Деньги переведены владельцу')
}
watch(() => props.feedback, async feedback => {
  if (!visible.value || !transferVisible.value || feedback === feedbackAtOpen.value) return
  if (submitted.value && feedback?.type === 'success') {
    submitted.value = false
    transferVisible.value = false
    return
  }
  if (feedback?.type !== 'error') return
  submitted.value = false
  localError.value = ''
  await nextTick()
  if (visible.value && transferVisible.value) (errorSummary.value?.$el as HTMLElement | undefined)?.focus()
})
watch(() => props.state.location?.id, () => {
  transferVisible.value = false
  drafts.value = { in:'400', out:'400' }
  submitted.value = false
  localError.value = ''
  feedbackAtOpen.value = props.feedback
})
watch(visible, isVisible => { if (!isVisible) transferVisible.value = false })
watch(() => props.busy, busy => { if (!busy) void restoreTransferFocus() })
</script>

<template>
  <q-dialog v-model="visible" :maximized="compact" aria-labelledby="cash-dialog-title">
    <q-card class="column no-wrap" :class="{ 'cash-card-intrinsic':!compact }">
      <q-card-section class="row items-center no-wrap q-py-sm col-auto">
        <h2 id="cash-dialog-title" class="text-h6 q-ma-none col ellipsis">Касса · {{ state.location?.name ?? 'Точка не открыта' }}</h2>
        <q-btn flat label="Закрыть" color="primary" padding="12px 16px" class="col-auto" v-close-popup />
      </q-card-section>
      <q-separator />
      <q-card-section class="col scroll">
        <template v-if="state.location">
          <q-list bordered separator>
            <q-item><q-item-section>Доступно</q-item-section><q-item-section side class="text-grey-10" data-testid="cash-dialog-available">{{ money(available(state)) }}</q-item-section></q-item>
            <q-item><q-item-section>Зарезервировано</q-item-section><q-item-section side class="text-grey-10" data-testid="cash-dialog-reserved">{{ money(state.location.reserved) }}</q-item-section></q-item>
            <q-item class="text-weight-bold"><q-item-section>Итого</q-item-section><q-item-section side class="text-grey-10 text-weight-bold" data-testid="cash-dialog-total">{{ money(state.location.cash) }}</q-item-section></q-item>
          </q-list>
          <action-feedback v-if="!transferVisible" id="cash-feedback" :feedback="feedback?.type === 'error' ? feedback : undefined" />
        </template>
        <q-banner v-else class="bg-grey-2">Сначала откройте торговую точку.</q-banner>
      </q-card-section>
      <q-card-actions v-if="state.location" class="row no-wrap q-gutter-x-sm q-pa-md col-auto">
        <q-btn id="cash-deposit" class="col" label="Пополнить кассу" color="primary" padding="12px 8px" :disable="busy" @click="openTransfer('in')" />
        <q-btn id="cash-withdraw" class="col" label="Забрать себе" outline color="primary" padding="12px 8px" :disable="busy" @click="openTransfer('out')" />
      </q-card-actions>
      <q-dialog v-model="transferVisible" :maximized="compact" :persistent="pending" aria-labelledby="cash-transfer-title" @hide="transferDidHide">
        <q-card class="column no-wrap" :class="{ 'cash-card-intrinsic':!compact }">
          <q-card-section class="row items-center no-wrap q-py-sm col-auto">
            <h2 id="cash-transfer-title" class="text-h6 q-ma-none col">{{ title }}</h2>
            <q-btn flat label="Отмена" color="primary" padding="12px 16px" :disable="pending" v-close-popup />
          </q-card-section>
          <q-separator />
          <q-card-section class="col scroll">
            <q-form :aria-busy="pending" @submit="submit">
              <p id="cash-transfer-help">{{ direction === 'in' ? 'Перевод с личного счёта в кассу выбранной точки.' : 'Перевод доступных денег из кассы на личный счёт.' }}</p>
              <q-input for="transfer-amount" v-model="drafts[direction]" outlined autofocus type="text" inputmode="decimal" label="Сумма перевода" :rules="[amountRule]" lazy-rules :disable="busy" :aria-invalid="error ? true : undefined" :aria-describedby="error ? 'cash-transfer-help transfer-feedback' : 'cash-transfer-help'" @update:model-value="localError = ''" />
              <q-banner v-if="error" id="transfer-feedback" ref="errorSummary" role="alert" tabindex="-1" class="bg-red-1 text-negative q-mt-md">{{ error }}</q-banner>
              <q-btn class="q-mt-md full-width" type="submit" :label="title" color="primary" padding="12px 16px" :loading="pending" :disable="busy || !state.location" />
            </q-form>
          </q-card-section>
        </q-card>
      </q-dialog>
    </q-card>
  </q-dialog>
</template>

<style scoped>
/* HUD composition exception: Quasar has no utility for an intrinsic dialog width. */
.cash-card-intrinsic{width:max-content;min-width:min(360px,calc(100vw - 48px));max-width:calc(100vw - 48px)}
</style>
