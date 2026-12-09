<script setup lang="ts">
import { computed } from 'vue'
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
const start=props.config.startingDemand??5
const current=computed(()=>forecastAt(props.state,props.state.day,start));const previous=computed(()=>props.state.location?.demandResetDay===props.state.day ? (props.state.location.demandBeforeReset??start) : forecastAt(props.state,props.state.day-1,start))
const rows=computed(()=>Array.from({length:3},(_,i)=>props.state.day-3+i).filter(day=>day>=(props.state.location?.demandStartDay??0)).map(day=>({day,sold:props.state.location?.demand?.find(d=>d.day===day)?.sold??0,unfulfilled:props.state.location?.demand?.find(d=>d.day===day)?.unfulfilled??0})))
const reset=computed(()=>props.state.location?.demandResetDay);const waiting=computed(()=>reset.value!==undefined && props.state.day<reset.value+4)
const preview=computed(()=>{const s=props.state;const arrival=earliestDeliveryDay(s.day,s.hour,props.config);const demand=demandUntil(s,arrival,props.config.arrivalHour,current.value,props.config.tradeStart??10,props.config.tradeEnd??18);const incoming=s.location?.orders.filter(o=>o.status==='planned'&&o.arrivalDay<=arrival).reduce((n,o)=>n+o.quantity,0)??0;const projected=stock(s)-demand+incoming;const minimum=s.location?.automation?.minimum;return {arrival,demand,incoming,projected,quantity:minimum===undefined?null:Math.max(0,minimum-projected)}})
</script>
<template><section class="panel demand"><span class="eyebrow">ПРОГНОЗ СПРОСА</span><h2 id="demand-title">Чай · {{ state.location?.name }}</h2><p>Начальный: {{ start }} · Предыдущий: {{ previous.toFixed(2) }} · Текущий: <strong data-testid="demand-current">{{ current.toFixed(2) }}</strong> шт. в день.</p><p v-if="waiting">После сброса используется начальный прогноз до трёх новых полных дней. День сброса не учитывается.</p><p>Среднее по трём завершённым дням: продано + запрошено при нехватке. Дни без спроса равны нулю.</p><div v-if="rows.length" class="table-wrap" tabindex="0" role="region" aria-labelledby="demand-title"><table><thead><tr><th>День</th><th>Продано</th><th>Не хватило</th></tr></thead><tbody><tr v-for="row in rows" :key="row.day"><td class="demand-day">{{ row.day }} <span v-if="reset !== undefined && row.day <= reset">(до сброса, не учитывается)</span></td><td>{{ row.sold }}</td><td>{{ row.unfulfilled }}</td></tr></tbody></table></div><p>При проверке сейчас: до поставки в день {{ preview.arrival }} ожидается {{ preview.demand }}, в пути {{ preview.incoming }}, прогноз остатка {{ preview.projected }}<span v-if="preview.quantity !== null">, автозаказ {{ preview.quantity }} шт.</span>. Фактическое решение зависит от времени проверки и новых событий.</p><button class="secondary" :disabled="busy" @click="emit('action',{type:'reset-demand'},'Прогноз сброшен; история и заказы сохранены')">Сбросить прогноз</button><action-feedback id="demand-feedback" :feedback="feedback.demand" :pending="activeArea === 'demand'" /></section></template>
<style scoped>.demand{margin-top:16px}.demand{min-width:0}.demand table{max-width:440px;margin:12px 0}.demand-day{white-space:normal;min-width:7rem}.demand-day span{display:block;font-size:.85rem;line-height:1.4}.demand th,.demand td{padding:10px 8px}</style>
