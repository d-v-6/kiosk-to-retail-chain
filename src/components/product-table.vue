<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useQuasar, type QTableColumn } from 'quasar'
import type { Action } from '../game-core/actions'
import type { GameConfig } from '../game-core/game-config'
import type { GameState } from '../game-core/game-state'
import { priceWithMarkup } from '../game-core/ledger'
import ActionFeedback from './action-feedback.vue'
import type { ActionFeedback as Feedback } from './action-feedback'

const props = defineProps<{ state:GameState; config:GameConfig; busy:boolean; feedback?:Feedback; pending?:boolean }>()
const emit = defineEmits<{ action:[action:Action, message:string]; order:[] }>()
const visible = defineModel<boolean>({ default:false })
const $q = useQuasar()
const search = ref('')
const stockFilter = ref('all')
const drafts = ref<Record<string, number | string | null>>({})
const savedMarkups = new Map<string, number>()
const range = computed(() => props.config.retail?.markup ?? { min:0, max:200, initial:30 })
const filterOptions = [{ label:'Все товары', value:'all' }, { label:'В наличии', value:'in-stock' }, { label:'Нет в наличии', value:'out-of-stock' }, { label:'Ожидается поставка', value:'incoming' }]
const rows = computed(() => (props.config.retail?.products ?? []).map(product => {
  const item = props.state.location?.products?.find(p => p.productId === product.id)
  const currentMarkup = item?.currentMarkup ?? range.value.initial
  const futureMarkup = item?.futureMarkup ?? range.value.initial
  const incoming = props.state.location?.orders.filter(order => order.status === 'planned').reduce((total, order) => total + (order.lines?.filter(line => line.productId === product.id).reduce((sum, line) => sum + line.quantity, 0) ?? 0), 0) ?? 0
  return { ...product, stock:item?.lots.reduce((total, lot) => total + lot.quantity, 0) ?? 0, incoming, currentMarkup, futureMarkup, salePrice:priceWithMarkup(product.basePrice, currentMarkup) }
}))
const filteredRows = computed(() => {
  const term = search.value.trim().toLocaleLowerCase('ru')
  return rows.value.filter(row => (!term || `${row.name} ${row.description}`.toLocaleLowerCase('ru').includes(term)) && (stockFilter.value === 'all' || (stockFilter.value === 'in-stock' && row.stock > 0) || (stockFilter.value === 'out-of-stock' && row.stock === 0) || (stockFilter.value === 'incoming' && row.incoming > 0)))
})
const columns:QTableColumn[] = [
  { name:'name', label:'Товар', field:'name', align:'left', sortable:true },
  { name:'stock', label:'В наличии', field:'stock', align:'right', sortable:true },
  { name:'incoming', label:'В пути', field:'incoming', align:'right', sortable:true },
  { name:'demand', label:'Базовый спрос', field:'demand', align:'right', format:value => `${Math.round(Number(value) * 100)}%` },
  { name:'price', label:'Закупка / продажа', field:'salePrice', align:'left' },
  { name:'markup', label:'Наценка', field:'futureMarkup', align:'left' },
]
function money(value:number):string {
  return `${(value / (props.config.retail?.minorUnitsPerKrd ?? 1)).toLocaleString('ru-RU', { maximumFractionDigits:6 })} ${props.config.retail?.currency ?? 'KRD'}`
}
function markupRule(value:unknown):true|string {
  const number = Number(value)
  return (value !== '' && value !== null && Number.isSafeInteger(number) && number >= range.value.min && number <= range.value.max) || `Целое число от ${range.value.min} до ${range.value.max}`
}
function saveMarkup(productId:string):void {
  if (props.busy || markupRule(drafts.value[productId]) !== true) return
  emit('action', { type:'set-markup', productId, markup:Number(drafts.value[productId]) }, 'Наценка сохранена и применится при ближайшем открытии')
}
watch(() => props.state.location?.id, () => {
  drafts.value = {}
  savedMarkups.clear()
  search.value = ''
  stockFilter.value = 'all'
}, { immediate:true })
watch(rows, items => {
  for (const item of items) {
    const saved = savedMarkups.get(item.id)
    // A background tick must not overwrite an unfinished edit.
    if (drafts.value[item.id] === undefined || drafts.value[item.id] === saved) drafts.value[item.id] = item.futureMarkup
    savedMarkups.set(item.id, item.futureMarkup)
  }
}, { immediate:true })
</script>

<template>
  <q-dialog v-model="visible" :maximized="$q.screen.lt.sm || $q.screen.height < 600" aria-labelledby="products-title">
    <q-card class="hud-dialog column no-wrap">
      <q-card-section class="row items-center no-wrap q-py-sm">
        <h2 id="products-title" class="text-h6 q-ma-none col">Товары · {{ state.location?.name }}</h2>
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
          <p id="markup-help" class="q-mt-md">Текущая наценка действует сейчас. Сохранённая наценка применяется при ближайшем открытии, в том числе для отсутствующих товаров.</p>
          <action-feedback id="set-markup-feedback" :feedback="feedback" :pending="pending" />
          <q-table flat bordered :rows="filteredRows" :columns="columns" row-key="id" :grid="$q.screen.lt.md" wrap-cells :pagination="{ rowsPerPage:10 }" :rows-per-page-options="[5, 10, 20, 0]" no-data-label="Товары не найдены" rows-per-page-label="Товаров на странице" aria-labelledby="products-title">
            <template #body-cell-name="cell">
              <q-td :props="cell"><strong>{{ cell.row.name }}</strong><div class="text-caption">{{ cell.row.description }}</div></q-td>
            </template>
            <template #body-cell-price="cell"><q-td :props="cell">{{ money(cell.row.basePrice) }} / {{ money(cell.row.salePrice) }}</q-td></template>
            <template #body-cell-markup="cell">
              <q-td :props="cell">
                <p class="q-mt-none q-mb-sm">Сейчас {{ cell.row.currentMarkup }}% · Сохранено {{ cell.row.futureMarkup }}%</p>
                <q-form :aria-busy="pending" @submit="saveMarkup(cell.row.id)">
                  <q-input outlined v-model="drafts[cell.row.id]" type="number" :min="range.min" :max="range.max" step="1" :label="`Наценка: ${cell.row.name}, %`" :rules="[markupRule]" lazy-rules :disable="busy" aria-describedby="markup-help set-markup-feedback" />
                  <q-btn outline color="primary" type="submit" :label="`Сохранить наценку: ${cell.row.name}`" :disable="busy" />
                </q-form>
              </q-td>
            </template>
            <template #item="item">
              <div class="col-12 q-py-sm">
                <q-card flat bordered>
                  <q-card-section>
                    <h3 class="text-subtitle1 text-weight-bold q-ma-none">{{ item.row.name }}</h3>
                    <p class="text-caption q-mt-xs">{{ item.row.description }}</p>
                    <q-list dense>
                      <q-item><q-item-section>В наличии</q-item-section><q-item-section side>{{ item.row.stock }}</q-item-section></q-item>
                      <q-item><q-item-section>В пути</q-item-section><q-item-section side>{{ item.row.incoming }}</q-item-section></q-item>
                      <q-item><q-item-section>Базовый спрос</q-item-section><q-item-section side>{{ Math.round(item.row.demand * 100) }}%</q-item-section></q-item>
                      <q-item><q-item-section>Закупка / продажа</q-item-section><q-item-section side>{{ money(item.row.basePrice) }} / {{ money(item.row.salePrice) }}</q-item-section></q-item>
                    </q-list>
                    <p>Сейчас {{ item.row.currentMarkup }}% · Сохранено {{ item.row.futureMarkup }}%</p>
                    <q-form :aria-busy="pending" @submit="saveMarkup(item.row.id)">
                      <q-input outlined v-model="drafts[item.row.id]" type="number" :min="range.min" :max="range.max" step="1" :label="`Наценка: ${item.row.name}, %`" :rules="[markupRule]" lazy-rules :disable="busy" aria-describedby="markup-help set-markup-feedback" />
                      <q-btn outline color="primary" type="submit" :label="`Сохранить наценку: ${item.row.name}`" :disable="busy" />
                    </q-form>
                  </q-card-section>
                </q-card>
              </div>
            </template>
          </q-table>
        </template>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>
