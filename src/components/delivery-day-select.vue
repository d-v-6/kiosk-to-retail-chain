<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { QSelect } from 'quasar'
import type { GameConfig } from '../game-core/game-config'
import type { GameState } from '../game-core/game-state'
import { earliestDeliveryDay } from '../game-core/delivery-date'

const props = withDefaults(defineProps<{
  state:GameState;
  config:GameConfig;
  disable?:boolean;
  dense?:boolean;
  compactHint?:boolean;
  label?:string;
  for?:string;
}>(), { disable:false, dense:true, compactHint:false, label:'День прибытия' })
const selectedDay = defineModel<number | string | null>({ default:null })
const select = ref<QSelect | null>(null)
const loadedCount = ref(30)
const maxDay = Number.MAX_SAFE_INTEGER
const bounds = computed(() => {
  try {
    const earliest = earliestDeliveryDay(props.state.day, props.state.hour, props.config)
    if (!Number.isSafeInteger(earliest) || earliest < 0) throw new Error('Игровая дата выходит за безопасный диапазон')
    return { earliest, error:'' }
  } catch (error) {
    return { earliest:null, error:error instanceof Error ? error.message : 'Нет доступного дня поставки' }
  }
})
const arrivalTime = computed(() => {
  const minute = Math.round(props.config.arrivalHour * 60)
  if (!Number.isFinite(props.config.arrivalHour) || props.config.arrivalHour < 0 || minute >= 1440) return null
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
})
const unavailable = computed(() => bounds.value.error || (arrivalTime.value === null ? 'Некорректное время прибытия' : ''))
const dayLabel = (day:number):string => day === 0 ? 'День 0' : `${day}-й день`
const options = computed(() => {
  const earliest = bounds.value.earliest
  if (earliest === null || unavailable.value) return []
  const count = Math.min(loadedCount.value, maxDay - earliest + 1)
  const days = Array.from({ length:count }, (_, index) => earliest + index)
  // A restored future choice remains readable before its part of the list is loaded.
  if (typeof selectedDay.value === 'number' && Number.isSafeInteger(selectedDay.value) && selectedDay.value > days[days.length - 1]!) days.push(selectedDay.value)
  return days.map(value => ({ value, label:dayLabel(value) }))
})
function dayRule(value:unknown):true|string {
  if (unavailable.value) return unavailable.value
  const earliest = bounds.value.earliest
  return (typeof value === 'number' && Number.isSafeInteger(value) && earliest !== null && value >= earliest) || `Ближайшая поставка: день ${earliest}`
}
function chooseDay(value:unknown):void {
  if (!props.disable && dayRule(value) === true) selectedDay.value = value as number
}
let loading = false
async function loadDays(details:{ to:number; ref:QSelect }):Promise<void> {
  const earliest = bounds.value.earliest
  if (loading || earliest === null || unavailable.value || details.to < Math.min(loadedCount.value, options.value.length) - 1) return
  const remaining = maxDay - earliest + 1
  if (loadedCount.value >= remaining) return
  loading = true
  loadedCount.value = Math.min(loadedCount.value + 30, remaining)
  await nextTick()
  details.ref.refresh()
  loading = false
}
watch(() => bounds.value.earliest, () => { loadedCount.value = 30 })
watch([() => bounds.value.earliest, unavailable, selectedDay], () => {
  const earliest = bounds.value.earliest
  if (earliest === null || unavailable.value) {
    if (selectedDay.value !== null) selectedDay.value = null
    return
  }
  // The same minimum is used by core validation. A live cutoff never leaves an
  // apparently valid selection that the order would immediately reject.
  if (typeof selectedDay.value !== 'number' || !Number.isSafeInteger(selectedDay.value) || selectedDay.value < earliest) selectedDay.value = earliest
}, { immediate:true, flush:'sync' })

defineExpose({
  validate:() => select.value?.validate() ?? false,
  resetValidation:() => select.value?.resetValidation(),
  focus:() => select.value?.focus(),
})
</script>

<template>
  <q-select
    ref="select"
    :for="props.for"
    outlined
    :dense="dense"
    :label="label"
    :model-value="selectedDay"
    :options="options"
    emit-value
    map-options
    :disable="disable || Boolean(unavailable)"
    :rules="[dayRule]"
    reactive-rules
    :error="Boolean(unavailable)"
    :error-message="unavailable"
    :hint="compactHint || arrivalTime === null ? undefined : `Прибытие в ${arrivalTime}`"
    :hide-bottom-space="compactHint"
    no-option-label="Нет доступных дней поставки"
    @update:model-value="chooseDay"
    @virtual-scroll="loadDays"
  />
</template>
