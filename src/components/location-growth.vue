<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import type { GameState } from '../game-core/game-state'
import ActionFeedback from './action-feedback.vue'
import type { FeedbackMap } from './action-feedback'
import type { Action } from '../game-core/actions'
import { levelDescriptor, type GameConfig } from '../game-core/game-config'
import { transitionEligibility } from '../game-core/location-growth'
const props=defineProps<{state:GameState;busy:boolean;config:GameConfig;feedback:FeedbackMap;activeArea:string;sceneAdapter:'html'|'svg'}>();const emit=defineEmits<{action:[action:Action,message:string];sceneChange:[value:'html'|'svg']}>()
const visible = defineModel<boolean>({default:false})
const $q = useQuasar()
const purchase=ref(props.state.location?.purchasePrice??props.config.purchasePrice),sale=ref(props.state.location?.salePrice??props.config.salePrice)
watch(()=>props.state.selectedLocationId,()=>{purchase.value=props.state.location?.purchasePrice??props.config.purchasePrice;sale.value=props.state.location?.salePrice??props.config.salePrice})
const eligibility=computed(()=>transitionEligibility(props.state,props.config))
const targetName=computed(()=>eligibility.value.transition ? levelDescriptor(props.config,eligibility.value.transition.to).name : '')
const upgradeLabel=computed(()=>targetName.value==='Магазин' ? 'Улучшить до магазина' : `Улучшить до «${targetName.value}»`)
</script>
<template>
  <q-dialog v-model="visible" no-route-dismiss :maximized="$q.screen.lt.sm || $q.screen.height < 600" aria-labelledby="settings-title"><q-card class="hud-dialog column no-wrap"><q-card-section class="row items-center no-wrap q-py-sm"><h2 id="settings-title" tabindex="-1" class="text-h6 q-ma-none col">Настройки точки</h2><q-btn flat label="Закрыть" color="primary" v-close-popup /></q-card-section><q-separator />
    <q-card-section class="col scroll"><section><q-select class="q-mb-lg" outlined label="Вариант сцены" :model-value="sceneAdapter" :options="[{label:'Прежняя сцена',value:'html'},{label:'Рисованная SVG-сцена',value:'svg'}]" emit-value map-options @update:model-value="value => emit('sceneChange', value)" /><h2 class="text-h6 q-mt-none">Торговые точки</h2><p>{{ (state.locations?.length??0)>=2 ? 'Сеть' : 'Одна точка' }} · Точек: {{ state.locations?.length??0 }}</p>
      <div class="row q-gutter-sm"><q-btn color="primary" :disable="busy" @click="emit('action',{type:'open'},'Новая точка открыта. Её касса пуста.')">Открыть ещё точку · {{ config.openingCost }}</q-btn><q-btn v-if="eligibility.transition" outline color="primary" :disable="busy || !eligibility.allowed" :aria-describedby="!eligibility.allowed ? 'upgrade-reason' : undefined" @click="emit('action',{type:'upgrade'},'Ларёк улучшен до магазина')">{{ upgradeLabel }} · {{ eligibility.transition.cost }}</q-btn></div>
      <p v-if="eligibility.transition && !eligibility.allowed" id="upgrade-reason" class="q-mt-md">{{ eligibility.reason }}</p><action-feedback id="growth-feedback" :feedback="feedback.growth" :pending="activeArea === 'growth'" /><p v-if="state.location?.accruals?.some(a=>!a.paid)">Неоплаченные начисления: {{ state.location.accruals.filter(a=>!a.paid).map(a=>`${a.name}: ${a.amount}`).join(', ') }}</p>
      <q-separator class="q-my-lg" /><q-form :aria-busy="activeArea === 'prices'" @submit="emit('action',{type:'set-prices',purchase:Number(purchase),sale:Number(sale)},'Цены точки сохранены')"><h3 class="text-subtitle1 text-weight-bold">Цены выбранной точки</h3><div class="row q-col-gutter-md"><q-input class="col-12 col-sm-6" outlined for="purchase-price" label="Цена закупки" :aria-invalid="feedback.prices?.invalid || undefined" aria-describedby="prices-feedback" v-model.number="purchase" type="number" min="1" required /><q-input class="col-12 col-sm-6" outlined label="Цена продажи" :aria-invalid="feedback.prices?.invalid || undefined" aria-describedby="prices-feedback" v-model.number="sale" type="number" min="1" required /></div><q-btn class="q-mt-md" type="submit" label="Сохранить цены" outline color="primary" :disable="busy" /><action-feedback id="prices-feedback" :feedback="feedback.prices" :pending="activeArea === 'prices'" /></q-form>
    </section></q-card-section>
  </q-card></q-dialog>
</template>
