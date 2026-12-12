<script setup lang="ts">
import DialogHeader from './dialog-header.vue'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { QDialog, useQuasar, type QTable, type QTableColumn } from 'quasar'
import type { GameState } from '../game-core/game-state'
import { demoConfig, type GameConfig } from '../game-core/game-config'
import { formatMoney } from '../game-core/ledger'
import { queryJournal } from '../persistence/journal-query'
const props=withDefaults(defineProps<{state:GameState;config?:GameConfig;embedded?:boolean}>(),{config:()=>demoConfig})
const search=ref(''),kind=ref(''),day=ref<number|''>(''),location=ref('')
const visibleColumns=ref(['day','location','kind','cash','product','stock'])
const table=ref<QTable|null>(null)
const definitions=computed(()=>props.config.retail?.products??[])
// Aggregates cover every match; virtual scrolling only limits the DOM window.
const result=computed(()=>queryJournal(props.state.entries,{locationId:location.value,search:search.value,kind:kind.value,...(day.value!==''?{day:day.value}:{}),page:1,pageSize:Math.max(1,props.state.entries.length)},definitions.value))
function money(value:number):string{return `${formatMoney(value)} ${props.config.retail?.currency??'KRD'}`}
function signedMoney(value:number):string{return `${value>0?'+':''}${money(value)}`}
const totalsErrors=computed(()=>{
 const labels={cash:'Изменение кассы',stock:'Изменение количества',amount:'Сумма значений операций'}
 return Object.entries(result.value.totalsErrors??{}).map(([key,message])=>`${labels[key as keyof typeof labels]}: ${message}.`)
})
async function labelTables():Promise<void>{
 await nextTick()
 // Name Quasar's native table while retaining its standard virtual rendering.
 ;(table.value?.$el as HTMLElement|undefined)?.querySelector('table')?.setAttribute('aria-labelledby','journal-title')
}
function productName(entry:{product?:string;productId?:string;kind:string}):string{return definitions.value.find(product=>product.id===(entry.productId??entry.product))?.name??entry.product??((entry.kind==='Продажа'||entry.kind==='Поставка')?'Чай':'—')}
const announcement=ref('')
let announceTimer:ReturnType<typeof setTimeout>|undefined
watch([search,kind,day,location],()=>{
 clearTimeout(announceTimer)
 announceTimer=setTimeout(()=>{announcement.value=result.value.count?`Найдено ${result.value.count} операций`:'Операций не найдено'},250)
})
watch([search,kind,day,location],async()=>{await nextTick();table.value?.scrollTo(0,'start')},{flush:'post'})
onBeforeUnmount(()=>clearTimeout(announceTimer))
const visible=defineModel<boolean>({default:false})
watch([visible,table,()=>result.value.count],()=>{void labelTables()},{flush:'post'})
const $q=useQuasar()
const tableStyle=computed(()=>({maxHeight:`${Math.max(160,Math.min(520,$q.screen.height*.5))}px`}))
const locationOptions=computed(()=>[{label:'Все точки',value:''},...(props.state.locations??[]).map(loc=>({label:loc.name,value:loc.id}))])
const dayOptions=computed(()=>[{label:'Все дни',value:''},...[...new Set(props.state.entries.map(entry=>entry.day))].sort((a,b)=>a-b).map(value=>({label:`День ${value}`,value}))])
const kindOptions=['Все','Продажа','Поставка','Пополнение','Вывод','Открытие','Улучшение','Начисление','Оплата расхода'].map(label=>({label,value:label==='Все'?'':label}))
const columns:QTableColumn[]=[
 {name:'day',label:'День',field:'day',align:'left',required:true},
 {name:'location',label:'Точка',field:entry=>props.state.locations?.find(loc=>loc.id===entry.locationId)?.name??'Ларёк',align:'left'},
 {name:'kind',label:'Операция',field:'kind',align:'left',required:true},
 {name:'cash',label:'Изменение кассы',field:'cashDelta',format:signedMoney,align:'right'},
 {name:'product',label:'Товар',field:productName,align:'left'},
 {name:'stock',label:'Количество, ±',field:'stockDelta',format:value=>value>0?`+${value}`:String(value),align:'right'},
 {name:'amount',label:'Сумма операции',field:'amount',format:money,align:'right'},
 {name:'detail',label:'Подробности',field:'detail',align:'left',classes:'evidence-cell'},
]
const columnOptions=columns.filter(column=>!column.required).map(column=>({label:column.label,value:column.name}))
const filtersActive=computed(()=>!!(search.value||kind.value||day.value!==''||location.value))
function resetFilters(){search.value='';kind.value='';day.value='';location.value=''}
</script>
<template>
 <component :is="embedded?'div':QDialog" v-model="visible" :aria-labelledby="embedded?undefined:'journal-dialog-title'" @show="labelTables">
  <q-card flat :class="embedded?'':'hud-dialog column no-wrap'">
   <DialogHeader v-if="!embedded" title-id="journal-dialog-title">Журнал</DialogHeader>
   <q-card-section :class="embedded?'q-pa-none':'col scroll'">
    <section data-testid="operation-journal">
     <div class="row q-col-gutter-md">
      <q-input class="col-12 col-sm-6" outlined dense hide-bottom-space label="Поиск операций" v-model="search" placeholder="Товар, операция или подробности" />
      <q-select class="col-12 col-sm-6" outlined dense hide-bottom-space label="Точка" v-model="location" :options="locationOptions" emit-value map-options />
      <q-select class="col-12 col-sm-6" outlined dense hide-bottom-space label="Тип операции" v-model="kind" :options="kindOptions" emit-value map-options />
      <q-select class="col-12 col-sm-6" outlined dense hide-bottom-space label="День" v-model="day" :options="dayOptions" emit-value map-options />
     </div>
     <span class="sr-only" aria-live="polite" aria-atomic="true">{{ announcement }}</span>
     <q-banner v-if="totalsErrors.length" role="alert" class="bg-red-1 text-negative q-mt-md" data-testid="journal-totals-error">Некоторые итоги по отфильтрованным операциям недоступны для точного отображения. {{ totalsErrors.join(' ') }} Строки журнала и фильтры доступны.</q-banner>
     <p data-testid="filtered-totals" class="text-body2 q-my-md">Операций: {{ result.count }} · Изменение кассы: {{ result.totals.cash===null?'Недоступно':signedMoney(result.totals.cash) }}</p>
     <q-table ref="table" title="Журнал операций" flat bordered virtual-scroll :table-style="tableStyle" :rows="result.rows" :columns="columns" :visible-columns="visibleColumns" row-key="id" :pagination="{rowsPerPage:0}" :rows-per-page-options="[0]" hide-pagination separator="cell" aria-labelledby="journal-title" class="dialog-data-table evidence-table" table-class="journal-content" no-data-label="Операций не найдено.">
      <template #top><div class="row items-center q-col-gutter-sm full-width"><h2 id="journal-title" class="text-subtitle1 text-weight-medium q-ma-none col-12 col-sm">Журнал операций</h2><q-select class="col-12 col-sm-4" label="Колонки журнала" outlined dense hide-bottom-space multiple v-model="visibleColumns" :options="columnOptions" emit-value map-options display-value="Выбрать колонки" /></div></template>
      <template #no-data><div class="row items-center q-gutter-sm"><span>Операций не найдено.</span><q-btn v-if="filtersActive" flat dense color="primary" label="Сбросить фильтры" @click="resetFilters" /></div></template>
     </q-table>
    </section>
   </q-card-section>
  </q-card>
 </component>
</template>
