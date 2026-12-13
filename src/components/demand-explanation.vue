<script setup lang="ts">
import DialogHeader from './dialog-header.vue'
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { QDialog, type QTable, type QTableColumn } from 'quasar'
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
const props=defineProps<{state:GameState;busy:boolean;config:GameConfig;feedback:FeedbackMap;activeArea:string;embedded?:boolean}>()
const emit=defineEmits<{action:[action:Action,message:string]}>()
const visible=defineModel<boolean>({default:false})
const locationId=ref(props.state.selectedLocationId??props.state.location?.id??null)
const locationChosen=ref(false)
const feedbackAtLocation=shallowRef(props.feedback.demand)
const locationOptions=computed(()=>(props.state.locations??(props.state.location?[props.state.location]:[])).map(location=>({label:location.name??'Ларёк',value:location.id!})))
watch(()=>props.state.selectedLocationId,id=>{if(!locationChosen.value)locationId.value=id??null})
watch(locationOptions,options=>{
 if(!options.some(option=>option.value===locationId.value))locationId.value=options.find(option=>option.value===props.state.selectedLocationId)?.value??options[0]?.value??null
},{immediate:true})
// A read-only report scope; choosing it neither commits nor changes scene selection.
const forecastState=computed<GameState>(()=>({...props.state,location:(props.state.locations??[]).find(location=>location.id===locationId.value)??(props.state.location?.id===locationId.value?props.state.location:null),selectedLocationId:locationId.value}))
watch(locationId,()=>{feedbackAtLocation.value=props.feedback.demand})
const forecastFeedback=computed(()=>props.feedback.demand===feedbackAtLocation.value?undefined:props.feedback.demand)
function changeLocation(value:string){if(props.busy)return;locationChosen.value=true;locationId.value=value}
function resetSelectedForecast(){
 const id=forecastState.value.location?.id
 if(props.busy||!id)return
 emit('action',{type:'reset-demand',locationId:id},'Прогноз сброшен; история и заказы сохранены')
}

const columns:QTableColumn[]=[{name:'day',label:'День',field:'day',align:'left'},{name:'sold',label:'Купили',field:'sold',align:'right'},{name:'unfulfilled',label:'Не хватило',field:'unfulfilled',align:'right'},{name:'total',label:'Спрос',field:'total',align:'right'}]
const selectedProduct=ref<string|null>(null)
const historyTable=ref<QTable|null>(null)
// As with the other Quasar tables, label the generated native element.
watch(historyTable,async()=>{await nextTick();historyTable.value?.$el.querySelector('table')?.setAttribute('aria-label','История спроса')},{flush:'post'})
const options=computed(()=>{
 const loc=forecastState.value.location
 const products=(props.config.retail?.products??[]).filter(p=>loc?.products?.some(item=>item.productId===p.id)).map(p=>({label:p.name,value:p.id}))
 const hasTea=!products.length||!!loc?.lots.length||!!loc?.demand?.length||!!loc?.orders.some(order=>!order.lines)
 return [...(hasTea?[{label:'Чай',value:null}]:[]),...products]
})
watch(options,items=>{if(!items.some(item=>item.value===selectedProduct.value))selectedProduct.value=items[0]?.value??null},{immediate:true})
const item=computed(()=>forecastState.value.location?.products?.find(p=>p.productId===selectedProduct.value))
const product=computed(()=>props.config.retail?.products.find(p=>p.id===selectedProduct.value))
const start=computed(()=>product.value&&item.value&&props.config.retail?initialProductForecast(forecastState.value,props.config,product.value,item.value):props.config.startingDemand??5)
const evidence=computed(()=>forecastEvidence(forecastState.value,forecastState.value.day,start.value,selectedProduct.value??undefined))
const current=computed(()=>evidence.value.value)
const previous=computed(()=>forecastState.value.location?.demandResetDay===forecastState.value.day?((selectedProduct.value===null?forecastState.value.location.demandBeforeReset:item.value?.demandBeforeReset)??start.value):forecastAt(forecastState.value,forecastState.value.day-1,start.value,selectedProduct.value??undefined))
const rows=computed(()=>Array.from({length:3},(_,i)=>forecastState.value.day-3+i).filter(day=>day>=(forecastState.value.location?.demandStartDay??0)).map(day=>{const history=selectedProduct.value===null?forecastState.value.location?.demand:item.value?.demand;const sold=history?.find(d=>d.day===day)?.sold??0,unfulfilled=history?.find(d=>d.day===day)?.unfulfilled??0;return {day,sold,unfulfilled,total:sold+unfulfilled}}))
const reset=computed(()=>forecastState.value.location?.demandResetDay)
const waiting=computed(()=>reset.value!==undefined&&forecastState.value.day<reset.value+4)
const preview=computed(()=>{
 try{
  const s=forecastState.value
  if(selectedProduct.value!==null){const result=productOrderForecast(s,props.config,selectedProduct.value);return {data:{arrival:result.arrivalDay,demand:result.demandUntilArrival,incoming:result.inbound,projected:result.projected,quantity:s.location?.automation?.minimum===undefined?null:result.quantity},error:''}}
  const arrival=earliestDeliveryDay(s.day,s.hour,props.config),hours=tradingHours(props.config)
  const demand=demandUntil(s,arrival,props.config.retail?props.config.retail.time.startMinute/60:props.config.arrivalHour,current.value,hours.start,hours.end)
  const incoming=s.location?.orders.filter(o=>!o.lines&&o.status==='planned'&&o.arrivalDay<=arrival).reduce((n,o)=>n+o.quantity,0)??0
  const projected=stock(s)-demand+incoming,minimum=s.location?.automation?.minimum
  return {data:{arrival,demand,incoming,projected,quantity:minimum===undefined?null:Math.max(0,minimum-projected)},error:''}
 }catch(error){return {data:null,error:error instanceof Error?error.message:'Не удалось рассчитать прогноз поставки'}}
})
function quantity(value:number):string{return String(Number(value.toFixed(2)))}
const arrivalTime=computed(()=>{const hour=props.config.retail?props.config.retail.time.startMinute/60:props.config.arrivalHour;return `${String(Math.floor(hour)).padStart(2,'0')}:${String(Math.round((hour%1)*60)).padStart(2,'0')}`})
</script>
<template>
 <component :is="embedded?'div':QDialog" v-model="visible" :aria-labelledby="embedded?undefined:'forecast-dialog-title'">
  <q-card flat :class="embedded?'':'hud-dialog column no-wrap'">
   <DialogHeader v-if="!embedded" title-id="forecast-dialog-title">Прогноз спроса</DialogHeader>
   <q-card-section :class="embedded?'q-pa-none':'col scroll'">
    <section aria-label="Прогноз спроса точки">
     <q-select label="Точка прогноза" :model-value="locationId" :options="locationOptions" emit-value map-options outlined dense hide-bottom-space :disable="busy" class="q-mb-md" @update:model-value="changeLocation" />
     <q-select v-if="options.length>1" v-model="selectedProduct" :options="options" emit-value map-options outlined dense hide-bottom-space label="Товар" class="q-mb-md" />
     <p v-else class="text-subtitle1 q-mt-none">{{ options[0]?.label }}</p>
     <q-card flat bordered class="q-pa-sm">
      <h2 id="demand-title" class="text-body2 text-grey-7 q-ma-none">Прогноз спроса</h2>
      <div class="text-body1 text-weight-medium"><span data-testid="demand-current">{{ quantity(current) }}</span> шт./день</div>
      <div class="text-caption text-grey-7">{{ evidence.source==='average'?'По трём полным дням':'Стартовый' }}</div>
     </q-card>
     <p v-if="waiting" class="text-body2 q-my-md">Используется стартовый прогноз до накопления трёх полных дней.</p>
     <q-banner v-if="preview.error" role="alert" class="bg-red-1 text-negative q-mt-md">{{ preview.error }}</q-banner>
     <q-card v-else-if="preview.data" flat bordered class="q-mt-md" data-testid="forecast-preview">
      <q-card-section class="q-pb-sm"><h3 class="text-subtitle1 text-weight-medium q-ma-none">Если заказать сейчас</h3><div class="text-caption text-grey-7">Возможная доставка: день {{ preview.data.arrival }}, {{ arrivalTime }}</div></q-card-section>
      <q-separator />
      <q-list separator>
       <q-item><q-item-section>Ожидаемый спрос до доставки</q-item-section><q-item-section side>{{ quantity(preview.data.demand) }} шт.</q-item-section></q-item>
       <q-item><q-item-section>Уже в пути к этому дню</q-item-section><q-item-section side>{{ quantity(preview.data.incoming) }} шт.</q-item-section></q-item>
       <q-item :class="preview.data.projected<0?'text-negative':''"><q-item-section>{{ preview.data.projected<0?'Ожидаемая нехватка':'Ожидаемый остаток' }}</q-item-section><q-item-section side :class="preview.data.projected<0?'text-negative':''" :aria-label="`Прогноз остатка: ${quantity(preview.data.projected)} шт.`">{{ quantity(Math.abs(preview.data.projected)) }} шт.</q-item-section></q-item>
      </q-list>
     </q-card>
     <q-card flat bordered class="q-mt-md"><q-expansion-item label="Как рассчитан прогноз">
      <q-separator />
      <q-card-section>
       <q-table ref="historyTable" class="dialog-data-table" v-if="rows.length" flat bordered :rows="rows" :columns="columns" row-key="day" :pagination="{rowsPerPage:0}" hide-bottom aria-label="История спроса"><template #body-cell-day="cell"><q-td :props="cell">{{ cell.row.day }} <span v-if="reset!==undefined&&cell.row.day<=reset" class="text-caption">(до сброса, не учитывается)</span></q-td></template></q-table>
       <q-list dense class="q-mt-md">
        <q-item class="q-px-none items-start"><q-item-section>Стартовый прогноз</q-item-section><q-item-section side>{{ quantity(start) }} шт./день</q-item-section></q-item>
        <q-item class="q-px-none items-start"><q-item-section>Предыдущий прогноз</q-item-section><q-item-section side>{{ quantity(previous) }} шт./день</q-item-section></q-item>
        <q-item v-if="reset!==undefined" class="q-px-none items-start"><q-item-section>Последний сброс</q-item-section><q-item-section side>День {{ reset }}</q-item-section></q-item>
       </q-list>
       <q-card flat class="bg-grey-2 q-mt-md"><q-card-section class="text-body2">Спрос включает покупки и неудовлетворённые запросы. Среднее считается по трём завершённым дням, дни без спроса дают ноль. Учитывается история с дня {{ evidence.eligibleFromDay }}.</q-card-section></q-card>
       <q-card v-if="forecastState.location?.automation&&preview.data?.quantity!==null&&preview.data" flat bordered class="q-mt-sm"><q-expansion-item label="Прежнее правило автозаказа"><q-separator /><q-card-section class="text-body2">Динамический расчёт прежнего правила: {{ quantity(preview.data.quantity!) }} шт. Современные правила заказывают фиксированное количество.</q-card-section></q-expansion-item></q-card>
      </q-card-section>
     </q-expansion-item></q-card>
     <div class="q-mt-md"><q-btn outline color="primary" label="Сбросить прогноз точки" :disable="busy||!forecastState.location" @click="resetSelectedForecast" /></div>
     <action-feedback id="demand-feedback" :feedback="forecastFeedback" :pending="activeArea==='demand'" />
    </section>
   </q-card-section>
  </q-card>
 </component>
</template>
