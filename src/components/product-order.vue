<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useQuasar, type QBanner, type QTableColumn } from 'quasar'
import type { Action } from '../game-core/actions'
import type { GameConfig } from '../game-core/game-config'
import type { GameState } from '../game-core/game-state'
import { available } from '../game-core/game-state'
import { earliestDeliveryDay } from '../game-core/delivery-date'
import { lineTotal } from '../game-core/ledger'
import ActionFeedback from './action-feedback.vue'
import type { ActionFeedback as Feedback } from './action-feedback'

const props = defineProps<{ state:GameState; config:GameConfig; busy:boolean; feedback?:Feedback; pending?:boolean }>()
const emit = defineEmits<{ action:[action:Action, message:string] }>()
const visible = defineModel<boolean>({ default:false })
const $q = useQuasar()
const quantities = ref<Record<string, number | string | null>>({})
const arrivalDay = ref<number | string | null>(earliestDeliveryDay(props.state.day, props.state.hour, props.config))
const localError = ref('')
const errorSummary = ref<QBanner | null>(null)
const earliest = computed(() => earliestDeliveryDay(props.state.day, props.state.hour, props.config))
const products = computed(() => props.config.retail?.products ?? [])
const error = computed(() => localError.value || (props.feedback?.type === 'error' ? props.feedback.message : ''))
const columns:QTableColumn[] = [
  { name:'name', label:'Товар', field:'name', align:'left' },
  { name:'basePrice', label:'Цена за единицу', field:'basePrice', align:'right' },
  { name:'quantity', label:'Количество', field:'id', align:'left' },
  { name:'subtotal', label:'Сумма', field:'id', align:'right' },
]
function money(value:number):string {
  return `${(value / (props.config.retail?.minorUnitsPerKrd ?? 1)).toLocaleString('ru-RU', { maximumFractionDigits:6 })} ${props.config.retail?.currency ?? 'KRD'}`
}
function quantityRule(value:unknown):true|string {
  return (value !== '' && value !== null && Number.isSafeInteger(Number(value)) && Number(value) >= 0) || 'Введите целое количество от 0'
}
function dateRule(value:unknown):true|string {
  return (value !== '' && value !== null && Number.isSafeInteger(Number(value)) && Number(value) >= earliest.value) || `Ближайшая поставка: день ${earliest.value}`
}
function subtotal(productId:string, unitPrice:number):number | null {
  const quantity = quantities.value[productId] ?? 0
  if (quantityRule(quantity) !== true) return null
  try { return lineTotal(unitPrice, Number(quantity)) } catch { return null }
}
const total = computed(() => {
  let amount = 0
  for (const product of products.value) {
    const value = subtotal(product.id, product.basePrice)
    if (value === null || !Number.isSafeInteger(amount + value)) return null
    amount += value
  }
  return amount
})
const deficit = computed(() => total.value === null ? 0 : Math.max(0, total.value - available(props.state)))
async function showError(message:string):Promise<void> {
  localError.value = message
  await nextTick()
  ;(errorSummary.value?.$el as HTMLElement | undefined)?.focus()
}
function submit():void {
  if (props.busy) return
  if (!props.state.location) { void showError('Сначала откройте торговую точку.'); return }
  if (total.value === null) { void showError('Проверьте количества: сумма заказа выходит за допустимый диапазон.'); return }
  const lines = products.value.map(product => ({ productId:product.id, quantity:Number(quantities.value[product.id] ?? 0) })).filter(line => line.quantity > 0)
  if (!lines.length) { void showError('Укажите количество хотя бы одного товара.'); return }
  if (dateRule(arrivalDay.value) !== true) { void showError(`Ближайшая поставка: день ${earliest.value}.`); return }
  if (deficit.value > 0) { void showError(`Недостаточно доступных денег: не хватает ${money(deficit.value)}.`); return }
  localError.value = ''
  emit('action', { type:'order-products', lines, arrivalDay:Number(arrivalDay.value) }, 'Заказ запланирован, деньги зарезервированы')
}
watch(() => props.state.location?.id, () => {
  quantities.value = Object.fromEntries(products.value.map(product => [product.id, 0]))
  arrivalDay.value = earliest.value
  localError.value = ''
}, { immediate:true })
watch(products, items => { for (const product of items) quantities.value[product.id] ??= 0 })
watch(() => props.feedback, async feedback => {
  if (feedback?.type === 'error') {
    localError.value = ''
    await nextTick()
    ;(errorSummary.value?.$el as HTMLElement | undefined)?.focus()
  }
})
</script>

<template>
  <q-dialog v-model="visible" :maximized="$q.screen.lt.sm || $q.screen.height < 600" aria-labelledby="product-order-title">
    <q-card class="hud-dialog column no-wrap">
      <q-card-section class="row items-center no-wrap q-py-sm">
        <h2 id="product-order-title" class="text-h6 q-ma-none col">Заказ товаров · {{ state.location?.name }}</h2>
        <q-btn flat label="Закрыть" color="primary" v-close-popup />
      </q-card-section>
      <q-separator />
      <q-card-section class="col scroll">
        <q-form :aria-busy="pending" @submit="submit">
          <q-banner v-if="error" ref="errorSummary" id="order-products-error" role="alert" tabindex="-1" class="bg-red-1 text-negative q-mb-md">{{ error }}</q-banner>
          <p id="product-order-help">Укажите количество нужных товаров. Все строки прибудут вместе; полная сумма будет зарезервирована до поставки.</p>
          <q-table flat bordered :rows="products" :columns="columns" row-key="id" :grid="$q.screen.lt.sm" wrap-cells :pagination="{ rowsPerPage:0 }" :rows-per-page-options="[0]" hide-bottom no-data-label="В каталоге пока нет товаров" aria-labelledby="product-order-title">
            <template #body-cell-name="cell"><q-td :props="cell"><strong>{{ cell.row.name }}</strong><div class="text-caption">{{ cell.row.description }}</div></q-td></template>
            <template #body-cell-basePrice="cell"><q-td :props="cell">{{ money(cell.row.basePrice) }}</q-td></template>
            <template #body-cell-quantity="cell"><q-td :props="cell"><q-input outlined v-model="quantities[cell.row.id]" type="number" min="0" step="1" :label="`Количество: ${cell.row.name}`" :rules="[quantityRule]" lazy-rules :disable="busy" aria-describedby="product-order-help order-products-error" /></q-td></template>
            <template #body-cell-subtotal="cell"><q-td :props="cell">{{ subtotal(cell.row.id, cell.row.basePrice) === null ? 'Проверьте количество' : money(subtotal(cell.row.id, cell.row.basePrice)!) }}</q-td></template>
            <template #item="item">
              <div class="col-12 q-py-sm"><q-card flat bordered><q-card-section>
                <h3 class="text-subtitle1 text-weight-bold q-ma-none">{{ item.row.name }}</h3>
                <p class="text-caption q-mt-xs">{{ item.row.description }}</p>
                <p>Цена за единицу: {{ money(item.row.basePrice) }}</p>
                <q-input outlined v-model="quantities[item.row.id]" type="number" min="0" step="1" :label="`Количество: ${item.row.name}`" :rules="[quantityRule]" lazy-rules :disable="busy" aria-describedby="product-order-help order-products-error" />
                <p class="q-mb-none">Сумма: {{ subtotal(item.row.id, item.row.basePrice) === null ? 'Проверьте количество' : money(subtotal(item.row.id, item.row.basePrice)!) }}</p>
              </q-card-section></q-card></div>
            </template>
          </q-table>
          <q-input class="q-mt-md" outlined v-model="arrivalDay" type="number" :min="earliest" step="1" label="Общий день прибытия" :hint="`Ближайшая поставка: день ${earliest}`" :rules="[dateRule]" reactive-rules lazy-rules :disable="busy" aria-describedby="product-order-help order-products-error" />
          <p>Доступно: <strong>{{ money(available(state)) }}</strong> · Уже в резерве: {{ money(state.location?.reserved ?? 0) }}</p>
          <p class="text-subtitle1">Итого: <strong data-testid="product-order-total">{{ total === null ? 'Проверьте количество' : money(total) }}</strong><span v-if="deficit > 0" class="text-negative"> · Не хватает {{ money(deficit) }}</span></p>
          <q-btn color="primary" type="submit" label="Подтвердить заказ" :loading="pending" :disable="busy || !state.location || !products.length" />
          <action-feedback id="order-products-feedback" :feedback="feedback?.type === 'success' ? feedback : undefined" :pending="pending" />
        </q-form>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>
