<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import type { Action } from '../game-core/actions'
import type { GameConfig } from '../game-core/game-config'
import type { GameState } from '../game-core/game-state'
import { available } from '../game-core/game-state'
import { earliestDeliveryDay } from '../game-core/delivery-date'
import { forecastAt, initialProductForecast } from '../game-core/demand-adaptation'
import { formatMoney, lineTotal, priceWithMarkup } from '../game-core/ledger'
import type { ActionFeedback } from './action-feedback'

type MarkupAction = Extract<Action, { type:'set-markup' }>
type OrderAction = Extract<Action, { type:'order-products' }>
const props = defineProps<{
  state:GameState; config:GameConfig; productId:string; locationId:string; busy:boolean;
  saveMarkup:(action:MarkupAction) => Promise<ActionFeedback>;
  orderProduct:(action:OrderAction) => Promise<boolean>;
  orderFeedback?:ActionFeedback; orderPending?:boolean;
}>()
const visible = defineModel<boolean>({ default:false })
const $q = useQuasar()
const compact = computed(() => $q.screen.lt.sm || $q.screen.height < 600)
const location = computed(() => props.state.locations?.find(item => item.id === props.locationId))
const product = computed(() => props.config.retail?.products.find(item => item.id === props.productId))
const setting = computed(() => location.value?.products?.find(item => item.productId === props.productId))
const range = computed(() => props.config.retail?.markup ?? { min:0, max:200, initial:30 })
const currentMarkup = computed(() => setting.value?.currentMarkup ?? range.value.initial)
const draft = ref<number|string|null>('')
const saving = ref(false)
const saveFeedback = ref<ActionFeedback>()
let latestEdit = 0
let editorKey = ''
const currency = computed(() => props.config.retail?.currency ?? 'KRD')
const money = (value:number) => `${formatMoney(value)} ${currency.value}`
const forecast = computed(() => {
  if (!product.value || !setting.value || !location.value) return 0
  const scope = { ...props.state, location:location.value, selectedLocationId:props.locationId }
  return forecastAt(scope, scope.day, initialProductForecast(scope, props.config, product.value, setting.value), props.productId)
})
function markupRule(value:unknown):true|string {
  const number = Number(value)
  return (value !== '' && value !== null && Number.isSafeInteger(number) && number >= range.value.min && number <= range.value.max) || `Целое число от ${range.value.min} до ${range.value.max}`
}
async function editMarkup(value:number|string|null):Promise<void> {
  draft.value = value
  const edit = ++latestEdit
  if (markupRule(value) !== true) { saving.value = false; saveFeedback.value = undefined; return }
  saving.value = true
  saveFeedback.value = undefined
  // Capture identity with the edit. The service serializes commits; the latest
  // edit owns feedback while older completions must never replace its draft.
  const result = await props.saveMarkup({ type:'set-markup', locationId:props.locationId, productId:props.productId, markup:Number(value) })
  if (edit === latestEdit) {
    saveFeedback.value = result
    saving.value = false
    if (result.type === 'success') $q.notify({type:'positive',message:result.message,timeout:2500})
  }
}
function retryMarkup():void { void editMarkup(draft.value) }
watch(() => [visible.value, props.locationId, props.productId] as const, () => {
  if (!visible.value) return
  const key = `${props.locationId}:${props.productId}`
  // Closing a dialog does not cancel a queued commit or discard a failed draft.
  if (editorKey === key && (saving.value || saveFeedback.value?.type === 'error')) return
  editorKey = key
  latestEdit++
  draft.value = setting.value?.futureMarkup ?? range.value.initial
  saveFeedback.value = undefined
  saving.value = false
}, { immediate:true })

const orderVisible = ref(false)
const quantity = ref<number|string|null>(1)
const arrivalDay = ref<number|string|null>(0)
const orderError = ref('')
const submitted = ref(false)
const earliest = computed(() => earliestDeliveryDay(props.state.day, props.state.hour, props.config))
const orderTotal = computed(() => {
  if (!product.value || quantityRule(quantity.value) !== true) return null
  try { return lineTotal(product.value.basePrice, Number(quantity.value)) } catch { return null }
})
const orderMessage = computed(() => orderError.value || (submitted.value && props.orderFeedback?.type === 'error' ? props.orderFeedback.message : ''))
function quantityRule(value:unknown):true|string {
  return (value !== '' && value !== null && Number.isSafeInteger(Number(value)) && Number(value) >= 1) || 'Введите целое количество от 1'
}
function dateRule(value:unknown):true|string {
  return (value !== '' && value !== null && Number.isSafeInteger(Number(value)) && Number(value) >= earliest.value) || `Ближайшая поставка: день ${earliest.value}`
}
function openOrder():void {
  quantity.value = 1
  arrivalDay.value = earliest.value
  orderError.value = ''
  submitted.value = false
  orderVisible.value = true
}
async function submitOrder():Promise<void> {
  if (props.busy || !product.value) return
  orderError.value = ''
  if (quantityRule(quantity.value) !== true || orderTotal.value === null) { orderError.value = 'Проверьте количество и сумму заказа.'; return }
  if (dateRule(arrivalDay.value) !== true) { orderError.value = String(dateRule(arrivalDay.value)); return }
  const scope = { ...props.state, location:location.value ?? null }
  if (orderTotal.value > available(scope)) { orderError.value = 'Недостаточно доступных денег.'; return }
  if (props.state.selectedLocationId !== props.locationId) { orderError.value = 'Выбранная точка изменилась. Откройте карточку товара заново.'; return }
  submitted.value = true
  if (await props.orderProduct({ type:'order-products', lines:[{ productId:props.productId, quantity:Number(quantity.value) }], arrivalDay:Number(arrivalDay.value) })) {
    orderVisible.value = false
  }
}
</script>

<template>
  <q-dialog v-model="visible" :maximized="compact" aria-labelledby="product-detail-title">
    <q-card class="hud-dialog product-detail-card column no-wrap">
      <q-card-section class="row items-center no-wrap q-py-sm col-auto">
        <h2 id="product-detail-title" tabindex="-1" :data-autofocus="compact || undefined" class="text-h6 q-ma-none col ellipsis">{{ product?.name }} · {{ location?.name }}</h2>
        <q-btn flat label="Закрыть" color="primary" class="col-auto" padding="12px 16px" v-close-popup />
      </q-card-section>
      <q-separator />
      <q-card-section class="col scroll">
        <p>{{ product?.description }}</p>
        <q-list separator class="q-mb-md">
          <q-item><q-item-section>Прогноз спроса</q-item-section><q-item-section side>{{ forecast.toFixed(2) }} шт./день</q-item-section></q-item>
          <q-item><q-item-section>Закупочная цена</q-item-section><q-item-section side>{{ money(product?.basePrice ?? 0) }}</q-item-section></q-item>
          <q-item><q-item-section>Действующая продажная цена</q-item-section><q-item-section side>{{ money(priceWithMarkup(product?.basePrice ?? 0, currentMarkup)) }}</q-item-section></q-item>
        </q-list>
        <q-input outlined readonly :model-value="currentMarkup" label="Текущая наценка, %" class="q-mb-md" />
        <q-input outlined :autofocus="!compact" :model-value="draft" @update:model-value="editMarkup" type="number" :min="range.min" :max="range.max" step="1" label="Будущая наценка, %" :rules="[markupRule]" aria-describedby="product-markup-help product-markup-status" />
        <p id="product-markup-help" class="text-caption">Сохраняется автоматически и применяется при ближайшем открытии точки.</p>
        <div id="product-markup-status" :aria-busy="saving" aria-live="polite">
          <p v-if="saving" class="text-grey-7"><q-spinner size="1em" class="q-mr-sm" />Сохранение наценки…</p>
          <q-banner v-else-if="saveFeedback?.type === 'error'" role="alert" class="bg-red-1 text-negative q-mb-md">{{ saveFeedback.message }}<template #action><q-btn flat color="negative" label="Повторить сохранение" @click="retryMarkup" /></template></q-banner>
        </div>
        <div class="row q-gutter-sm">
          <q-btn outline color="primary" label="Восстановить текущую наценку" padding="12px 16px" @click="editMarkup(currentMarkup)" />
          <q-btn color="primary" :label="`Заказать ${product?.name ?? 'товар'}`" padding="12px 16px" :disable="busy" @click="openOrder" />
        </div>
      </q-card-section>
    </q-card>
  </q-dialog>
  <q-dialog v-model="orderVisible" :maximized="compact" :persistent="orderPending" aria-labelledby="single-product-order-title">
    <q-card class="hud-dialog product-detail-card column no-wrap">
      <q-card-section class="row items-center no-wrap q-py-sm col-auto"><h2 id="single-product-order-title" class="text-h6 q-ma-none col ellipsis">Заказ · {{ product?.name }}</h2><q-btn flat color="primary" label="Закрыть" class="col-auto" padding="12px 16px" :disable="orderPending" v-close-popup /></q-card-section>
      <q-separator />
      <q-card-section class="col scroll">
        <q-form :aria-busy="orderPending" @submit="submitOrder">
          <q-banner v-if="orderMessage" role="alert" class="bg-red-1 text-negative q-mb-md">{{ orderMessage }}</q-banner>
          <p>Цена за единицу: {{ money(product?.basePrice ?? 0) }}</p>
          <q-input outlined autofocus v-model="quantity" type="number" min="1" step="1" :label="`Количество: ${product?.name}`" :rules="[quantityRule]" :disable="busy" />
          <q-input outlined v-model="arrivalDay" type="number" :min="earliest" step="1" label="День прибытия" :rules="[dateRule]" :disable="busy" class="q-mt-md" />
          <p class="text-subtitle1">Итого: <strong data-testid="single-product-order-total">{{ orderTotal === null ? 'Проверьте количество' : money(orderTotal) }}</strong></p>
          <q-btn color="primary" type="submit" label="Подтвердить заказ" padding="12px 16px" :loading="orderPending" :disable="busy" />
        </q-form>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<style scoped>
/* Exception: bounded dialog composition; all controls and focus behavior are Quasar. */
.product-detail-card{width:600px}
</style>
