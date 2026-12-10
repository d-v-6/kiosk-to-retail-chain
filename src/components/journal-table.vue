<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useQuasar, type QTableColumn } from 'quasar'
import type { GameState } from '../game-core/game-state'
import { demoConfig, type GameConfig } from '../game-core/game-config'
import { priceWithMarkup } from '../game-core/ledger'
import { queryJournal } from '../persistence/journal-query'
import { normalizeSearchTerm, matchesSearchTerm } from '../persistence/search-term'
const props=withDefaults(defineProps<{state:GameState;config?:GameConfig}>(),{config:()=>demoConfig}); const search=ref(''), kind=ref(''), day=ref(''), location=ref(''), page=ref(1); const pageSize=10
const definitions=computed(()=>props.config.retail?.products??[])
const products=computed(()=> {const term=normalizeSearchTerm(search.value);return (props.state.locations??[]).filter(loc=>!location.value||loc.id===location.value).flatMap(loc=> {
  const legacy={id:'legacy-tea',location:loc.name??'Ларёк',name:'Чай',stock:loc.lots.reduce((n,l)=>n+l.quantity,0),incoming:loc.orders.filter(order=>order.status==='planned'&&!order.lines).reduce((n,order)=>n+order.quantity,0),purchase:loc.purchasePrice??props.config.purchasePrice,sale:loc.salePrice??props.config.salePrice}
  const retail=definitions.value.map(def=>{const item=loc.products?.find(product=>product.productId===def.id);return {id:def.id,location:loc.name??'Ларёк',name:def.name,stock:item?.lots.reduce((n,lot)=>n+lot.quantity,0)??0,incoming:loc.orders.filter(order=>order.status==='planned').flatMap(order=>order.lines??[]).filter(line=>line.productId===def.id).reduce((n,line)=>n+line.quantity,0),purchase:def.basePrice,sale:priceWithMarkup(def.basePrice,item?.currentMarkup??props.config.retail!.markup.initial)}})
  return [legacy,...retail].filter(item=>matchesSearchTerm(term,[item.name,item.location,'ларёк']))
 })})
const result=computed(()=>queryJournal(props.state.entries,{locationId:location.value,search:search.value,kind:kind.value,...(day.value!==''?{day:Number(day.value)}:{}),page:page.value,pageSize},definitions.value))
function money(value:number):string {return `${(value/(props.config.retail?.minorUnitsPerKrd??1)).toLocaleString('ru-RU',{maximumFractionDigits:6})} ${props.config.retail?.currency??'KRD'}`}
function productName(entry:{product?:string;productId?:string;kind:string}):string {return definitions.value.find(product=>product.id===(entry.productId??entry.product))?.name??entry.product??((entry.kind==='Продажа'||entry.kind==='Поставка')?'Чай':'—')}
watch([search,kind,day,location],()=>{page.value=1})
const announcement=ref(''), pageLabel=ref<HTMLElement|null>(null)
let announceTimer:ReturnType<typeof setTimeout>|undefined
watch([search,kind,day,location,page],()=>{
  clearTimeout(announceTimer)
  announceTimer=setTimeout(()=>{announcement.value=result.value.count ? `Найдено ${result.value.count} операций. Страница ${page.value} из ${Math.max(1,Math.ceil(result.value.count/pageSize))}` : 'Операций не найдено'},250)
})
onBeforeUnmount(()=>clearTimeout(announceTimer))
async function requestPage(request: {pagination: {page:number}}) {
  const initiator = document.activeElement as HTMLButtonElement | null
  page.value = request.pagination.page
  await nextTick()
  const active = document.activeElement
  // A fast keyboard user may already have moved to another control while
  // QTable updates. Only recover focus that the disabled initiator lost.
  if (initiator?.disabled && (active === document.body || active === initiator || (active !== null && initiator.contains(active)))) pageLabel.value?.focus({preventScroll:true})
}
const pagination = computed({
  get: () => ({page:page.value,rowsPerPage:pageSize,rowsNumber:result.value.count,sortBy:null,descending:false}),
  set: (value: {page:number}) => { page.value = value.page },
})
const visible = defineModel<boolean>({default:false})
const $q = useQuasar()
const locationOptions = computed(() => [{label:'Все точки',value:''},...(props.state.locations??[]).map(loc=>({label:loc.name,value:loc.id}))])
const kindOptions = ['Все','Продажа','Поставка','Пополнение','Вывод','Открытие','Улучшение','Начисление','Оплата расхода'].map(label=>({label,value:label==='Все'?'':label}))
const columns: QTableColumn[] = [
  {name:'day',label:'День',field:'day',align:'left'},
  {name:'location',label:'Точка',field:entry=>props.state.locations?.find(loc=>loc.id===entry.locationId)?.name??'Ларёк',align:'left'},
  {name:'kind',label:'Операция',field:'kind',align:'left'},
  {name:'amount',label:'Сумма',field:'amount',format:value=>money(value),align:'left'},
  {name:'cash',label:'Деньги',field:'cashDelta',format:value=>`${value>0?'+':''}${money(value)}`,align:'left'},
  {name:'product',label:'Товар',field:productName,align:'left'},
  {name:'stock',label:'Изменение остатка',field:'stockDelta',format:value=>value>0?`+${value}`:String(value),align:'left'},
  {name:'detail',label:'Детали',field:'detail',align:'left',classes:'evidence-cell'},
]
</script>
<template>
  <q-dialog v-model="visible" :maximized="$q.screen.lt.sm || $q.screen.height < 600" aria-labelledby="journal-dialog-title"><q-card class="hud-dialog column no-wrap"><q-card-section class="row items-center no-wrap q-py-sm"><h2 id="journal-dialog-title" class="text-h6 q-ma-none col">Журнал</h2><q-btn flat label="Закрыть" color="primary" v-close-popup /></q-card-section><q-separator />
    <q-card-section class="col scroll"><section data-testid="operation-journal"><h2 class="text-h6 q-mt-none">Товары</h2><div class="row q-col-gutter-md"><q-input class="col-12 col-sm-6" outlined label="Поиск товара" v-model="search" placeholder="Название товара или операции" /><q-select class="col-12 col-sm-6" outlined label="Точка" v-model="location" :options="locationOptions" emit-value map-options /><q-select class="col-12 col-sm-6" outlined label="Тип операции" v-model="kind" :options="kindOptions" emit-value map-options /><q-input class="col-12 col-sm-6" outlined label="Игровой день" v-model="day" type="number" min="0" placeholder="Все дни" /></div>
      <template v-if="products.length"><p v-for="item in products" :key="`${item.location}:${item.id}`" class="q-mt-md" data-testid="inventory-row">{{ item.location }} · {{ item.name }} · Остаток {{ item.stock }} · В пути {{ item.incoming }} · Закупка {{ money(item.purchase) }} · Продажа {{ money(item.sale) }}</p></template><p v-else class="q-mt-md">Товаров не найдено.</p>
      <h2 id="journal-title" class="text-h6">Журнал операций</h2><span class="sr-only" aria-live="polite" aria-atomic="true">{{ announcement }}</span><p data-testid="filtered-totals">Найдено: {{ result.count }} · Деньги: {{ money(result.totals.cash) }} · Товар: {{ result.totals.stock }}</p>
      <q-table flat bordered :rows="result.rows" :columns="columns" row-key="id" v-model:pagination="pagination" :rows-per-page-options="[pageSize]" @request="requestPage" wrap-cells aria-labelledby="journal-title" class="evidence-table" table-class="journal-content" no-data-label="Операций не найдено.">
        <template #pagination="scope"><q-btn flat label="Назад" color="primary" :disable="scope.isFirstPage" @click="scope.prevPage" /><span ref="pageLabel" tabindex="-1" class="q-mx-sm">Страница {{ page }}</span><q-btn flat label="Вперёд" color="primary" :disable="scope.isLastPage" @click="scope.nextPage" /></template>
      </q-table>
    </section></q-card-section>
  </q-card></q-dialog>
</template>
