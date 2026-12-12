<script setup lang="ts">
import DialogHeader from './dialog-header.vue'
import { computed, nextTick, ref, watch } from 'vue'
import { useQuasar, type QTable, type QTableColumn } from 'quasar'
import type { Action } from '../game-core/actions'
import type { GameConfig } from '../game-core/game-config'
import type { GameState } from '../game-core/game-state'
import { formatMoney, priceWithMarkup } from '../game-core/ledger'
import { forecastAt, initialProductForecast } from '../game-core/demand-adaptation'
import ProductDetail from './product-detail.vue'
import ActionFeedback from './action-feedback.vue'
import type { ActionFeedback as Feedback } from './action-feedback'

const props = defineProps<{ state:GameState; config:GameConfig; busy:boolean; feedback?:Feedback; pending?:boolean; saveMarkup:(action:Extract<Action, { type:'set-markup' }>) => Promise<Feedback>; orderProduct:(action:Extract<Action, { type:'order-products' }>) => Promise<boolean>; orderFeedback?:Feedback; orderPending?:boolean }>()
const emit = defineEmits<{ action:[action:Action, message:string]; order:[]; automation:[] }>()
const visible = defineModel<boolean>({ default:false })
const $q = useQuasar()
const search = ref('')
const stockFilter = ref('all')
const table = ref<QTable | null>(null)
// HUD composition exception: bound Quasar's virtual window to the dialog's
// viewport while short tables retain their natural height.
const tableStyle = computed(() => ({ maxHeight:`${Math.max(160, Math.min(520, $q.screen.height * .5))}px` }))
const detailVisible = ref(false)
const selectedProduct = ref<{ productId:string; locationId:string } | null>(null)
let opener:HTMLElement | null = null
let productOpener:{ element:HTMLElement; locationId:string; productId:string } | null = null
watch(visible, isVisible => {
  if (!isVisible) return
  const active = document.activeElement
  // QBtn can place focus on its inner helper. Retain the actual originating
  // control across the nested order's own focus return and hide transition.
  opener = active instanceof HTMLElement ? active.closest<HTMLElement>('button, [role="button"]') ?? active : null
})
async function restoreFocus():Promise<void> {
  const target = opener
  await nextTick()
  if (!target || target !== opener || visible.value || !target.isConnected || target.hasAttribute('disabled')) return
  opener = null
  const active = document.activeElement
  const dialogs = document.querySelectorAll('[role="dialog"]')
  const topDialog = dialogs.item(dialogs.length - 1)
  // Do not steal focus from a different surface opened while this one hid.
  if (topDialog && !topDialog.contains(target)) return
  if (active === document.body || active === target || (active !== null && target.contains(active))) {
    target.scrollIntoView({ block:'nearest', inline:'nearest' })
    target.focus({ preventScroll:true })
  }
}
const range = computed(() => props.config.retail?.markup ?? { min:0, max:200, initial:30 })
const filterOptions = [{ label:'Все товары', value:'all' }, { label:'В наличии', value:'in-stock' }, { label:'Нет в наличии', value:'out-of-stock' }, { label:'Ожидается поставка', value:'incoming' }]
const rows = computed(() => (props.config.retail?.products ?? []).map(product => {
  const item = props.state.location?.products?.find(p => p.productId === product.id)
  const currentMarkup = item?.currentMarkup ?? range.value.initial
  const futureMarkup = item?.futureMarkup ?? range.value.initial
  const incoming = props.state.location?.orders.filter(order => order.status === 'planned').reduce((total, order) => total + (order.lines?.filter(line => line.productId === product.id).reduce((sum, line) => sum + line.quantity, 0) ?? 0), 0) ?? 0
  const forecast = item ? forecastAt(props.state, props.state.day, initialProductForecast(props.state, props.config, product, item), product.id) : 0
  return { ...product, forecast, stock:item?.lots.reduce((total, lot) => total + lot.quantity, 0) ?? 0, incoming, currentMarkup, futureMarkup, salePrice:priceWithMarkup(product.basePrice, currentMarkup) }
}))
const filteredRows = computed(() => {
  const term = search.value.trim().toLocaleLowerCase('ru')
  return rows.value.filter(row => (!term || `${row.name} ${row.description}`.toLocaleLowerCase('ru').includes(term)) && (stockFilter.value === 'all' || (stockFilter.value === 'in-stock' && row.stock > 0) || (stockFilter.value === 'out-of-stock' && row.stock === 0) || (stockFilter.value === 'incoming' && row.incoming > 0)))
})
const columns:QTableColumn[] = [
  { name:'name', label:'Товар', field:'name', align:'left', sortable:true },
  { name:'stock', label:'В наличии', field:'stock', align:'right', sortable:true },
  { name:'incoming', label:'В пути', field:'incoming', align:'right', sortable:true },
  { name:'demand', label:'Прогноз спроса', field:'forecast', align:'right', format:value => `${Number(value).toFixed(2)} шт./день` },
  { name:'price', label:'Закупка / продажа', field:'salePrice', align:'left' },
  { name:'markup', label:'Наценка', field:'futureMarkup', align:'left' },
]
function money(value:number):string { return `${formatMoney(value)} ${props.config.retail?.currency ?? 'KRD'}` }
function openProduct(productId:string, event:Event):void {
  if (!props.state.location?.id) return
  const target = event.target
  const row = event.currentTarget
  // Keep the table row's semantics and let any future control inside a cell
  // handle its own action without also opening the product card.
  if (target instanceof Element && target.closest('button, a, input, select, textarea, [role="button"]')) return
  if (row instanceof HTMLElement) {
    productOpener = { element:row, locationId:props.state.location.id, productId }
    row.focus({ preventScroll:true })
  }
  selectedProduct.value = { productId, locationId:props.state.location.id }
  detailVisible.value = true
}
async function restoreProductFocus():Promise<void> {
  const source = productOpener
  productOpener = null
  await nextTick()
  if (!source || !visible.value || detailVisible.value) return
  const target = source.element.isConnected && source.locationId === props.state.location?.id && source.element.dataset.productId === source.productId
    ? source.element : document.getElementById('products-search')
  if (!target) return
  const dialogs = document.querySelectorAll('[role="dialog"]')
  const topDialog = dialogs.item(dialogs.length - 1)
  if (topDialog && !topDialog.contains(target)) return
  const active = document.activeElement
  if (active === document.body || active === source.element || active === target || (active !== null && source.element.contains(active))) {
    target.scrollIntoView({ block:'nearest', inline:'nearest' })
    target.focus({ preventScroll:true })
  }
}
function openProductFromKeyboard(productId:string, event:KeyboardEvent):void {
  if (event.key !== 'Enter' && event.key !== ' ') return
  if (event.target !== event.currentTarget || event.repeat) return
  event.preventDefault()
  openProduct(productId, event)
}
function openRelatedDialog(kind:'order'|'automation', event:Event):void {
  // Capture an actual QBtn, not Quasar's inner focus helper, for the nested
  // dialog's built-in refocus when it closes.
  if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus({ preventScroll:true })
  if (kind === 'order') emit('order')
  else emit('automation')
}
watch(() => props.state.location?.id, () => {
  detailVisible.value = false
  search.value = ''
  stockFilter.value = 'all'
})
// Filtering precedes QTable's own sorting and virtual window. Start at the
// first matching row without moving focus out of the search/filter control.
watch([search, stockFilter], async () => {
  await nextTick()
  table.value?.scrollTo(0, 'start')
}, { flush:'post' })
async function labelTable():Promise<void> {
  await nextTick()
  // Quasar 2.36 forwards ARIA attributes to its wrapper, with no native-table
  // attribute prop (T030/T032 exception). Keep its rendering and virtual scroll.
  ;(table.value?.$el as HTMLElement | undefined)?.querySelector('table')?.setAttribute('aria-labelledby', 'products-title')
}
watch([visible, table, () => filteredRows.value.length, () => props.state.location?.id], () => { void labelTable() }, { flush:'post' })
</script>

<template>
  <q-dialog v-model="visible" aria-labelledby="products-title" @show="labelTable" @hide="restoreFocus">
    <q-card class="hud-dialog column no-wrap">
      <DialogHeader title-id="products-title" title-class="ellipsis">Товары · {{ state.location?.name }}</DialogHeader>
      <q-card-section class="col scroll">
        <q-banner v-if="!state.location" class="bg-grey-2 text-grey-9">Сначала откройте торговую точку.</q-banner>
        <template v-else>
          <div class="row q-col-gutter-md items-start q-mb-md">
            <q-input for="products-search" class="col-12 col-sm-6" dense outlined v-model="search" label="Поиск товаров" clearable @clear="search = ''" />
            <q-select class="col-12 col-sm-6" dense outlined v-model="stockFilter" :options="filterOptions" emit-value map-options label="Наличие и поставки" />
          </div>
          <action-feedback id="set-markup-feedback" :feedback="feedback" :pending="pending" />
          <!-- Recreate only Quasar's virtual window across empty results: a
               pending empty-slice animation must not hide the next match.
               QTable itself stays mounted, preserving sorting and filters. -->
          <q-table class="dialog-data-table" ref="table" flat bordered :virtual-scroll="filteredRows.length > 0" :table-style="tableStyle" :virtual-scroll-item-size="56" :rows="filteredRows" :columns="columns" row-key="id" separator="cell" :pagination="{ rowsPerPage:0 }" :rows-per-page-options="[0]" hide-pagination no-data-label="Товары не найдены" aria-labelledby="products-title">
            <template #no-data="{ message, icon }"><q-icon :name="icon" size="24px" class="q-mr-sm" aria-hidden="true" /><span>{{ message }}</span></template>
            <template #body="body">
              <q-tr :key="body.key" :props="body" :data-product-id="body.row.id" class="product-row cursor-pointer" tabindex="0" aria-haspopup="dialog" @click="openProduct(body.row.id, $event)" @keydown="openProductFromKeyboard(body.row.id, $event)">
                <q-td v-for="col in body.cols" :key="col.name" :props="body">
                  <template v-if="col.name === 'price'">{{ money(body.row.basePrice) }} / {{ money(body.row.salePrice) }}</template>
                  <template v-else-if="col.name === 'markup'">Сейчас {{ body.row.currentMarkup }}%<span v-if="body.row.futureMarkup !== body.row.currentMarkup"> · Будущая {{ body.row.futureMarkup }}%</span></template>
                  <template v-else>{{ col.value }}</template>
                </q-td>
              </q-tr>
            </template>
          </q-table>
          <div class="row justify-end q-gutter-sm q-mt-md">
            <q-btn color="primary" icon="sym_r_add_shopping_cart" label="Заказать товары" padding="12px 16px" :disable="busy || !rows.length" aria-haspopup="dialog" @click="openRelatedDialog('order', $event)" />
            <q-btn outline color="primary" icon="sym_r_event_repeat" label="Настроить автозаказ" padding="12px 16px" :disable="busy" aria-haspopup="dialog" @click="openRelatedDialog('automation', $event)" />
          </div>
        </template>
      </q-card-section>
    </q-card>
  </q-dialog>
  <ProductDetail v-if="selectedProduct" v-model="detailVisible" :product-id="selectedProduct.productId" :location-id="selectedProduct.locationId" :state="state" :config="config" :busy="busy" :save-markup="saveMarkup" :order-product="orderProduct" v-bind="orderFeedback ? { orderFeedback } : {}" :order-pending="orderPending" @hide="restoreProductFocus" />
</template>

<style scoped>
/* Accessibility exception: QTable renders the rows; this outline makes the
   additional keyboard action on a whole row visible without changing layout. */
.product-row:focus-visible{outline:2px solid var(--q-primary);outline-offset:-2px}
</style>
