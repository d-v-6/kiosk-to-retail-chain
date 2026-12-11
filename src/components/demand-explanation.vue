<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { QDialog, useQuasar, type QTableColumn } from 'quasar'
import type { GameState } from '../game-core/game-state'
import ActionFeedback from './action-feedback.vue'
import type { FeedbackMap } from './action-feedback'
import type { Action } from '../game-core/actions'
import type { GameConfig } from '../game-core/game-config'
import { forecastAt, initialProductForecast } from '../game-core/demand-adaptation'
import { forecastEvidence } from '../game-core/forecast-evidence'
import { demandUntil } from '../game-core/demand'
import { productOrderForecast } from '../game-core/auto-replenishment'
import { tradingHours } from '../game-core/game-config'
import { earliestDeliveryDay } from '../game-core/delivery-date'
import { stock } from '../game-core/game-state'
const props=defineProps<{state:GameState;busy:boolean;config:GameConfig;feedback:FeedbackMap;activeArea:string;embedded?:boolean}>();const emit=defineEmits<{action:[action:Action,message:string]}>()
const visible = defineModel<boolean>({default:false})
const $q = useQuasar()
const columns: QTableColumn[] = [{name:'day',label:'День',field:'day',align:'left'},{name:'sold',label:'Продано',field:'sold',align:'left'},{name:'unfulfilled',label:'Не хватило',field:'unfulfilled',align:'left'}]
const selectedProduct=ref<string|null>(null)
const options=computed(()=>{
 const loc=props.state.location
 const products=(props.config.retail?.products??[]).filter(p=>loc?.products?.some(item=>item.productId===p.id)).map(p=>({label:p.name,value:p.id}))
 const hasTea=!products.length || !!loc?.lots.length || !!loc?.demand?.length || !!loc?.orders.some(order=>!order.lines)
 return [...(hasTea?[{label:'Чай',value:null}]:[]),...products]
})
watch(options,items=>{if(!items.some(item=>item.value===selectedProduct.value))selectedProduct.value=items[0]?.value??null},{immediate:true})
const item=computed(()=>props.state.location?.products?.find(p=>p.productId===selectedProduct.value))
const product=computed(()=>props.config.retail?.products.find(p=>p.id===selectedProduct.value))
const start=computed(()=>product.value && item.value && props.config.retail ? initialProductForecast(props.state,props.config,product.value,item.value) : props.config.startingDemand??5)
const evidence=computed(()=>forecastEvidence(props.state,props.state.day,start.value,selectedProduct.value??undefined))
const current=computed(()=>evidence.value.value)
const previous=computed(()=>props.state.location?.demandResetDay===props.state.day ? ((selectedProduct.value===null ? props.state.location.demandBeforeReset : item.value?.demandBeforeReset) ?? start.value) : forecastAt(props.state,props.state.day-1,start.value,selectedProduct.value??undefined))
const rows=computed(()=>Array.from({length:3},(_,i)=>props.state.day-3+i).filter(day=>day>=(props.state.location?.demandStartDay??0)).map(day=>{const history=selectedProduct.value===null?props.state.location?.demand:item.value?.demand;return {day,sold:history?.find(d=>d.day===day)?.sold??0,unfulfilled:history?.find(d=>d.day===day)?.unfulfilled??0}}))
const reset=computed(()=>props.state.location?.demandResetDay);const waiting=computed(()=>reset.value!==undefined && props.state.day<reset.value+4)
const preview=computed(()=>{
 const s=props.state
 if(selectedProduct.value!==null){const result=productOrderForecast(s,props.config,selectedProduct.value);return {arrival:result.arrivalDay,demand:result.demandUntilArrival,incoming:result.inbound,projected:result.projected,quantity:s.location?.automation?.minimum===undefined?null:result.quantity}}
 const arrival=earliestDeliveryDay(s.day,s.hour,props.config),hours=tradingHours(props.config)
 const demand=demandUntil(s,arrival,props.config.retail ? props.config.retail.time.startMinute/60 : props.config.arrivalHour,current.value,hours.start,hours.end)
 const incoming=s.location?.orders.filter(o=>!o.lines&&o.status==='planned'&&o.arrivalDay<=arrival).reduce((n,o)=>n+o.quantity,0)??0
 const projected=stock(s)-demand+incoming,minimum=s.location?.automation?.minimum
 return {arrival,demand,incoming,projected,quantity:minimum===undefined?null:Math.max(0,minimum-projected)}
})
</script>
<template>
  <component :is="embedded ? 'div' : QDialog" v-model="visible" :maximized="$q.screen.lt.sm || $q.screen.height < 600" :aria-labelledby="embedded ? undefined : 'forecast-dialog-title'"><q-card flat :class="embedded ? '' : 'hud-dialog column no-wrap'"><q-card-section v-if="!embedded" class="row items-center no-wrap q-py-sm"><h2 id="forecast-dialog-title" class="text-h6 q-ma-none col">Прогноз спроса</h2><q-btn flat label="Закрыть" color="primary" v-close-popup /></q-card-section><q-separator v-if="!embedded" />
    <q-card-section :class="embedded ? 'q-pa-none' : 'col scroll'"><section><h2 id="demand-title" class="text-h6 q-mt-none">{{ options.find(option=>option.value===selectedProduct)?.label }} · {{ state.location?.name }}</h2><q-select v-if="options.length > 1" v-model="selectedProduct" :options="options" emit-value map-options outlined label="Товар" class="q-mb-md" /><p v-else class="text-subtitle1">{{ options[0]?.label }}</p><p>Начальный: {{ start.toFixed(2) }} · Предыдущий: {{ previous.toFixed(2) }} · Текущий: <strong data-testid="demand-current">{{ current.toFixed(2) }}</strong> шт. в день.</p><q-banner v-if="waiting" class="bg-teal-1 text-teal-10 q-mb-md">После сброса используется начальный прогноз до трёх новых полных дней. День сброса не учитывается.</q-banner><p>Источник текущего прогноза: <strong>{{ evidence.source==='average'?'среднее трёх завершённых дней':'начальный прогноз' }}</strong>. {{ evidence.source==='average'?'Продано + запрошено при нехватке; дни без спроса равны нулю.':'Среднее будет применяться после трёх новых полных дней.' }}</p><p class="text-caption">{{ evidence.resetDay===null?'Сброса не было.':`Последний сброс: день ${evidence.resetDay}.` }} Учитывается история с дня {{ evidence.eligibleFromDay }}.</p>
      <q-table v-if="rows.length" flat bordered :rows="rows" :columns="columns" row-key="day" :pagination="{rowsPerPage:0}" hide-bottom wrap-cells aria-labelledby="demand-title"><template #body-cell-day="cell"><q-td :props="cell">{{ cell.row.day }} <span v-if="reset !== undefined && cell.row.day <= reset" class="text-caption">(до сброса, не учитывается)</span></q-td></template></q-table>
      <p class="q-mt-md">При проверке сейчас: до поставки в день {{ preview.arrival }} ожидается {{ preview.demand }}, в пути {{ preview.incoming }}, прогноз остатка {{ preview.projected }}<span v-if="preview.quantity !== null">, динамический прежний автозаказ {{ preview.quantity }} шт.</span>. Фактическое решение зависит от времени проверки и новых событий.</p><p v-if="options.length > 1">Сброс применяется ко всем товарам выбранной точки.</p><q-btn outline color="primary" label="Сбросить прогноз" :disable="busy" @click="emit('action',{type:'reset-demand'},'Прогноз сброшен; история и заказы сохранены')" /><action-feedback id="demand-feedback" :feedback="feedback.demand" :pending="activeArea === 'demand'" />
    </section></q-card-section>
  </q-card></component>
</template>
