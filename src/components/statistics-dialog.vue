<script setup lang="ts">
import DialogHeader from './dialog-header.vue'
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
// Quasar names its wrapper; preserve its native rendering and name the table.
async function labelProductTable(){await nextTick();productTable.value?.$el.querySelector('table')?.setAttribute('aria-labelledby','statistics-products-title')}
const tab=ref('totals'),scope=ref(props.state.selectedLocationId??'')
const period=ref<'all'|'today'|'yesterday'|'custom'>('all')
const from=ref<number|null>(null),to=ref<number|null>(null)
const scopeChosen=ref(false)
const operationsFilter=ref<'all'|'active'>('active')
const operationsOptions=[{label:'Все',value:'all'},{label:'Только с операциями',value:'active'}]
const visibleColumns=ref(['name','sold','revenue','gross'])
watch(()=>props.state.selectedLocationId,id=>{if(!scopeChosen.value)scope.value=id??''})
const options=computed(()=>[{label:'Все точки',value:''},...(props.state.locations??[]).map(location=>({label:location.name??'Ларёк',value:location.id!}))])
const locations=computed(()=>(props.state.locations??[]).filter(location=>!scope.value||location.id===scope.value))
const periodOptions=[{label:'Сегодня',value:'today'},{label:'Вчера',value:'yesterday'},{label:'Всё время',value:'all'},{label:'Выбрать дни',value:'custom'}]
const dayOptions=computed(()=>Array.from({length:props.state.entries.reduce((last,entry)=>Math.max(last,entry.day),Math.max(0,props.state.day))+1},(_,day)=>({label:`День ${day}`,value:day})))
function changePeriod(value:typeof period.value){period.value=value;if(value==='custom'){from.value??=0;to.value??=props.state.day}}
const start=computed(()=>period.value==='today'?props.state.day:period.value==='yesterday'?Math.max(0,props.state.day-1):period.value==='custom'?from.value??undefined:undefined)
const end=computed(()=>period.value==='today'?props.state.day:period.value==='yesterday'?props.state.day-1:period.value==='custom'?to.value??undefined:undefined)
const periodError=computed(()=>{
 if(period.value==='yesterday'&&props.state.day===0)return 'Предыдущего игрового дня ещё нет'
 if(period.value==='custom'&&(from.value===null||to.value===null))return 'Выберите начальный и конечный дни'
 if(start.value!==undefined&&end.value!==undefined&&start.value>end.value)return 'Конечный день должен быть не меньше начального'
 return ''
})
const report=computed(()=>{
 try{
  const summaries=locations.value.map(location=>periodSummary(props.state.entries,location.id,start.value,end.value))
  const empty=periodSummary([],null)
  const totals=Object.fromEntries(Object.keys(empty).map(key=>[key,sumMoney(summaries.map(summary=>summary[key as keyof typeof empty]))])) as typeof empty
  const productIds=[...(props.config.retail?.products??[]).map(product=>product.id),null]
  const rows=productIds.flatMap(productId=>{
   const entries=props.state.entries.filter(entry=>locations.value.some(location=>location.id===entry.locationId)&&(productId===null?!entry.productId:entry.productId===productId))
   const selected=entries.filter(entry=>(start.value===undefined||entry.day>=start.value)&&(end.value===undefined||entry.day<=end.value))
   if(productId===null&&!selected.some(entry=>entry.kind==='Продажа'||entry.kind==='Поставка'))return []
   const parts=locations.value.map(location=>periodSummary(entries,location.id,start.value,end.value))
   return [{id:productId??'legacy-tea',name:productId===null?'Чай · прежний учёт':props.config.retail?.products.find(product=>product.id===productId)?.name??productId,hasOperations:selected.length>0,sold:selected.filter(entry=>entry.kind==='Продажа').reduce((n,entry)=>n+(entry.quantity??0),0),delivered:selected.filter(entry=>entry.kind==='Поставка').reduce((n,entry)=>n+(entry.quantity??0),0),revenue:sumMoney(parts.map(part=>part.revenue)),cost:sumMoney(parts.map(part=>part.cost)),gross:sumMoney(parts.flatMap(part=>[part.revenue,-part.cost])),supplier:sumMoney(parts.map(part=>part.supplierOut))}]
  })
  return {totals,rows,error:''}
 }catch(error){return {totals:null,rows:[],error:error instanceof Error?error.message:'Не удалось рассчитать итоги'}}
})
const productRows=computed(()=>report.value.rows.filter(row=>operationsFilter.value==='all'||row.hasOperations))
const productsEmptyLabel=computed(()=>operationsFilter.value==='active'?'За выбранный период операций с товарами нет.':'Товаров для выбранной точки нет.')
const money=(value:number)=>`${formatMoney(value)} ${props.config.retail?.currency??'KRD'}`
const signedMoney=(value:number)=>`${value>0?'+':''}${money(value)}`
const resultRows=computed(()=>report.value.totals?[{label:'Результат работы',id:'profit',value:report.value.totals.profit},{label:'Выручка',id:'revenue',value:report.value.totals.revenue},{label:'Себестоимость',id:'cost',value:report.value.totals.cost},{label:'Расходы',id:'accrued',value:report.value.totals.accrued}]:[])
const cashGroups=computed(()=>report.value.totals?[
 {label:'Поступления',id:'cash-in',value:report.value.totals.cashIn,rows:[{label:'Продажи',value:report.value.totals.salesIn},{label:'Пополнение владельцем',value:report.value.totals.ownerIn}]},
 {label:'Выплаты',id:'cash-out',value:report.value.totals.cashOut,rows:[{label:'Оплата поставок',value:report.value.totals.supplierOut},{label:'Оплата расходов',value:report.value.totals.expenseOut},{label:'Вывод владельцу',value:report.value.totals.ownerOut},{label:'Улучшение из кассы',value:report.value.totals.upgradeOut}]},
]:[])
const columns:QTableColumn[]=[{name:'name',label:'Товар',field:'name',align:'left',required:true},{name:'sold',label:'Продано, шт.',field:'sold',align:'right'},{name:'revenue',label:'Выручка',field:'revenue',format:money,align:'right'},{name:'cost',label:'Себестоимость',field:'cost',format:money,align:'right'},{name:'gross',label:'Валовая прибыль',field:'gross',format:money,align:'right'},{name:'delivered',label:'Поставлено, шт.',field:'delivered',align:'right'},{name:'supplier',label:'Оплата поставок',field:'supplier',format:money,align:'right'}]
const columnOptions=columns.filter(column=>!column.required).map(column=>({label:column.label,value:column.name}))
watch([visible,tab,productTable,()=>productRows.value.length],()=>{void labelProductTable()},{flush:'post'})
function changeScope(value:string):void{scopeChosen.value=true;scope.value=value}
</script>
<template>
 <q-dialog v-model="visible" aria-labelledby="statistics-title" @show="labelProductTable">
  <q-card class="hud-dialog column no-wrap">
   <DialogHeader title-id="statistics-title" autofocus>Статистика</DialogHeader>
   <q-tabs v-model="tab" class="col-auto" align="justify" active-color="primary" aria-label="Раздел статистики"><q-tab id="statistics-totals-tab" name="totals" label="Итоги" aria-controls="statistics-totals-panel" /><q-tab id="statistics-journal-tab" name="journal" label="Журнал" aria-controls="statistics-journal-panel" /><q-tab id="statistics-forecast-tab" name="forecast" label="Прогноз" aria-controls="statistics-forecast-panel" /></q-tabs><q-separator />
   <q-tab-panels v-model="tab" keep-alive class="col scroll">
    <q-tab-panel id="statistics-totals-panel" name="totals" aria-labelledby="statistics-totals-tab">
     <div class="row q-col-gutter-md">
      <q-select class="col-12 col-sm-6" outlined dense hide-bottom-space label="Точка" :model-value="scope" :options="options" emit-value map-options :disable="busy" @update:model-value="changeScope" />
      <q-select class="col-12 col-sm-6" outlined dense hide-bottom-space label="Период" :model-value="period" :options="periodOptions" emit-value map-options @update:model-value="changePeriod" />
      <template v-if="period==='custom'">
       <q-select class="col-12 col-sm-6" outlined dense hide-bottom-space label="С дня" v-model="from" :options="dayOptions" emit-value map-options :aria-invalid="!!periodError||undefined" :aria-describedby="periodError?'statistics-period-error':undefined" />
       <q-select class="col-12 col-sm-6" outlined dense hide-bottom-space label="По день" v-model="to" :options="dayOptions" emit-value map-options :aria-invalid="!!periodError||undefined" :aria-describedby="periodError?'statistics-period-error':undefined" />
      </template>
     </div>
     <q-banner v-if="periodError||report.error" id="statistics-period-error" role="alert" class="bg-red-1 text-negative q-mt-md">{{ periodError||report.error }}. Исправьте данные, чтобы увидеть итоги.</q-banner>
     <template v-else>
      <div class="row q-col-gutter-md q-mt-none">
       <div v-for="row in resultRows" :key="row.id" class="col-12 col-sm-6 col-md-3"><q-card flat bordered class="q-pa-sm full-height"><div class="text-body2 text-grey-7">{{ row.label }}</div><div :data-testid="row.id" class="text-body1 text-weight-medium" :class="row.id==='profit'?(row.value<0?'text-negative':row.value>0?'text-green-9':''):''">{{ money(row.value) }}</div></q-card></div>
      </div>
      <q-card flat bordered class="q-mt-md" role="region" aria-labelledby="statistics-cash-title">
       <q-card-section class="row items-center q-py-sm"><h3 id="statistics-cash-title" class="text-subtitle1 text-weight-medium q-ma-none col">Изменение кассы</h3><span data-testid="cash-change" class="text-body1 text-weight-medium text-grey-10 col-auto q-ml-sm">{{ signedMoney(report.totals!.cashChange) }}</span></q-card-section>
       <q-separator />
       <q-card-section class="q-pa-md">
        <div class="row q-col-gutter-md">
         <div v-for="group in cashGroups" :key="group.id" class="col-12 col-sm-6">
          <q-list>
           <q-item dense class="q-px-none text-weight-medium"><q-item-section>{{ group.label }}</q-item-section><q-item-section side><span :data-testid="group.id" class="text-grey-10">{{ money(group.value) }}</span></q-item-section></q-item>
           <q-item v-for="row in group.rows" :key="row.label" dense class="q-px-none"><q-item-section>{{ row.label }}</q-item-section><q-item-section side>{{ money(row.value) }}</q-item-section></q-item>
          </q-list>
         </div>
        </div>
       </q-card-section>
      </q-card>
      <q-table class="dialog-data-table q-mt-md" ref="productTable" title="Товары за период" flat bordered virtual-scroll :table-style="{maxHeight:`${Math.max(160,Math.min(440,$q.screen.height*.5))}px`}" :rows="productRows" :columns="columns" :visible-columns="visibleColumns" row-key="id" :pagination="{rowsPerPage:0}" :rows-per-page-options="[0]" hide-pagination separator="cell" aria-labelledby="statistics-products-title" :no-data-label="productsEmptyLabel">
       <template #top>
        <div class="full-width">
         <h3 id="statistics-products-title" class="text-subtitle1 text-weight-medium q-ma-none">Товары за период</h3>
         <div class="text-caption text-grey-7">Валовая прибыль — до общих расходов точки</div>
         <div class="row q-col-gutter-md q-mt-none">
          <q-select class="col-12 col-sm-6" label="Показывать товары" outlined dense hide-bottom-space v-model="operationsFilter" :options="operationsOptions" emit-value map-options />
          <q-select class="col-12 col-sm-6" label="Колонки товаров" outlined dense hide-bottom-space multiple v-model="visibleColumns" :options="columnOptions" emit-value map-options display-value="Выбрать колонки" />
         </div>
        </div>
       </template>
      </q-table>
      <q-card flat bordered class="q-mt-md" role="region" aria-labelledby="statistics-formula-title"><q-card-section class="q-py-sm"><h3 id="statistics-formula-title" class="text-subtitle1 text-weight-medium q-ma-none">Как считаются суммы</h3></q-card-section><q-separator /><q-card-section class="text-body2"><p>Результат работы = выручка − себестоимость проданных товаров − начисленные расходы. Открытие и улучшение в этот результат не входят.</p><p>Себестоимость учитывает закупочную цену проданных партий по FIFO. Оплата ранее начисленного расхода не уменьшает результат повторно.</p><p class="q-mb-none">Изменение кассы = поступления − выплаты. Резервы и неоплаченные начисления выплатами не являются.</p></q-card-section></q-card>
     </template>
    </q-tab-panel>
    <q-tab-panel id="statistics-journal-panel" name="journal" aria-labelledby="statistics-journal-tab"><JournalTable embedded :state="state" :config="config" /></q-tab-panel>
    <q-tab-panel id="statistics-forecast-panel" name="forecast" aria-labelledby="statistics-forecast-tab"><DemandExplanation v-if="state.location" embedded :state="state" :config="config" :busy="busy" :feedback="feedback" :active-area="activeArea" @action="(action,message)=>emit('action',action,message)" /><q-banner v-else class="bg-grey-2">Откройте и выберите точку, чтобы увидеть прогноз.</q-banner></q-tab-panel>
   </q-tab-panels>
  </q-card>
 </q-dialog>
</template>
