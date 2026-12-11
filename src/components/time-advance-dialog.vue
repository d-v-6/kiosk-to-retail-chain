<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useQuasar, type QBanner, type QSelect } from 'quasar'
import type { Action } from '../game-core/actions'
import type { GameConfig } from '../game-core/game-config'
import type { GameState } from '../game-core/game-state'
import type { ActionFeedback as Feedback } from './action-feedback'

const props = defineProps<{ state:GameState; config:GameConfig; busy:boolean; feedback?:Feedback; pending?:boolean; saving?:boolean; cancelling?:boolean }>()
const emit = defineEmits<{ action:[action:Action, message:string]; cancel:[] }>()
const visible = defineModel<boolean>({ default:false })
const $q = useQuasar()
const day = ref(0), time = ref('08:30'), loadedDays = ref<number[]>([])
const localError = ref(''), submitted = ref(false)
const errorSummary = ref<QBanner | null>(null)
const compact = computed(() => $q.screen.lt.sm || $q.screen.height < 600)
const pending = computed(() => Boolean(props.pending))
const feedback = computed(() => submitted.value ? props.feedback : undefined)
const error = computed(() => localError.value || (feedback.value?.type === 'error' ? feedback.value.message : ''))
const maxDay = Math.floor(Number.MAX_SAFE_INTEGER / 1440)
const dayLabel = (value:number) => value === 0 ? 'День 0' : `${value}-й день`
const options = computed(() => loadedDays.value.map(value => ({ value, label:dayLabel(value) })))
const minute = computed(() => {
  const match = /^(\d{2}):(\d{2})$/.exec(time.value)
  if (!match) return null
  const hour = Number(match[1]), minute = Number(match[2])
  return hour < 24 && minute < 60 ? hour * 60 + minute : null
})
const currentMinute = computed(() => props.state.minute ?? Math.round(props.state.hour * 60))
const formattedCurrent = computed(() => `${String(Math.floor(currentMinute.value / 60)).padStart(2, '0')}:${String(currentMinute.value % 60).padStart(2, '0')}`)
function timeRule():true|string { return minute.value !== null || 'Укажите время в формате ЧЧ:ММ.' }
function targetRule():true|string {
  if (!Number.isSafeInteger(day.value) || day.value < 0 || minute.value === null) return 'Укажите день и время в формате ЧЧ:ММ.'
  const target = BigInt(day.value) * 1440n + BigInt(minute.value)
  if (target > BigInt(Number.MAX_SAFE_INTEGER)) return 'Игровая дата выходит за допустимый диапазон'
  return target > BigInt(props.state.day) * 1440n + BigInt(currentMinute.value) || 'Выберите день и время позже текущих.'
}
let loadingDays = false
async function loadDays(details:{to:number; ref:QSelect}):Promise<void> {
  if (loadingDays || details.to < loadedDays.value.length - 1) return
  const last = loadedDays.value.at(-1) ?? props.state.day
  if (last >= maxDay) return
  loadingDays = true
  loadedDays.value.push(...Array.from({ length:Math.min(30, maxDay - last) }, (_, index) => last + index + 1))
  await nextTick()
  details.ref.refresh()
  loadingDays = false
}
async function showError(message:string):Promise<void> {
  localError.value = message
  await nextTick()
  ;(errorSummary.value?.$el as HTMLElement | undefined)?.focus()
}
function cancel():void {
  if (props.saving || props.cancelling) return
  if (pending.value) emit('cancel')
  else visible.value = false
}
function requestVisibility(open:boolean):void { if (open) visible.value = true; else cancel() }
function submit():void {
  if (props.busy || pending.value) return
  const result = targetRule()
  if (result !== true) { void showError(result); return }
  if (!props.config.retail) { void showError('Перемотка времени недоступна для этой игры.'); return }
  localError.value = ''
  submitted.value = true
  const label = day.value === 0 ? 'день 0' : dayLabel(day.value)
  emit('action', { type:'advance-to', day:day.value, minute:minute.value! }, `Время перемотано: ${label}, ${time.value}`)
}
watch(visible, open => {
  if (!open) return
  day.value = Math.min(maxDay, props.state.day + 1)
  const initial = props.config.retail?.time.initialMinute ?? 510
  time.value = `${String(Math.floor(initial / 60)).padStart(2, '0')}:${String(initial % 60).padStart(2, '0')}`
  const start = props.state.day
  loadedDays.value = Array.from({ length:Math.min(30, maxDay - start + 1) }, (_, index) => start + index)
  if (start > 0) loadedDays.value.unshift(0)
  localError.value = ''
  submitted.value = false
})
watch([day, time], () => { localError.value = ''; submitted.value = false })
watch(() => props.feedback, async value => {
  if (!visible.value || !submitted.value || value?.type !== 'error') return
  localError.value = ''
  await nextTick()
  ;(errorSummary.value?.$el as HTMLElement | undefined)?.focus()
})
function restoreClockFocus():void { document.getElementById('time-launcher')?.focus({ preventScroll:true }) }
</script>

<template>
  <q-dialog :model-value="visible" :persistent="saving || cancelling" :maximized="compact" aria-labelledby="time-advance-title" aria-describedby="time-advance-help" @update:model-value="requestVisibility" @hide="restoreClockFocus">
    <q-card class="column no-wrap">
      <q-card-section class="col-auto">
        <h2 id="time-advance-title" class="text-h6 q-ma-none" :tabindex="compact ? -1 : undefined" :data-autofocus="compact ? '' : undefined">Перемотка времени</h2>
      </q-card-section>
      <q-separator />
      <q-card-section class="col scroll">
        <q-form :aria-busy="pending" @submit="submit">
          <q-banner v-if="error" ref="errorSummary" id="time-advance-error" role="alert" tabindex="-1" class="bg-red-1 text-negative q-mb-md">{{ error }}</q-banner>
          <p id="time-advance-help">Все продажи, поставки и расходы до выбранного момента будут учтены. Промежуточные события пройдут без анимации.</p>
          <p>Сейчас: {{ dayLabel(state.day) }}, {{ formattedCurrent }}</p>
          <q-select v-model="day" outlined label="Игровой день" :display-value="dayLabel(day)" :options="options" emit-value map-options :autofocus="!compact" :disable="busy || pending" @virtual-scroll="loadDays" />
          <q-input v-model="time" class="q-mt-md" outlined type="time" step="60" label="Время" aria-label="Игровое время, часы и минуты" :rules="[timeRule]" lazy-rules :disable="busy || pending" :aria-describedby="error ? 'time-advance-help time-advance-error' : 'time-advance-help'" />
          <p v-if="minute !== null" data-testid="time-advance-target">После перемотки: <strong>{{ day === 0 ? 'день 0' : dayLabel(day) }}, {{ time }}</strong>.</p>
          <p v-if="pending" role="status" aria-live="polite">{{ saving ? 'Сохранение результата…' : cancelling ? 'Отмена перемотки…' : 'Перемотка времени… Можно отменить до начала сохранения.' }}</p>
          <div class="row justify-end q-gutter-sm q-mt-md">
            <q-btn flat :label="cancelling ? 'Отмена…' : 'Отмена'" color="primary" padding="12px 16px" :disable="saving || cancelling" @click="cancel" />
            <q-btn color="primary" type="submit" label="Подтвердить перемотку" padding="12px 16px" :loading="pending" :disable="busy || pending || !config.retail" />
          </div>
        </q-form>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>
