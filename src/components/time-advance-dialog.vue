<script setup lang="ts">
import DialogHeader from './dialog-header.vue'
import { computed, nextTick, ref, watch } from 'vue'
import { useQuasar, type QBanner } from 'quasar'
import type { Action } from '../game-core/actions'
import type { GameConfig } from '../game-core/game-config'
import type { GameState } from '../game-core/game-state'
import { buildTimeScaleSelection } from '../game-core/time-scale-selection'
import type { ActionFeedback as Feedback } from './action-feedback'

const props = defineProps<{ state:GameState; config:GameConfig; busy:boolean; feedback?:Feedback; pending?:boolean; saving?:boolean; cancelling?:boolean }>()
const emit = defineEmits<{ action:[action:Action, message:string]; cancel:[] }>()
const visible = defineModel<boolean>({ default:false })
const $q = useQuasar()
const target = ref<number|null>(null)
const localError = ref(''), submitted = ref(false)
const errorSummary = ref<QBanner | null>(null)
const compact = computed(() => $q.screen.lt.sm || $q.screen.height < 600)
const pending = computed(() => Boolean(props.pending))
const currentMinute = computed(() => props.state.minute ?? Math.round(props.state.hour * 60))
const currentAbsolute = computed(() => {
  if (!Number.isSafeInteger(props.state.day) || props.state.day < 0 || !Number.isSafeInteger(currentMinute.value) || currentMinute.value < 0 || currentMinute.value >= 1440) return null
  const value = BigInt(props.state.day) * 1440n + BigInt(currentMinute.value)
  return value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : null
})
const scale = computed(() => {
  try {
    if (currentAbsolute.value === null) throw new Error('Текущее игровое время выходит за допустимый диапазон.')
    const selection = buildTimeScaleSelection(currentAbsolute.value, props.config.timeScaleStepMinutes)
    return { ...selection, error:selection.targets.length ? '' : 'Нет доступных будущих отметок в безопасном диапазоне времени.' }
  } catch (reason) {
    return { targets:[] as number[], targetAbsolute:null, error:reason instanceof Error ? reason.message : 'Не удалось построить шкалу времени.' }
  }
})
const targets = computed(() => scale.value.targets)
const selectedIndex = computed(() => target.value === null ? -1 : targets.value.indexOf(target.value))
const sliderValue = computed(() => Math.max(0, selectedIndex.value))
const lastIndex = computed(() => Math.max(0, targets.value.length - 1))
const feedback = computed(() => submitted.value ? props.feedback : undefined)
const error = computed(() => localError.value || scale.value.error || (feedback.value?.type === 'error' ? feedback.value.message : ''))
const controlsDisabled = computed(() => props.busy || pending.value || targets.value.length === 0)
const targetValid = computed(() => target.value !== null && selectedIndex.value >= 0 && currentAbsolute.value !== null && target.value > currentAbsolute.value)
const dayLabel = (value:number) => `День ${value}`
const clockText = (minute:number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
const targetText = computed(() => target.value === null ? 'Нет доступной отметки' : `${dayLabel(Math.floor(target.value / 1440))}, ${clockText(target.value % 1440)}`)
const durationText = computed(() => {
  if (!targetValid.value || currentAbsolute.value === null || target.value === null) return ''
  const minutes = target.value - currentAbsolute.value
  const hours = Math.floor(minutes / 60), remainder = minutes % 60
  return `через ${hours ? `${hours} ч` : ''}${hours && remainder ? ' ' : ''}${remainder ? `${remainder} мин` : ''}`
})
const confirmLabel = computed(() => `Перемотать время: ${targetText.value}${durationText.value ? `, ${durationText.value}` : ''}`)

function selectIndex(value:number|null):void {
  if (controlsDisabled.value || value === null || !Number.isInteger(value)) return
  const next = targets.value[value]
  if (next === undefined) return
  target.value = next
  localError.value = ''
  submitted.value = false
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
  if (!props.config.retail) { void showError('Перемотка времени недоступна для этой игры.'); return }
  // Recheck the latest saved moment at submission; selecting a mark never advances the game.
  if (!targetValid.value || target.value === null) { void showError(scale.value.error || 'Выберите будущую отметку времени.'); return }
  const absolute = target.value
  localError.value = ''
  submitted.value = true
  emit('action', { type:'advance-to', day:Math.floor(absolute / 1440), minute:absolute % 1440 }, `Время перемотано: ${targetText.value}`)
}
watch(visible, open => {
  if (!open) return
  target.value = scale.value.targetAbsolute
  localError.value = ''
  submitted.value = false
})
watch(scale, selection => {
  if (!visible.value || pending.value) return
  // Keep the absolute selection while it is still future; a live clock cannot leave a stale mark selected.
  if (target.value === null || !selection.targets.includes(target.value)) {
    target.value = selection.targetAbsolute
    localError.value = ''
    submitted.value = false
  }
})
watch(() => props.feedback, async value => {
  if (!visible.value || !submitted.value || value?.type !== 'error') return
  localError.value = ''
  await nextTick()
  ;(errorSummary.value?.$el as HTMLElement | undefined)?.focus()
})
function restoreClockFocus():void { document.getElementById('time-launcher')?.focus({ preventScroll:true }) }
</script>

<template>
  <q-dialog :model-value="visible" :persistent="saving || cancelling" aria-labelledby="time-advance-title" aria-describedby="time-advance-target" @update:model-value="requestVisibility" @hide="restoreClockFocus">
    <q-card class="time-advance-card column no-wrap">
      <DialogHeader title-id="time-advance-title" autofocus :disabled="saving || cancelling" :close-popup="false" @close="cancel">Перемотка времени</DialogHeader>
      <q-card-section class="col scroll q-py-sm">
        <q-form :aria-busy="pending" @submit="submit">
          <q-banner v-if="error" ref="errorSummary" id="time-advance-error" role="alert" tabindex="-1" class="bg-red-1 text-negative q-mb-sm">{{ error }}</q-banner>
          <p v-if="!compact" id="time-advance-help" class="text-caption q-mb-sm">Продажи, поставки и расходы будут учтены.</p>
          <div class="time-advance-slider row q-my-lg">
            <q-slider :model-value="sliderValue" :min="0" :max="lastIndex" :step="1" thumb-size="36px" track-color="transparent" inner-track-color="transparent" selection-color="transparent" thumb-color="primary" color="primary" aria-label="Время перемотки" :label-value="targetText" :aria-describedby="error ? 'time-advance-target time-advance-error' : 'time-advance-target'" :disable="controlsDisabled" @update:model-value="selectIndex" />
          </div>
          <p v-if="pending" role="status" aria-live="polite" class="text-caption q-my-sm">{{ saving ? 'Сохранение результата…' : cancelling ? 'Отмена перемотки…' : 'Перемотка времени… Можно отменить до начала сохранения.' }}</p>
          <q-btn id="time-advance-target" data-testid="time-advance-target" color="primary" type="submit" :aria-label="confirmLabel" padding="12px 16px" class="full-width q-mt-sm" :loading="pending" :disable="busy || pending || !config.retail || !targetValid">
            <span class="column items-center full-width text-center">
              <span data-testid="time-advance-target-time">{{ targetText }}</span>
              <span v-if="durationText" data-testid="time-advance-target-duration">{{ durationText }}</span>
            </span>
          </q-btn>
        </q-form>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<style scoped>
/* Bounded dialog composition keeps the header reachable while the form scrolls. */
.time-advance-card{width:600px;max-width:calc(100vw - 48px)!important;max-height:calc(100dvh - 48px)!important;min-height:0}
.time-advance-card>.scroll{min-height:0;overscroll-behavior:contain}
/* Theme-aware translucent background; opacity would also fade the slider thumb. */
.time-advance-slider{border-radius:14px;padding-inline:12px;background-color:color-mix(in srgb,var(--q-primary) 30%,transparent)}
</style>
