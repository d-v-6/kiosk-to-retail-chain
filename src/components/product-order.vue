<script setup lang="ts">
import DialogHeader from './dialog-header.vue'
import { computed, nextTick, ref, watch } from 'vue'
import { useQuasar, type QBanner, type QSelect, type QTable, type QTableColumn } from 'quasar'
import type { Action } from '../game-core/actions'
import type { GameConfig } from '../game-core/game-config'
import type { GameState } from '../game-core/game-state'
import { available } from '../game-core/game-state'
import { earliestDeliveryDay } from '../game-core/delivery-date'
import { formatMoney, lineTotal, moneyCompare, moneySubtract, sumMoney } from '../game-core/ledger'
import type { ActionFeedback as Feedback } from './action-feedback'
import DeliveryDaySelect from './delivery-day-select.vue'

const props = defineProps<{ state:GameState; config:GameConfig; busy:boolean; feedback?:Feedback; pending?:boolean }>()
const emit = defineEmits<{ action:[action:Action, message:string] }>()
const visible = defineModel<boolean>({ default:false })
const $q = useQuasar()
const productIds = ref<string[]>([])
const quantities = ref<Record<string, number | string | null>>({})
const productSearch = ref('')
const productSelect = ref<QSelect | null>(null)
const table = ref<QTable | null>(null)
// HUD composition exception: a bounded virtual window keeps the full draft
// usable inside a short dialog without growing the page/body.
const tableStyle = computed(() => ({ maxHeight:`${Math.max(160, Math.min(520, $q.screen.height * .5))}px` }))
const arrivalDay = ref<number | string | null>(null)
const localError = ref('')
const errorSummary = ref<QBanner | null>(null)
const submitted = ref(false)
const feedbackAtOpen = ref<Feedback | undefined>()
const dialogHidden = ref(true)
let opener:HTMLElement | null = null
let committed = false
const earliest = computed(() => {
  try { return earliestDeliveryDay(props.state.day, props.state.hour, props.config) } catch { return null }
})
const products = computed(() => props.config.retail?.products ?? [])
const rows = computed(() => productIds.value.flatMap(id => {
  const product = products.value.find(item => item.id === id)
  return product ? [product] : []
}))
const availableProducts = computed(() => products.value.filter(product => !productIds.value.includes(product.id)))
const productOptions = computed(() => {
  const query = productSearch.value.trim().toLocaleLowerCase('ru-RU')
  return availableProducts.value.filter(product => !query || `${product.name} ${product.description}`.toLocaleLowerCase('ru-RU').includes(query))
    .map(product => ({ label:product.name, value:product.id }))
})
const currentFeedback = computed(() => props.feedback === feedbackAtOpen.value ? undefined : props.feedback)
const error = computed(() => localError.value || (currentFeedback.value?.type === 'error' ? currentFeedback.value.message : ''))
const columns:QTableColumn[] = [
  { name:'name', label:'Товар', field:'name', align:'left' },
  { name:'basePrice', label:'Цена за единицу', field:'basePrice', align:'left' },
  { name:'quantity', label:'Количество', field:'id', align:'left' },
  { name:'subtotal', label:'Сумма', field:'id', align:'right' },
  { name:'remove', label:'', field:'id', align:'right' },
]
function money(value:number):string { return `${formatMoney(value)} ${props.config.retail?.currency ?? 'KRD'}` }
function quantityRule(value:unknown):true|string {
  return (value !== '' && value !== null && Number.isSafeInteger(Number(value)) && Number(value) >= 1) || 'Введите целое количество от 1'
}
function dateRule(value:unknown):true|string {
  if (earliest.value === null) return 'Нет доступного дня поставки.'
  return (typeof value === 'number' && Number.isSafeInteger(value) && value >= earliest.value) || `Ближайшая поставка: день ${earliest.value}`
}
function subtotal(productId:string, unitPrice:number):number | null {
  const quantity = quantities.value[productId]
  if (quantityRule(quantity) !== true) return null
  try { return lineTotal(unitPrice, Number(quantity)) } catch { return null }
}
const total = computed(() => {
  try {
    const amounts = rows.value.map(product => subtotal(product.id, product.basePrice))
    if (amounts.some(value => value === null)) return null
    return sumMoney(amounts as number[])
  } catch { return null }
})
const deficit = computed(() => {
  if (total.value === null || moneyCompare(total.value, available(props.state)) <= 0) return 0
  try { return moneySubtract(total.value, available(props.state)) } catch { return null }
})
function filterProducts(value:string, update:(callback:() => void) => void):void { update(() => { productSearch.value = value }) }
async function addProduct(value:unknown):Promise<void> {
  const id = typeof value === 'string' ? value : null
  if (props.busy || !id || productIds.value.includes(id) || !products.value.some(product => product.id === id)) return
  productIds.value.push(id)
  quantities.value[id] = 1
  productSearch.value = ''
  productSelect.value?.updateInputValue('', true)
  localError.value = ''
  await focusQuantity(id)
}
async function focusQuantity(id:string):Promise<void> {
  await nextTick()
  table.value?.scrollTo(productIds.value.indexOf(id), 'center')
  await nextTick()
  const field = document.getElementById(`order-quantity-${id}`)
  field?.scrollIntoView({ block:'nearest', inline:'nearest' })
  field?.focus({ preventScroll:true })
}
async function removeProduct(id:string):Promise<void> {
  if (props.busy) return
  const index = productIds.value.indexOf(id)
  if (index < 0) return
  productIds.value.splice(index, 1)
  delete quantities.value[id]
  localError.value = ''
  await nextTick()
  const nextId = productIds.value[Math.min(index, productIds.value.length - 1)]
  if (nextId) await focusQuantity(nextId)
  else productSelect.value?.focus()
}
function resetDraft():void {
  productIds.value = []
  quantities.value = {}
  productSearch.value = ''
  arrivalDay.value = earliest.value
  localError.value = ''
}
async function restoreFocus():Promise<void> {
  const target = opener
  if (!target || visible.value || !dialogHidden.value || props.busy) return
  await nextTick()
  if (target !== opener || !target.isConnected || visible.value || props.busy || target.hasAttribute('disabled')) return
  // The parent dialog can scroll while the nested form is open. Reveal its
  // opener before restoring focus so keyboard users do not return off-screen.
  target.scrollIntoView({ block:'nearest', inline:'nearest' })
  target.focus({ preventScroll:true })
  opener = null
}
function didHide():void {
  dialogHidden.value = true
  if (committed) { resetDraft(); committed = false }
  void restoreFocus()
}
async function showError(message:string):Promise<void> {
  localError.value = message
  await nextTick()
  ;(errorSummary.value?.$el as HTMLElement | undefined)?.focus()
}
function submit():void {
  if (props.busy || submitted.value) return
  if (!props.state.location) { void showError('Сначала откройте торговую точку.'); return }
  if (!rows.value.length) { void showError('Добавьте хотя бы один товар.'); return }
  const invalidQuantity = rows.value.find(product => quantityRule(quantities.value[product.id]) !== true)
  if (invalidQuantity) { localError.value = 'Введите целое количество от 1'; void focusQuantity(invalidQuantity.id); return }
  if (total.value === null) { void showError('Проверьте количества: сумма заказа выходит за допустимый диапазон.'); return }
  if (dateRule(arrivalDay.value) !== true) { void showError(String(dateRule(arrivalDay.value))); return }
  if (deficit.value === null || deficit.value > 0) { void showError(`Недостаточно доступных денег${deficit.value === null ? '.' : `: не хватает ${money(deficit.value)}.`}`); return }
  localError.value = ''
  feedbackAtOpen.value = props.feedback
  submitted.value = true
  emit('action', { type:'order-products', lines:rows.value.map(product => ({ productId:product.id, quantity:Number(quantities.value[product.id]) })), arrivalDay:Number(arrivalDay.value) }, 'Заказ запланирован, деньги зарезервированы')
}
watch(() => props.state.location?.id, () => { resetDraft(); submitted.value = false; feedbackAtOpen.value = props.feedback }, { immediate:true })
watch(visible, isVisible => {
  if (!isVisible) return
  const active = document.activeElement
  // QBtn can focus its inner focus-helper after a pointer click. Restore the
  // actual button once it is enabled again, rather than that tabindex=-1 child.
  opener = active instanceof HTMLElement ? active.closest<HTMLElement>('button, [role="button"]') ?? active : null
  dialogHidden.value = false
  submitted.value = false
  committed = false
  feedbackAtOpen.value = props.feedback
})
watch(() => props.feedback, async feedback => {
  if (!visible.value || !submitted.value || feedback === feedbackAtOpen.value) return
  if (feedback?.type === 'success') {
    submitted.value = false
    committed = true
    visible.value = false
  } else if (feedback?.type === 'error') {
    submitted.value = false
    localError.value = ''
    await nextTick()
    ;(errorSummary.value?.$el as HTMLElement | undefined)?.focus()
  }
})
watch(() => props.busy, busy => { if (!busy) void restoreFocus() })
async function labelTable():Promise<void> {
  await nextTick()
  // Quasar 2.36 puts ARIA attributes on its wrapper (T030/T032 exception).
  // Name its generated native table without replacing QTable or its virtualization.
  ;(table.value?.$el as HTMLElement | undefined)?.querySelector('table')?.setAttribute('aria-labelledby', 'product-order-title')
}
watch([visible, table, () => rows.value.length, () => props.state.location?.id], () => { void labelTable() }, { flush:'post' })
</script>

<template>
  <q-dialog v-model="visible" :persistent="pending" aria-labelledby="product-order-title" @show="labelTable" @hide="didHide">
    <q-card class="hud-dialog column no-wrap">
      <DialogHeader title-id="product-order-title" title-class="ellipsis" autofocus :disabled="pending">Заказ товаров · {{ state.location?.name }}</DialogHeader>
      <q-card-section class="col scroll">
        <q-form :aria-busy="pending" @submit="submit">
          <q-banner v-if="error" ref="errorSummary" id="order-products-error" role="alert" tabindex="-1" class="bg-red-1 text-negative q-mb-md">{{ error }}</q-banner>
          <q-table class="dialog-data-table" ref="table" flat bordered :virtual-scroll="rows.length > 0" :table-style="tableStyle" :virtual-scroll-item-size="88" :rows="rows" :columns="columns" row-key="id" separator="cell" :pagination="{ rowsPerPage:0 }" :rows-per-page-options="[0]" :hide-bottom="rows.length === 0" hide-pagination no-data-label="Добавьте товары в заказ" aria-labelledby="product-order-title">
            <template #body-cell-name="cell"><q-td :props="cell"><strong>{{ cell.row.name }}</strong></q-td></template>
            <template #body-cell-basePrice="cell"><q-td :props="cell">{{ money(cell.row.basePrice) }}</q-td></template>
            <template #body-cell-quantity="cell"><q-td :props="cell" class="vertical-middle"><q-input :for="`order-quantity-${cell.row.id}`" outlined dense hide-bottom-space v-model="quantities[cell.row.id]" type="number" min="1" step="1" :aria-label="`Количество: ${cell.row.name}`" :rules="[quantityRule]" lazy-rules :disable="busy" :aria-describedby="error ? 'order-products-error' : undefined" @update:model-value="localError = ''" /></q-td></template>
            <template #body-cell-subtotal="cell"><q-td :props="cell">{{ subtotal(cell.row.id, cell.row.basePrice) === null ? 'Проверьте количество' : money(subtotal(cell.row.id, cell.row.basePrice)!) }}</q-td></template>
            <template #body-cell-remove="cell"><q-td :props="cell" auto-width><q-btn flat color="negative" icon="delete" :aria-label="`Удалить: ${cell.row.name}`" padding="12px" :disable="busy" @click="removeProduct(cell.row.id)" /></q-td></template>
            <template #bottom-row>
              <q-tr v-if="availableProducts.length > 0" no-hover :class="{ 'product-order-add-row--separated': rows.length > 0 }"><q-td style="padding:0">
                <!-- QTable cell padding overrides spacing utilities; reset it
                     so the standard inner spacing is equal on all four sides. -->
                <div class="q-pa-md">
                  <q-select ref="productSelect" :model-value="null" outlined dense use-input emit-value map-options :input-debounce="0" :options="productOptions" label="Товар для заказа" no-option-label="Нет товаров для добавления" :disable="busy" @filter="filterProducts" @update:model-value="addProduct" />
                </div>
              </q-td><q-td :colspan="columns.length - 1" /></q-tr>
            </template>
            <template #bottom>
              <div class="full-width row justify-end items-center text-subtitle1">Итого:&nbsp;<strong data-testid="product-order-total">{{ total === null ? 'Проверьте количество' : money(total) }}</strong></div>
            </template>
            <template #no-data>
              <div class="full-width column">
                <q-separator class="q-mb-sm" />
                <div class="row justify-end items-center text-subtitle1">Итого:&nbsp;<strong data-testid="product-order-total">{{ money(0) }}</strong></div>
              </div>
            </template>
          </q-table>
          <DeliveryDaySelect v-model="arrivalDay" class="q-mt-md" :state="state" :config="config" :disable="busy" compact-hint :aria-describedby="error ? 'order-products-error' : undefined" />
          <q-btn class="q-mt-md" color="primary" type="submit" label="Подтвердить заказ" padding="12px 16px" :loading="pending" :disable="busy || !state.location || !rows.length || dateRule(arrivalDay) !== true" />
        </q-form>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<style scoped>
/* Virtual scrolling puts bottom-row in its own tbody, beyond QTable's row separators. */
.product-order-add-row--separated > td {
  border-top-width: 1px;
}
</style>
