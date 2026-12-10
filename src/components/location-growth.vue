<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { available, type GameState } from '../game-core/game-state'
import ActionFeedback from './action-feedback.vue'
import type { FeedbackMap } from './action-feedback'
import type { Action } from '../game-core/actions'
import { levelDescriptor, type GameConfig } from '../game-core/game-config'
import { transitionEligibility } from '../game-core/location-growth'
const props=defineProps<{state:GameState;busy:boolean;config:GameConfig;feedback:FeedbackMap;activeArea:string}>();const emit=defineEmits<{action:[action:Action,message:string];products:[]}>()
const visible = defineModel<boolean>({default:false})
const $q = useQuasar()
const purchase=ref(props.state.location?.purchasePrice??props.config.purchasePrice),sale=ref(props.state.location?.salePrice??props.config.salePrice)
watch(()=>props.state.selectedLocationId,()=>{purchase.value=props.state.location?.purchasePrice??props.config.purchasePrice;sale.value=props.state.location?.salePrice??props.config.salePrice})
const eligibility=computed(()=>transitionEligibility(props.state,props.config))
const targetName=computed(()=>eligibility.value.transition ? levelDescriptor(props.config,eligibility.value.transition.to).name : '')
const upgradeLabel=computed(()=>targetName.value==='Магазин' ? 'Улучшить до магазина' : `Улучшить до «${targetName.value}»`)
const locations=computed(()=>props.state.locations??(props.state.location?[props.state.location]:[]))
const locationOptions=computed(()=>locations.value.filter(location=>location.id).map(location=>({value:location.id!,label:`${location.name??'Точка'} · ${levelDescriptor(props.config,location.level??'kiosk').name}`})))
const selectedLocation=computed(()=>props.state.selectedLocationId??props.state.location?.id??null)
const openingReason=computed(()=>!Number.isSafeInteger(props.config.openingCost)||props.config.openingCost<0 ? 'Стоимость открытия не настроена' : props.state.owner<props.config.openingCost ? 'Недостаточно денег на личном счёте' : null)
const unpaid=computed(()=>props.state.location?.accruals?.filter(accrual=>!accrual.paid)??[])
function money(value:number):string {
  if(!props.config.retail)return String(value)
  return `${(value/props.config.retail.minorUnitsPerKrd).toLocaleString('ru-RU',{maximumFractionDigits:6})} ${props.config.retail.currency}`
}
function selectLocation(id:unknown):void {
  if(props.busy||typeof id!=='string'||id===selectedLocation.value||!locations.value.some(location=>location.id===id))return
  emit('action',{type:'select-location',id},'Точка выбрана')
}
function openLocation():void {
  if(props.busy||openingReason.value)return
  emit('action',{type:'open'},'Новая точка открыта. Её касса пуста.')
}
function upgrade():void {
  if(props.busy||!eligibility.value.allowed)return
  emit('action',{type:'upgrade'},targetName.value==='Магазин'?'Ларёк улучшен до магазина':`Точка улучшена до «${targetName.value}»`)
}
function savePrices():void {
  if(props.busy)return
  emit('action',{type:'set-prices',purchase:Number(purchase.value),sale:Number(sale.value)},'Цены точки сохранены')
}
</script>
<template>
  <q-dialog v-model="visible" :maximized="$q.screen.lt.sm || $q.screen.height < 600" aria-labelledby="settings-title">
    <q-card class="hud-dialog column no-wrap">
      <q-card-section class="row items-center no-wrap q-py-sm">
        <h2 id="settings-title" tabindex="-1" class="text-h6 q-ma-none col">{{ config.retail ? 'Развитие' : 'Настройки точки' }}</h2>
        <q-btn flat label="Закрыть" color="primary" v-close-popup />
      </q-card-section>
      <q-separator />
      <q-card-section class="col scroll">
        <section aria-labelledby="locations-title">
          <h3 id="locations-title" class="text-subtitle1 text-weight-bold q-mt-none">Торговые точки</h3>
          <p>{{ locations.length>=2 ? 'Сеть' : locations.length===1 ? 'Одна точка' : 'Точки ещё не открыты' }} · Точек: {{ locations.length }}</p>
          <q-select v-if="locationOptions.length" class="q-mb-md" outlined :model-value="selectedLocation" :options="locationOptions" emit-value map-options label="Точка для развития" :disable="busy" @update:model-value="selectLocation" />
          <action-feedback id="growth-selection-feedback" :feedback="feedback.selection" :pending="activeArea === 'selection'" />
          <q-card flat bordered class="q-mb-md">
            <q-card-section>
              <h4 class="text-subtitle1 text-weight-bold q-mt-none">Открытие новой точки</h4>
              <p>Стоимость {{ money(config.openingCost) }} списывается с личного счёта. Новая касса будет пустой; после открытия выбрана новая точка.</p>
              <p>Личный счёт: <strong>{{ money(state.owner) }}</strong></p>
              <q-banner v-if="openingReason" id="opening-reason" class="bg-grey-2 text-grey-9 q-mb-md">{{ openingReason }}</q-banner>
              <q-btn color="primary" :disable="busy || !!openingReason" :aria-describedby="openingReason ? 'opening-reason' : undefined" @click="openLocation">{{ locations.length ? 'Открыть ещё точку' : 'Открыть ларёк' }} · {{ money(config.openingCost) }}</q-btn>
            </q-card-section>
          </q-card>
          <q-card v-if="state.location" flat bordered>
            <q-card-section>
              <h4 class="text-subtitle1 text-weight-bold q-mt-none">Улучшение · {{ state.location.name }}</h4>
              <p>Уровень: {{ levelDescriptor(config,state.location.level??'kiosk').name }}. Доступно в кассе: <strong>{{ money(available(state)) }}</strong>; резерв: {{ money(state.location.reserved) }}.</p>
              <template v-if="eligibility.transition">
                <p>Улучшение оплачивается из свободных денег выбранной точки. Стоимость: {{ money(eligibility.transition.cost) }}.</p>
                <p v-if="eligibility.transition.minimumCompletedDays">Нужно завершённых дней на текущем уровне: {{ eligibility.transition.minimumCompletedDays }}.</p>
                <q-banner v-if="!eligibility.allowed" id="upgrade-reason" class="bg-grey-2 text-grey-9 q-mb-md">{{ eligibility.reason }}</q-banner>
                <q-btn outline color="primary" :disable="busy || !eligibility.allowed" :aria-describedby="!eligibility.allowed ? 'upgrade-reason' : undefined" @click="upgrade">{{ upgradeLabel }} · {{ money(eligibility.transition.cost) }}</q-btn>
              </template>
              <q-banner v-else class="bg-grey-2 text-grey-9">{{ eligibility.reason }}</q-banner>
              <p v-if="unpaid.length" class="q-mb-none q-mt-md">Неоплаченные начисления: {{ unpaid.map(accrual=>`${accrual.name}: ${money(accrual.amount)}`).join(', ') }}</p>
            </q-card-section>
          </q-card>
          <action-feedback id="growth-feedback" :feedback="feedback.growth" :pending="activeArea === 'growth'" />
        </section>
        <q-separator class="q-my-lg" />
        <section v-if="config.retail" aria-labelledby="growth-products-title">
          <h3 id="growth-products-title" class="text-subtitle1 text-weight-bold">Товары и цены</h3>
          <p>Ассортимент, поставки и будущие наценки настраиваются отдельно для выбранной точки.</p>
          <q-btn outline color="primary" label="Товары и наценки" :disable="busy || !state.location" @click="emit('products')" />
        </section>
        <q-form v-else :aria-busy="activeArea === 'prices'" @submit="savePrices">
          <h3 class="text-subtitle1 text-weight-bold">Цены выбранной точки</h3>
          <div class="row q-col-gutter-md">
            <q-input class="col-12 col-sm-6" outlined for="purchase-price" label="Цена закупки" :aria-invalid="feedback.prices?.invalid || undefined" aria-describedby="prices-feedback" v-model.number="purchase" type="number" min="1" required :disable="busy" />
            <q-input class="col-12 col-sm-6" outlined label="Цена продажи" :aria-invalid="feedback.prices?.invalid || undefined" aria-describedby="prices-feedback" v-model.number="sale" type="number" min="1" required :disable="busy" />
          </div>
          <q-btn class="q-mt-md" type="submit" label="Сохранить цены" outline color="primary" :disable="busy" />
          <action-feedback id="prices-feedback" :feedback="feedback.prices" :pending="activeArea === 'prices'" />
        </q-form>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>
