<script setup lang="ts">
import DialogHeader from './dialog-header.vue'
import { computed, nextTick, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import type { Action } from '../game-core/actions'
import type { GameConfig } from '../game-core/game-config'
import type { GameState } from '../game-core/game-state'
import { available } from '../game-core/game-state'
import { earliestDeliveryDay } from '../game-core/delivery-date'
import { forecastAt, initialProductForecast } from '../game-core/demand-adaptation'
import { formatMoney, lineTotal, priceWithMarkup } from '../game-core/ledger'
import type { ActionFeedback } from './action-feedback'
import DeliveryDaySelect from './delivery-day-select.vue'

type MarkupAction = Extract<Action, { type:'set-markup' }>
type OrderAction = Extract<Action, { type:'order-products' }>
const props = defineProps<{
  state:GameState; config:GameConfig; productId:string; locationId:string; busy:boolean;
  saveMarkup:(action:MarkupAction) => Promise<ActionFeedback>;
  orderProduct:(action:OrderAction) => Promise<boolean>;
  orderFeedback?:ActionFeedback; orderPending?:boolean;
}>()
const visible = defineModel<boolean>({ default:false })
const emit = defineEmits<{ hide:[] }>()
const $q = useQuasar()
const compact = computed(() => $q.screen.lt.sm || $q.screen.height < 600)
const location = computed(() => props.state.locations?.find(item => item.id === props.locationId))
const product = computed(() => props.config.retail?.products.find(item => item.id === props.productId))
const setting = computed(() => location.value?.products?.find(item => item.productId === props.productId))
const range = computed(() => props.config.retail?.markup ?? { min:0, max:200, initial:30 })
const currentMarkup = computed(() => setting.value?.currentMarkup ?? range.value.initial)
const stock = computed(() => setting.value?.lots.reduce((total, lot) => total + lot.quantity, 0) ?? 0)
const incoming = computed(() => location.value?.orders.filter(order => order.status === 'planned').reduce((total, order) => total + (order.lines?.filter(line => line.productId === props.productId).reduce((sum, line) => sum + line.quantity, 0) ?? 0), 0) ?? 0)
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
const orderHidden = ref(true)
let orderOpener:HTMLElement | null = null
const quantity = ref<number|string|null>(1)
const arrivalDay = ref<number|string|null>(0)
const orderError = ref('')
const submitted = ref(false)
const earliest = computed(() => {
  try { return earliestDeliveryDay(props.state.day, props.state.hour, props.config) } catch { return null }
})
const orderTotal = computed(() => {
  if (!product.value || quantityRule(quantity.value) !== true) return null
  try { return lineTotal(product.value.basePrice, Number(quantity.value)) } catch { return null }
})
const orderMessage = computed(() => orderError.value || (submitted.value && props.orderFeedback?.type === 'error' ? props.orderFeedback.message : ''))
function quantityRule(value:unknown):true|string {
  return (value !== '' && value !== null && Number.isSafeInteger(Number(value)) && Number(value) >= 1) || 'Введите целое количество от 1'
}
function dateRule(value:unknown):true|string {
  if (earliest.value === null) return 'Нет доступного дня поставки.'
  return (typeof value === 'number' && Number.isSafeInteger(value) && value >= earliest.value) || `Ближайшая поставка: день ${earliest.value}`
}
function openOrder():void {
  if (props.busy) return
  const active = document.activeElement
  orderOpener = active instanceof HTMLElement ? active.closest<HTMLElement>('button, [role="button"]') ?? active : null
  orderHidden.value = false
  quantity.value = 1
  arrivalDay.value = earliest.value
  orderError.value = ''
  submitted.value = false
  orderVisible.value = true
}
async function restoreOrderFocus():Promise<void> {
  const target = orderOpener
  if (!target || !visible.value || orderVisible.value || !orderHidden.value || props.busy) return
  await nextTick()
  if (target !== orderOpener || !target.isConnected || !visible.value || orderVisible.value || props.busy || target.hasAttribute('disabled')) return
  const parentDialog = target.closest('.q-dialog')
  const focusedDialog = document.activeElement instanceof HTMLElement ? document.activeElement.closest('.q-dialog') : null
  if (focusedDialog && focusedDialog !== parentDialog) return
  target.scrollIntoView({ block:'nearest', inline:'nearest' })
  target.focus({ preventScroll:true })
  orderOpener = null
}
function orderDidHide():void { orderHidden.value = true; void restoreOrderFocus() }
watch(() => props.busy, busy => { if (!busy) void restoreOrderFocus() })
watch(visible, isVisible => { if (!isVisible) orderVisible.value = false })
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
  <q-dialog v-model="visible" aria-labelledby="product-detail-title" @hide="emit('hide')">
    <q-card class="hud-dialog product-detail-card column no-wrap">
      <DialogHeader title-id="product-detail-title" title-class="ellipsis" :autofocus="compact">{{ product?.name }} · {{ location?.name }}</DialogHeader>
      <q-card-section class="col scroll">
        <p>{{ product?.description }}</p>
        <q-list bordered separator class="q-mb-md">
          <q-item><q-item-section>Прогноз спроса</q-item-section><q-item-section side>{{ forecast.toFixed(2) }} шт./день</q-item-section></q-item>
          <q-item><q-item-section>Закупочная цена</q-item-section><q-item-section side>{{ money(product?.basePrice ?? 0) }}</q-item-section></q-item>
          <q-item><q-item-section>Действующая продажная цена</q-item-section><q-item-section side>{{ money(priceWithMarkup(product?.basePrice ?? 0, currentMarkup)) }}</q-item-section></q-item>
          <q-item><q-item-section>В наличии</q-item-section><q-item-section side>{{ stock }}</q-item-section></q-item>
          <q-item><q-item-section>В поставке</q-item-section><q-item-section side>{{ incoming }}</q-item-section></q-item>
        </q-list>
        <div class="row q-col-gutter-md">
          <div class="col-12 col-sm-6"><q-input outlined readonly hide-bottom-space :model-value="currentMarkup" label="Текущая наценка, %" /></div>
          <div class="col-12 col-sm-6">
            <q-input outlined hide-bottom-space :autofocus="!compact" :model-value="draft" @update:model-value="editMarkup" type="number" :min="range.min" :max="range.max" step="1" label="Будущая наценка, %" :rules="[markupRule]" aria-describedby="product-markup-status">
              <template #append><q-btn flat round color="primary" icon="sym_r_history" padding="12px" aria-label="Восстановить текущую наценку" @click="editMarkup(currentMarkup)"><q-tooltip>Восстановить текущую наценку</q-tooltip></q-btn></template>
            </q-input>
          </div>
        </div>
        <div id="product-markup-status" :aria-busy="saving" aria-live="polite">
          <p v-if="saving" class="text-grey-7"><q-spinner size="1em" class="q-mr-sm" />Сохранение наценки…</p>
          <q-banner v-else-if="saveFeedback?.type === 'error'" role="alert" class="bg-red-1 text-negative q-mb-md">{{ saveFeedback.message }}<template #action><q-btn flat color="negative" label="Повторить сохранение" @click="retryMarkup" /></template></q-banner>
        </div>
        <div class="row q-mt-md">
          <q-btn outline color="primary" label="Заказать товар" padding="12px 16px" :disable="busy" @click="openOrder" />
        </div>
      </q-card-section>
    </q-card>
  </q-dialog>
  <q-dialog v-model="orderVisible" :persistent="orderPending" aria-labelledby="single-product-order-title" @hide="orderDidHide">
    <q-card class="hud-dialog product-detail-card column no-wrap">
      <DialogHeader title-id="single-product-order-title" title-class="ellipsis" :disabled="orderPending">Заказ · {{ product?.name }}</DialogHeader>
      <q-card-section class="col scroll">
        <q-form :aria-busy="orderPending" @submit="submitOrder">
          <q-banner v-if="orderMessage" role="alert" class="bg-red-1 text-negative q-mb-md">{{ orderMessage }}</q-banner>
          <p>Цена за единицу: {{ money(product?.basePrice ?? 0) }}</p>
          <q-input outlined autofocus hide-bottom-space v-model="quantity" type="number" min="1" step="1" :label="`Количество: ${product?.name}`" :rules="[quantityRule]" :disable="busy" />
          <DeliveryDaySelect v-model="arrivalDay" :state="state" :config="config" :disable="busy" compact-hint class="q-mt-md" />
          <q-btn class="q-mt-md" color="primary" type="submit" padding="12px 16px" :loading="orderPending" :disable="busy || dateRule(arrivalDay) !== true">
            <span>Подтвердить заказ<template v-if="orderTotal !== null"> (<span data-testid="single-product-order-total">{{ money(orderTotal) }}</span>)</template></span>
          </q-btn>
        </q-form>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<style scoped>
/* Exception: bounded dialog composition; all controls and focus behavior are Quasar. */
.product-detail-card{width:600px}
</style>
