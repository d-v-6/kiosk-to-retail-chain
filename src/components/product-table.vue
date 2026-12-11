<script setup lang="ts">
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
const emit = defineEmits<{ action:[action:Action, message:string]; order:[] }>()
const visible = defineModel<boolean>({ default:false })
const $q = useQuasar()
const search = ref('')
const stockFilter = ref('all')
const table = ref<QTable | null>(null)
// HUD composition exception: bound Quasar's virtual window to the dialog's
// viewport while short tables retain their natural height.
const tableStyle = computed(() => ({ maxHeight:`${Math.max(160, Math.min(520, $q.screen.height * .5))}px`, overscrollBehavior:'contain' as const }))
const detailVisible = ref(false)
const selectedProduct = ref<{ productId:string; locationId:string } | null>(null)
let opener:HTMLElement | null = null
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
function openProduct(productId:string):void {
  if (!props.state.location?.id) return
  selectedProduct.value = { productId, locationId:props.state.location.id }
  detailVisible.value = true
}
watch(() => props.state.location?.id, () => {
  detailVisible.value = false
  search.value = ''
  stockFilter.value = 'all'
})
// Filtering precedes QTable's own sorting and virtual window. Start at the
// first matching row without moving focus out of the search/filter control.
watch([search, stockFilter], () => table.value?.scrollTo(0, 'start'))
async function labelTable():Promise<void> {
  await nextTick()
  // Quasar 2.36 forwards ARIA attributes to its wrapper, with no native-table
  // attribute prop (T030/T032 exception). Keep its rendering and virtual scroll.
  ;(table.value?.$el as HTMLElement | undefined)?.querySelector('table')?.setAttribute('aria-labelledby', 'products-title')
}
watch([visible, table, () => filteredRows.value.length, () => props.state.location?.id], () => { void labelTable() }, { flush:'post' })
</script>

<template>
  <q-dialog v-model="visible" :maximized="$q.screen.lt.sm || $q.screen.height < 600" aria-labelledby="products-title" @show="labelTable" @hide="restoreFocus">
    <q-card class="hud-dialog column no-wrap">
      <q-card-section class="row items-center no-wrap q-py-sm">
        <h2 id="products-title" class="text-h6 q-ma-none col ellipsis">Товары · {{ state.location?.name }}</h2>
        <q-btn flat label="Закрыть" color="primary" v-close-popup />
      </q-card-section>
      <q-separator />
      <q-card-section class="col scroll">
        <q-banner v-if="!state.location" class="bg-grey-2 text-grey-9">Сначала откройте торговую точку.</q-banner>
        <template v-else>
          <div class="row q-col-gutter-md items-start q-mb-md">
            <q-input class="col-12 col-sm-6" outlined v-model="search" label="Поиск товаров" clearable @clear="search = ''" />
            <q-select class="col-12 col-sm-6" outlined v-model="stockFilter" :options="filterOptions" emit-value map-options label="Наличие и поставки" />
          </div>
          <q-btn color="primary" label="Заказать товары" :disable="busy || !rows.length" @click="emit('order')" />
          <p class="q-mt-md">Откройте товар, чтобы изменить будущую наценку или заказать его.</p>
          <action-feedback id="set-markup-feedback" :feedback="feedback" :pending="pending" />
          <q-table ref="table" flat bordered virtual-scroll :table-style="tableStyle" :virtual-scroll-item-size="88" :rows="filteredRows" :columns="columns" row-key="id" wrap-cells separator="cell" :pagination="{ rowsPerPage:0 }" :rows-per-page-options="[0]" hide-pagination no-data-label="Товары не найдены" aria-labelledby="products-title">
            <template #body-cell-name="cell">
              <q-td :props="cell"><q-btn flat no-caps color="primary" :label="cell.row.name" padding="12px 8px" @click="openProduct(cell.row.id)" /><div class="text-caption">{{ cell.row.description }}</div></q-td>
            </template>
            <template #body-cell-price="cell"><q-td :props="cell">{{ money(cell.row.basePrice) }} / {{ money(cell.row.salePrice) }}</q-td></template>
            <template #body-cell-markup="cell"><q-td :props="cell">Сейчас {{ cell.row.currentMarkup }}%<span v-if="cell.row.futureMarkup !== cell.row.currentMarkup"> · Будущая {{ cell.row.futureMarkup }}%</span></q-td></template>
          </q-table>
        </template>
      </q-card-section>
    </q-card>
  </q-dialog>
  <ProductDetail v-if="selectedProduct" v-model="detailVisible" :product-id="selectedProduct.productId" :location-id="selectedProduct.locationId" :state="state" :config="config" :busy="busy" :save-markup="saveMarkup" :order-product="orderProduct" v-bind="orderFeedback ? { orderFeedback } : {}" :order-pending="orderPending" />
</template>
