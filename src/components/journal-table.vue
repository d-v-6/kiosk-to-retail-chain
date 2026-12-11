<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { QDialog, useQuasar, type QTable, type QTableColumn } from 'quasar'
import type { GameState } from '../game-core/game-state'
import { demoConfig, type GameConfig } from '../game-core/game-config'
import { formatMoney, priceWithMarkup } from '../game-core/ledger'
import { queryJournal } from '../persistence/journal-query'
import { normalizeSearchTerm, matchesSearchTerm } from '../persistence/search-term'
const props=withDefaults(defineProps<{state:GameState;config?:GameConfig;embedded?:boolean}>(),{config:()=>demoConfig}); const search=ref(''), kind=ref(''), day=ref(''), location=ref('')
const table=ref<QTable|null>(null)
const inventoryTable=ref<QTable|null>(null)
const definitions=computed(()=>props.config.retail?.products??[])
const products=computed(()=> {const term=normalizeSearchTerm(search.value);return (props.state.locations??[]).filter(loc=>!location.value||loc.id===location.value).flatMap(loc=> {
  const legacy={id:`${loc.id}:legacy-tea`,location:loc.name??'Ларёк',name:'Чай',stock:loc.lots.reduce((n,l)=>n+l.quantity,0),incoming:loc.orders.filter(order=>order.status==='planned'&&!order.lines).reduce((n,order)=>n+order.quantity,0),purchase:loc.purchasePrice??props.config.purchasePrice,sale:loc.salePrice??props.config.salePrice}
  const retail=definitions.value.map(def=>{const item=loc.products?.find(product=>product.productId===def.id);return {id:`${loc.id}:${def.id}`,location:loc.name??'Ларёк',name:def.name,stock:item?.lots.reduce((n,lot)=>n+lot.quantity,0)??0,incoming:loc.orders.filter(order=>order.status==='planned').flatMap(order=>order.lines??[]).filter(line=>line.productId===def.id).reduce((n,line)=>n+line.quantity,0),purchase:def.basePrice,sale:priceWithMarkup(def.basePrice,item?.currentMarkup??props.config.retail!.markup.initial)}})
  return [legacy,...retail].filter(item=>matchesSearchTerm(term,[item.name,item.location,'ларёк']))
 })})
// Request the complete matching set. QTable virtualizes only its DOM window;
// queryJournal still calculates count and exact totals from every match.
const result=computed(()=>queryJournal(props.state.entries,{locationId:location.value,search:search.value,kind:kind.value,...(day.value!==''?{day:Number(day.value)}:{}),page:1,pageSize:Math.max(1,props.state.entries.length)},definitions.value))
function money(value:number):string {return `${formatMoney(value)} ${props.config.retail?.currency??'KRD'}`}
const totalsErrors=computed(()=>{
 const labels={cash:'Изменение денег',stock:'Изменение количества',amount:'Сумма значений операций'}
 return Object.entries(result.value.totalsErrors??{}).map(([key,message])=>`${labels[key as keyof typeof labels]}: ${message}.`)
})
async function labelTables():Promise<void> {
  await nextTick()
  // Quasar 2.36 puts ARIA attributes on its wrapper. Keep its rendering and
  // virtual scroll, and name only the generated native tables (T030 exception).
  for (const [component,title] of [[table.value,'journal-title'],[inventoryTable.value,'journal-inventory-title']] as const) {
    (component?.$el as HTMLElement|undefined)?.querySelector('table')?.setAttribute('aria-labelledby',title)
  }
}
function productName(entry:{product?:string;productId?:string;kind:string}):string {return definitions.value.find(product=>product.id===(entry.productId??entry.product))?.name??entry.product??((entry.kind==='Продажа'||entry.kind==='Поставка')?'Чай':'—')}
const announcement=ref('')
let announceTimer:ReturnType<typeof setTimeout>|undefined
watch([search,kind,day,location],()=>{
  clearTimeout(announceTimer)
  announceTimer=setTimeout(()=>{announcement.value=result.value.count ? `Найдено ${result.value.count} операций` : 'Операций не найдено'},250)
})
watch([search,kind,day,location],async()=>{
  // Let QTable receive the filtered rows and reset its virtual-size cache
  // before scrolling. A pre-render request can be replaced by its old slice.
  await nextTick()
  table.value?.scrollTo(0,'start')
  inventoryTable.value?.scrollTo(0,'start')
},{flush:'post'})
onBeforeUnmount(()=>clearTimeout(announceTimer))
const visible = defineModel<boolean>({default:false})
watch([visible,table,inventoryTable,()=>result.value.count,()=>products.value.length],()=>{void labelTables()},{flush:'post'})
const $q = useQuasar()
// HUD composition exception: cap Quasar's scroll windows, not the matching
// data set, so long history and inventories stay inside the dialog viewport.
const tableStyle=computed(()=>({maxHeight:`${Math.max(160,Math.min(520,$q.screen.height*.5))}px`,overscrollBehavior:'contain' as const}))
const inventoryColumns:QTableColumn[]=[{name:'inventory',label:'Остатки и цены по точкам',field:'name',align:'left'}]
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
  <component :is="embedded ? 'div' : QDialog" v-model="visible" :maximized="$q.screen.lt.sm || $q.screen.height < 600" :aria-labelledby="embedded ? undefined : 'journal-dialog-title'" @show="labelTables"><q-card flat :class="embedded ? '' : 'hud-dialog column no-wrap'"><q-card-section v-if="!embedded" class="row items-center no-wrap q-py-sm"><h2 id="journal-dialog-title" class="text-h6 q-ma-none col">Журнал</h2><q-btn flat label="Закрыть" color="primary" v-close-popup /></q-card-section><q-separator v-if="!embedded" />
    <q-card-section :class="embedded ? 'q-pa-none' : 'col scroll'"><section data-testid="operation-journal"><h2 id="journal-inventory-title" class="text-h6 q-mt-none">Остатки и цены товаров</h2><div class="row q-col-gutter-md"><q-input class="col-12 col-sm-6" outlined label="Поиск товара" v-model="search" placeholder="Название товара или операции" /><q-select class="col-12 col-sm-6" outlined label="Точка" v-model="location" :options="locationOptions" emit-value map-options /><q-select class="col-12 col-sm-6" outlined label="Тип операции" v-model="kind" :options="kindOptions" emit-value map-options /><q-input class="col-12 col-sm-6" outlined label="Игровой день" v-model="day" type="number" min="0" placeholder="Все дни" /></div>
      <q-table ref="inventoryTable" flat bordered virtual-scroll :table-style="tableStyle" class="q-mt-md" :rows="products" :columns="inventoryColumns" row-key="id" wrap-cells separator="cell" :pagination="{rowsPerPage:0}" :rows-per-page-options="[0]" hide-pagination aria-label="Остатки и цены товаров" no-data-label="Товаров не найдено."><template #body-cell-inventory="cell"><q-td :props="cell"><span data-testid="inventory-row">{{ cell.row.location }} · {{ cell.row.name }} · Остаток {{ cell.row.stock }} · В пути {{ cell.row.incoming }} · Закупка {{ money(cell.row.purchase) }} · Продажа {{ money(cell.row.sale) }}</span></q-td></template></q-table>
      <h2 id="journal-title" class="text-h6">Журнал операций</h2><span class="sr-only" aria-live="polite" aria-atomic="true">{{ announcement }}</span><q-banner v-if="totalsErrors.length" role="alert" class="bg-red-1 text-negative q-mb-md" data-testid="journal-totals-error">Некоторые итоги по отфильтрованным операциям недоступны для точного отображения. {{ totalsErrors.join(' ') }} Строки журнала и фильтры доступны.</q-banner><p data-testid="filtered-totals">Найдено: {{ result.count }} · Деньги: {{ result.totals.cash===null?'Недоступно':money(result.totals.cash) }} · Товар: {{ result.totals.stock===null?'Недоступно':result.totals.stock }}</p>
      <q-table ref="table" flat bordered virtual-scroll :table-style="tableStyle" :rows="result.rows" :columns="columns" row-key="id" :pagination="{rowsPerPage:0}" :rows-per-page-options="[0]" hide-pagination separator="cell" wrap-cells aria-labelledby="journal-title" class="evidence-table" table-class="journal-content" no-data-label="Операций не найдено." />
    </section></q-card-section>
  </q-card></component>
</template>
