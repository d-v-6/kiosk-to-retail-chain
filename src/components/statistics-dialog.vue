<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useQuasar, type QTable, type QTableColumn } from 'quasar'
import type { Action } from '../game-core/actions'
import type { GameState } from '../game-core/game-state'
import type { GameConfig } from '../game-core/game-config'
import { periodSummary } from '../game-core/period-summary'
import { formatMoney, sumMoney } from '../game-core/ledger'
import type { FeedbackMap } from './action-feedback'
import JournalTable from './journal-table.vue'
import DemandExplanation from './demand-explanation.vue'
const props=defineProps<{state:GameState;config:GameConfig;busy:boolean;feedback:FeedbackMap;activeArea:string}>()
const emit=defineEmits<{action:[action:Action,message:string]}>()
const visible=defineModel<boolean>({default:false})
const $q=useQuasar()
const productTable=ref<QTable|null>(null)
// Quasar 2.36.0 applies aria attributes to its wrapper; name the native table
// without changing QTable rendering (same accessibility exception as T030).
async function labelProductTable(){await nextTick();productTable.value?.$el.querySelector('table')?.setAttribute('aria-labelledby','statistics-products-title')}
const tab=ref('totals'),scope=ref(props.state.selectedLocationId??''),from=ref(''),to=ref('')
const scopeChosen=ref(false)
watch(()=>props.state.selectedLocationId,id=>{if(!scopeChosen.value)scope.value=id??''})
const options=computed(()=>[{label:'Все точки',value:''},...(props.state.locations??[]).map(location=>({label:location.name??'Ларёк',value:location.id!}))])
const locations=computed(()=>(props.state.locations??[]).filter(location=>!scope.value||location.id===scope.value))
const scopeName=computed(()=>options.value.find(option=>option.value===scope.value)?.label??'Точка недоступна')
const periodError=computed(()=>{
 if([from.value,to.value].some(value=>value!==''&&(!Number.isSafeInteger(Number(value))||Number(value)<0)))return 'Укажите неотрицательные целые дни'
 if(from.value!==''&&to.value!==''&&Number(from.value)>Number(to.value))return 'Конечный день должен быть не меньше начального'
 return ''
})
const start=computed(()=>from.value===''?undefined:Number(from.value)),end=computed(()=>to.value===''?undefined:Number(to.value))
const periodLabel=computed(()=>`С ${from.value||'начала истории'} по ${to.value||`текущий день ${props.state.day}`} включительно`)
const report=computed(()=>{
 try{
  const summaries=locations.value.map(location=>periodSummary(props.state.entries,location.id,start.value,end.value))
  const empty=periodSummary([],null)
  const totals=Object.fromEntries(Object.keys(empty).map(key=>[key,sumMoney(summaries.map(summary=>summary[key as keyof typeof empty]))])) as typeof empty
  const productIds=[...(props.config.retail?.products??[]).map(product=>product.id),null]
  const rows=productIds.flatMap(productId=>{
   const entries=props.state.entries.filter(entry=>locations.value.some(location=>location.id===entry.locationId)&&(productId===null?!entry.productId:entry.productId===productId))
   const rows=entries.filter(entry=>(start.value===undefined||entry.day>=start.value)&&(end.value===undefined||entry.day<=end.value))
   if(productId===null&&!rows.some(entry=>entry.kind==='Продажа'||entry.kind==='Поставка'))return []
   const parts=locations.value.map(location=>periodSummary(entries,location.id,start.value,end.value))
   return [{id:productId??'legacy-tea',name:productId===null?'Чай · прежний учёт':props.config.retail?.products.find(product=>product.id===productId)?.name??productId,sold:rows.filter(entry=>entry.kind==='Продажа').reduce((n,entry)=>n+(entry.quantity??0),0),delivered:rows.filter(entry=>entry.kind==='Поставка').reduce((n,entry)=>n+(entry.quantity??0),0),revenue:sumMoney(parts.map(part=>part.revenue)),cost:sumMoney(parts.map(part=>part.cost)),gross:sumMoney(parts.flatMap(part=>[part.revenue,-part.cost])),supplier:sumMoney(parts.map(part=>part.supplierOut))}]
  })
  return {totals,rows,error:''}
 }catch(error){return {totals:null,rows:[],error:error instanceof Error?error.message:'Не удалось рассчитать итоги'}}
})
const money=(value:number)=>`${formatMoney(value)} ${props.config.retail?.currency??'KRD'}`
const resultRows=computed(()=>report.value.totals?[{label:'Выручка',id:'revenue',value:report.value.totals.revenue},{label:'Себестоимость',id:'cost',value:report.value.totals.cost},{label:'Начислено расходов',id:'accrued',value:report.value.totals.accrued},{label:'Результат периода',id:'profit',value:report.value.totals.profit}]:[])
const cashRows=computed(()=>report.value.totals?[{label:'Поступления',id:'cash-in',value:report.value.totals.cashIn},{label:'Выплаты',id:'cash-out',value:report.value.totals.cashOut},{label:'Изменение кассы',id:'cash-change',value:report.value.totals.cashChange},{label:'Продажи',value:report.value.totals.salesIn},{label:'Оплата поставок',value:report.value.totals.supplierOut},{label:'Оплата расходов',value:report.value.totals.expenseOut},{label:'Пополнение владельцем',value:report.value.totals.ownerIn},{label:'Вывод владельцу',value:report.value.totals.ownerOut},{label:'Улучшение из кассы',value:report.value.totals.upgradeOut},{label:'Открытие из личного счёта',id:'opening-owner',value:report.value.totals.openingOwner}]:[])
const columns:QTableColumn[]=[{name:'name',label:'Товар',field:'name',align:'left'},{name:'sold',label:'Продано, шт.',field:'sold',align:'right'},{name:'revenue',label:'Выручка',field:'revenue',format:money,align:'right'},{name:'cost',label:'Себестоимость',field:'cost',format:money,align:'right'},{name:'gross',label:'Валовой результат товара',field:'gross',format:money,align:'right'},{name:'delivered',label:'Поставлено, шт.',field:'delivered',align:'right'},{name:'supplier',label:'Оплата поставок',field:'supplier',format:money,align:'right'}]
watch([visible,tab,productTable,()=>report.value.rows.length],()=>{void labelProductTable()},{flush:'post'})
function changeScope(value:string):void{scopeChosen.value=true;scope.value=value}
</script>
<template>
 <q-dialog v-model="visible" :maximized="$q.screen.lt.sm || $q.screen.height<600" aria-labelledby="statistics-title" @show="labelProductTable">
  <q-card class="hud-dialog column no-wrap">
   <q-card-section class="row items-center no-wrap col-auto q-py-sm"><h2 id="statistics-title" tabindex="-1" data-autofocus class="text-h6 q-ma-none col">Статистика</h2><q-btn flat label="Закрыть" color="primary" padding="12px 16px" v-close-popup /></q-card-section>
   <q-tabs v-model="tab" class="col-auto" align="justify" active-color="primary" aria-label="Раздел статистики"><q-tab id="statistics-totals-tab" name="totals" label="Итоги" aria-controls="statistics-totals-panel" /><q-tab id="statistics-journal-tab" name="journal" label="Журнал" aria-controls="statistics-journal-panel" /><q-tab id="statistics-forecast-tab" name="forecast" label="Прогноз" aria-controls="statistics-forecast-panel" /></q-tabs><q-separator />
   <q-tab-panels v-model="tab" keep-alive class="col scroll">
    <q-tab-panel id="statistics-totals-panel" name="totals" aria-labelledby="statistics-totals-tab">
     <h3 class="text-h6 q-mt-none">Итоги периода</h3>
     <div class="row q-col-gutter-md"><q-select class="col-12" outlined label="Область итогов" :model-value="scope" :options="options" emit-value map-options :disable="busy" @update:model-value="changeScope" /><q-input class="col-12 col-sm-6" outlined label="Период с дня" v-model="from" type="number" min="0" placeholder="Начало" :aria-invalid="!!periodError||undefined" :aria-describedby="periodError?'statistics-period-error':undefined" /><q-input class="col-12 col-sm-6" outlined label="По день" v-model="to" type="number" min="0" placeholder="Сегодня" :aria-invalid="!!periodError||undefined" :aria-describedby="periodError?'statistics-period-error':undefined" /></div>
     <p class="q-mt-md">{{ scopeName }} · {{ periodLabel }}. Текущий день {{ state.day }} ещё не завершён.</p>
     <q-banner v-if="periodError||report.error" id="statistics-period-error" role="alert" class="bg-red-1 text-negative">{{ periodError||report.error }}. Исправьте данные, чтобы увидеть итоги.</q-banner>
     <template v-else>
      <q-list separator><q-item v-for="row in resultRows" :key="row.id"><q-item-section>{{ row.label }}</q-item-section><q-item-section side><strong :data-testid="row.id" class="text-grey-10">{{ money(row.value) }}</strong></q-item-section></q-item></q-list>
      <p class="text-caption">Результат периода — выручка минус FIFO-себестоимость и начисленные расходы. Оплата старого начисления не уменьшает его повторно; открытие и улучшение здесь не вычитаются.</p>
      <q-separator class="q-my-md" /><h3 class="text-subtitle1 text-weight-bold">Движение денег</h3><q-list separator><q-item v-for="row in cashRows" :key="row.label"><q-item-section>{{ row.label }}</q-item-section><q-item-section side><strong :data-testid="'id' in row?row.id:undefined" class="text-grey-10">{{ money(row.value) }}</strong></q-item-section></q-item></q-list>
      <p class="text-caption">Открытие оплачено владельцем и не входит в изменение кассы. Резервы и неоплаченные начисления не являются денежными выплатами.</p>
      <h3 id="statistics-products-title" class="text-subtitle1 text-weight-bold">Товары за период</h3><q-table ref="productTable" flat bordered virtual-scroll :table-style="{maxHeight:`${Math.max(160,Math.min(440,$q.screen.height*.5))}px`}" :rows="report.rows" :columns="columns" row-key="id" :pagination="{rowsPerPage:0}" :rows-per-page-options="[0]" hide-pagination separator="cell" wrap-cells aria-labelledby="statistics-products-title" no-data-label="За выбранный период операций с товарами нет." />
      <p class="text-caption">Валовой результат товара не включает общие расходы точки. Суммы не зависят от поиска и фильтров журнала.</p>
     </template>
    </q-tab-panel>
    <q-tab-panel id="statistics-journal-panel" name="journal" aria-labelledby="statistics-journal-tab"><p class="text-caption q-mt-none">Поиск, точка, тип и игровой день ниже относятся только к журналу. Итоги по отфильтрованным операциям рассчитываются по всем совпадениям; остатки и цены показаны сейчас.</p><JournalTable embedded :state="state" :config="config" /></q-tab-panel>
    <q-tab-panel id="statistics-forecast-panel" name="forecast" aria-labelledby="statistics-forecast-tab"><template v-if="state.location"><p class="text-caption q-mt-none">Прогноз выбранной точки: {{ state.location.name }}. Период итогов и фильтры журнала на прогноз не влияют.</p><DemandExplanation embedded :state="state" :config="config" :busy="busy" :feedback="feedback" :active-area="activeArea" @action="(action,message)=>emit('action',action,message)" /></template><q-banner v-else class="bg-grey-2">Откройте и выберите точку, чтобы увидеть прогноз.</q-banner></q-tab-panel>
   </q-tab-panels>
  </q-card>
 </q-dialog>
</template>
