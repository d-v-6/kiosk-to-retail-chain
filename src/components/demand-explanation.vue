<script setup lang="ts">
import { computed } from 'vue'
import { useQuasar, type QTableColumn } from 'quasar'
import type { GameState } from '../game-core/game-state'
import ActionFeedback from './action-feedback.vue'
import type { FeedbackMap } from './action-feedback'
import type { Action } from '../game-core/actions'
import type { GameConfig } from '../game-core/game-config'
import { forecastAt } from '../game-core/demand-adaptation'
import { demandUntil } from '../game-core/demand'
import { earliestDeliveryDay } from '../game-core/delivery-date'
import { stock } from '../game-core/game-state'
const props=defineProps<{state:GameState;busy:boolean;config:GameConfig;feedback:FeedbackMap;activeArea:string}>();const emit=defineEmits<{action:[action:Action,message:string]}>()
const visible = defineModel<boolean>({default:false})
const $q = useQuasar()
const columns: QTableColumn[] = [{name:'day',label:'День',field:'day',align:'left'},{name:'sold',label:'Продано',field:'sold',align:'left'},{name:'unfulfilled',label:'Не хватило',field:'unfulfilled',align:'left'}]
const start=props.config.startingDemand??5
const current=computed(()=>forecastAt(props.state,props.state.day,start));const previous=computed(()=>props.state.location?.demandResetDay===props.state.day ? (props.state.location.demandBeforeReset??start) : forecastAt(props.state,props.state.day-1,start))
const rows=computed(()=>Array.from({length:3},(_,i)=>props.state.day-3+i).filter(day=>day>=(props.state.location?.demandStartDay??0)).map(day=>({day,sold:props.state.location?.demand?.find(d=>d.day===day)?.sold??0,unfulfilled:props.state.location?.demand?.find(d=>d.day===day)?.unfulfilled??0})))
const reset=computed(()=>props.state.location?.demandResetDay);const waiting=computed(()=>reset.value!==undefined && props.state.day<reset.value+4)
const preview=computed(()=>{const s=props.state;const arrival=earliestDeliveryDay(s.day,s.hour,props.config);const demand=demandUntil(s,arrival,props.config.arrivalHour,current.value,props.config.tradeStart??10,props.config.tradeEnd??18);const incoming=s.location?.orders.filter(o=>o.status==='planned'&&o.arrivalDay<=arrival).reduce((n,o)=>n+o.quantity,0)??0;const projected=stock(s)-demand+incoming;const minimum=s.location?.automation?.minimum;return {arrival,demand,incoming,projected,quantity:minimum===undefined?null:Math.max(0,minimum-projected)}})
</script>
<template>
  <q-dialog v-model="visible" :maximized="$q.screen.lt.sm || $q.screen.height < 600" aria-labelledby="forecast-dialog-title"><q-card class="hud-dialog column no-wrap"><q-card-section class="row items-center no-wrap q-py-sm"><h2 id="forecast-dialog-title" class="text-h6 q-ma-none col">Прогноз спроса</h2><q-btn flat label="Закрыть" color="primary" v-close-popup /></q-card-section><q-separator />
    <q-card-section class="col scroll"><section><h2 id="demand-title" class="text-h6 q-mt-none">Чай · {{ state.location?.name }}</h2><p>Начальный: {{ start }} · Предыдущий: {{ previous.toFixed(2) }} · Текущий: <strong data-testid="demand-current">{{ current.toFixed(2) }}</strong> шт. в день.</p><q-banner v-if="waiting" class="bg-teal-1 text-teal-10 q-mb-md">После сброса используется начальный прогноз до трёх новых полных дней. День сброса не учитывается.</q-banner><p>Среднее по трём завершённым дням: продано + запрошено при нехватке. Дни без спроса равны нулю.</p>
      <q-table v-if="rows.length" flat bordered :rows="rows" :columns="columns" row-key="day" :pagination="{rowsPerPage:0}" hide-bottom wrap-cells aria-labelledby="demand-title"><template #body-cell-day="cell"><q-td :props="cell">{{ cell.row.day }} <span v-if="reset !== undefined && cell.row.day <= reset" class="text-caption">(до сброса, не учитывается)</span></q-td></template></q-table>
      <p class="q-mt-md">При проверке сейчас: до поставки в день {{ preview.arrival }} ожидается {{ preview.demand }}, в пути {{ preview.incoming }}, прогноз остатка {{ preview.projected }}<span v-if="preview.quantity !== null">, автозаказ {{ preview.quantity }} шт.</span>. Фактическое решение зависит от времени проверки и новых событий.</p><q-btn outline color="primary" label="Сбросить прогноз" :disable="busy" @click="emit('action',{type:'reset-demand'},'Прогноз сброшен; история и заказы сохранены')" /><action-feedback id="demand-feedback" :feedback="feedback.demand" :pending="activeArea === 'demand'" />
    </section></q-card-section>
  </q-card></q-dialog>
</template>
