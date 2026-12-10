<script setup lang="ts">
import { computed, ref } from 'vue'
import { useQuasar, type QTableColumn } from 'quasar'
import type { GameState } from '../game-core/game-state'
import type { GameConfig } from '../game-core/game-config'
import ActionFeedback from './action-feedback.vue'
import type { FeedbackMap } from './action-feedback'
import type { Action } from '../game-core/actions'
import { orderExplanation } from '../game-core/forecast-evidence'
const props=defineProps<{state:GameState; busy:boolean;feedback:FeedbackMap;activeArea:string;config?:GameConfig}>()
const emit=defineEmits<{action:[action:Action, message:string]}>()
const visible = defineModel<boolean>({default:false})
const $q = useQuasar()
const orders = computed(() => [...props.state.location!.orders].reverse().map(o => ({...o, sourceLabel:o.source==='auto'?'Автозаказ':'Вручную', product:`${props.state.location?.name} / ${o.lines?.map(line => `${props.config?.retail?.products.find(p=>p.id===line.productId)?.name ?? line.productId}: ${line.quantity}`).join(', ') ?? 'Чай'}`, arrival:`День ${o.arrivalDay}`, statusLabel:o.status==='planned'?'Запланирован':o.status==='failed'?'Не выполнен':'Выполнен', explanation:`${o.reason ? o.reason+' · ' : ''}${orderExplanation(o)}`})))
const columns: QTableColumn[] = [{name:'source',label:'Источник',field:'sourceLabel',align:'left'},{name:'product',label:'Точка / товар',field:'product',align:'left'},{name:'quantity',label:'Количество',field:'quantity',align:'left'},{name:'amount',label:'Сумма',field:'amount',align:'left'},{name:'arrival',label:'Прибытие',field:'arrival',align:'left'},{name:'status',label:'Статус',field:'statusLabel',align:'left'},{name:'explanation',label:'Причина / расчёт',field:'explanation',align:'left',classes:'evidence-cell'}]
const currentHour=props.state.location?.automation?.hour??10; const hour=ref(`${String(Math.floor(currentHour)).padStart(2, '0')}:${String(Math.round((currentHour%1)*60)).padStart(2, '0')}`), minimum=ref(props.state.location?.automation?.minimum??10), days=ref(3), customers=ref(10)
function configure(enabled:boolean){
  const saved=props.state.location?.automation
  emit('action',{type:'configure-auto',enabled,hour:enabled ? Number(hour.value.split(':')[0])+Number(hour.value.split(':')[1])/60 : saved?.hour??10,minimum:enabled ? Number(minimum.value) : saved?.minimum??10},enabled?'Правило включено':'Правило выключено')
}
</script>
<template>
  <q-dialog v-model="visible" :maximized="$q.screen.lt.sm || $q.screen.height < 600" aria-labelledby="automation-title"><q-card class="hud-dialog column no-wrap"><q-card-section class="row items-center no-wrap q-py-sm"><h2 id="automation-title" class="text-h6 q-ma-none col">Автозаказ</h2><q-btn flat label="Закрыть" color="primary" v-close-popup /></q-card-section><q-separator />
    <q-card-section class="col scroll"><section><h2 class="text-h6 q-mt-none">Поставка и поток покупателей</h2><p>Автозаказ проверяется раз в игровой день. Минимум, спрос, остаток и поставки рассчитываются отдельно для каждого товара.</p>
      <div class="row q-col-gutter-lg q-mt-sm"><q-form class="col-12 col-sm-6" :aria-busy="activeArea === 'automation'" @submit="configure(true)"><h3 class="text-subtitle1 text-weight-bold q-mt-none">Правило пополнения</h3><q-input outlined label="Время проверки (игровое, часы)" :aria-invalid="feedback.automation?.invalid || undefined" aria-describedby="automation-feedback" v-model="hour" type="time" required /><q-input class="q-mt-sm" outlined label="Минимальный прогнозируемый запас" for="auto-minimum" :aria-invalid="feedback.automation?.invalid || undefined" aria-describedby="automation-feedback" v-model.number="minimum" type="number" min="0" step="1" required /><div class="row q-gutter-sm q-mt-sm"><q-btn type="submit" label="Включить правило" color="primary" :disable="busy" /><q-btn outline label="Выключить" color="primary" :disable="busy" @click="configure(false)" /></div><action-feedback id="automation-feedback" :feedback="feedback.automation" :pending="activeArea === 'automation'" /><p class="q-mt-md">Статус: {{ state.location?.automation?.enabled ? 'Включено' : 'Выключено' }}</p></q-form>
      <q-form class="col-12 col-sm-6" :aria-busy="activeArea === 'simulate'" @submit="emit('action',{type:'simulate',days:Number(days),customers:Number(customers)},'Игровые дни смоделированы')"><h3 class="text-subtitle1 text-weight-bold q-mt-none">Смоделировать дни</h3><q-input outlined label="Игровых дней" for="simulation-days" :aria-invalid="feedback.simulate?.invalid || undefined" aria-describedby="simulate-feedback" v-model.number="days" type="number" min="1" required /><q-input class="q-mt-sm" outlined label="Покупателей в день" :aria-invalid="feedback.simulate?.invalid || undefined" aria-describedby="simulate-feedback" v-model.number="customers" type="number" min="0" required /><q-btn class="q-mt-md" type="submit" label="Создать поток покупок" color="primary" :disable="busy" /><action-feedback id="simulate-feedback" :feedback="feedback.simulate" :pending="activeArea === 'simulate'" /></q-form></div>
      <q-separator class="q-my-lg" /><h3 id="orders-title" class="text-subtitle1 text-weight-bold">Журнал заказов</h3><p v-if="!state.location?.orders.length">Заказов пока нет.</p><q-table v-else flat bordered :rows="orders" :columns="columns" row-key="id" :pagination="{rowsPerPage:0}" :rows-per-page-options="[0]" hide-bottom wrap-cells aria-labelledby="orders-title" class="evidence-table" />
    </section></q-card-section>
  </q-card></q-dialog>
</template>
