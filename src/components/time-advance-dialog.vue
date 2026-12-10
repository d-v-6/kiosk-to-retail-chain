<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useQuasar, type QBanner } from 'quasar'
import type { Action } from '../game-core/actions'
import type { GameConfig } from '../game-core/game-config'
import type { GameState } from '../game-core/game-state'
import ActionFeedback from './action-feedback.vue'
import type { ActionFeedback as Feedback } from './action-feedback'

const props = defineProps<{ state:GameState; config:GameConfig; busy:boolean; feedback?:Feedback; pending?:boolean }>()
const emit = defineEmits<{ action:[action:Action, message:string] }>()
const visible = defineModel<boolean>({ default:false })
const $q = useQuasar()
const days = ref<number | string | null>(1)
const localError = ref('')
const submitted = ref(false)
const errorSummary = ref<QBanner | null>(null)
const pending = computed(() => Boolean(props.pending))
const feedback = computed(() => submitted.value ? props.feedback : undefined)
const error = computed(() => localError.value || (feedback.value?.type === 'error' ? feedback.value.message : ''))
const initialMinute = computed(() => props.config.retail?.time.initialMinute ?? 510)
const targetTime = computed(() => `${String(Math.floor(initialMinute.value / 60)).padStart(2, '0')}:${String(initialMinute.value % 60).padStart(2, '0')}`)

function daysRule(value:unknown):true|string {
  if (value === '' || value === null || !Number.isSafeInteger(Number(value)) || Number(value) < 1) return 'Введите целое количество дней от 1'
  const day = props.state.day + Number(value)
  return (Number.isSafeInteger(day) && Number.isSafeInteger(day * 1440 + initialMinute.value)) || 'Игровая дата выходит за допустимый диапазон'
}
const targetDay = computed(() => daysRule(days.value) === true ? props.state.day + Number(days.value) : null)

async function showError(message:string):Promise<void> {
  localError.value = message
  await nextTick()
  ;(errorSummary.value?.$el as HTMLElement | undefined)?.focus()
}
function submit():void {
  if (props.busy || pending.value) return
  const result = daysRule(days.value)
  if (result !== true) { void showError(result); return }
  if (!props.config.retail) { void showError('Перемотка времени недоступна для этой игры.'); return }
  localError.value = ''
  submitted.value = true
  emit('action', { type:'advance-days', days:Number(days.value) }, `Время перемотано: день ${targetDay.value}, ${targetTime.value}`)
}
watch(visible, open => {
  if (!open) return
  days.value = 1
  localError.value = ''
  submitted.value = false
})
watch(() => props.feedback, async value => {
  if (!visible.value || !submitted.value || value?.type !== 'error') return
  localError.value = ''
  await nextTick()
  ;(errorSummary.value?.$el as HTMLElement | undefined)?.focus()
})
</script>

<template>
  <q-dialog v-model="visible" :persistent="pending" :maximized="$q.screen.lt.sm || $q.screen.height < 600" aria-labelledby="time-advance-title" aria-describedby="time-advance-help">
    <q-card class="column no-wrap">
      <q-card-section>
        <h2 id="time-advance-title" class="text-h6 q-ma-none">Перемотка времени</h2>
      </q-card-section>
      <q-separator />
      <q-card-section class="col scroll">
        <q-form :aria-busy="pending" @submit="submit">
          <q-banner v-if="error" ref="errorSummary" id="time-advance-error" role="alert" tabindex="-1" class="bg-red-1 text-negative q-mb-md">{{ error }}</q-banner>
          <p id="time-advance-help">Все продажи, поставки и расходы за выбранный период будут учтены. Промежуточные события пройдут без анимации.</p>
          <q-input
            v-model="days"
            outlined
            autofocus
            type="number"
            min="1"
            step="1"
            label="Количество дней"
            :rules="[daysRule]"
            lazy-rules
            :disable="busy || pending"
            :aria-describedby="error ? 'time-advance-help time-advance-error' : 'time-advance-help'"
          />
          <p v-if="targetDay !== null" data-testid="time-advance-target">После перемотки: <strong>день {{ targetDay }}, {{ targetTime }}</strong>.</p>
          <action-feedback id="time-advance-feedback" role="status" :feedback="feedback?.type === 'success' ? feedback : undefined" :pending="pending" />
          <div class="row justify-end q-gutter-sm q-mt-md">
            <q-btn flat label="Отмена" color="primary" padding="12px 16px" :disable="pending" v-close-popup />
            <q-btn color="primary" type="submit" label="Подтвердить перемотку" padding="12px 16px" :loading="pending" :disable="busy || pending || !config.retail" />
          </div>
        </q-form>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>
