<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { available, type GameState } from '../game-core/game-state'
import ActionFeedback from './action-feedback.vue'
import type { FeedbackMap } from './action-feedback'
import type { Action } from '../game-core/actions'
import { levelDescriptor, type GameConfig } from '../game-core/game-config'
import { transitionEligibility } from '../game-core/location-growth'
import { formatMoney, parseMoneyInput, sumMoney } from '../game-core/ledger'
const props=defineProps<{state:GameState;busy:boolean;config:GameConfig;feedback:FeedbackMap;activeArea:string}>();const emit=defineEmits<{action:[action:Action,message:string];products:[]}>()
const visible = defineModel<boolean>({default:false})
const $q = useQuasar()
const purchase=ref(String(props.state.location?.purchasePrice??props.config.purchasePrice)),sale=ref(String(props.state.location?.salePrice??props.config.salePrice)),priceError=ref('')
watch(()=>props.state.selectedLocationId,()=>{purchase.value=String(props.state.location?.purchasePrice??props.config.purchasePrice);sale.value=String(props.state.location?.salePrice??props.config.salePrice);priceError.value=''})
const eligibility=computed(()=>transitionEligibility(props.state,props.config))
const targetName=computed(()=>eligibility.value.transition ? levelDescriptor(props.config,eligibility.value.transition.to).name : '')
const upgradeLabel=computed(()=>targetName.value==='Магазин' ? 'Улучшить до магазина' : `Улучшить до «${targetName.value}»`)
const unpaid=computed(()=>props.state.location?.accruals?.filter(accrual=>!accrual.paid)??[])
const unpaidTotal=computed(()=>sumMoney(unpaid.value.map(accrual=>accrual.amount)))
const inventory=computed(()=>{
 const location=props.state.location
 if(!location)return []
 const retail=(location.products??[]).map(item=>({id:item.productId,name:props.config.retail?.products.find(product=>product.id===item.productId)?.name??item.productId,stock:item.lots.reduce((n,lot)=>n+lot.quantity,0),incoming:location.orders.filter(order=>order.status==='planned').flatMap(order=>order.lines??[]).filter(line=>line.productId===item.productId).reduce((n,line)=>n+line.quantity,0)}))
 const legacy={id:'legacy-tea',name:props.config.retail?'Чай · прежний учёт':'Чай',stock:location.lots.reduce((n,lot)=>n+lot.quantity,0),incoming:location.orders.filter(order=>order.status==='planned'&&!order.lines).reduce((n,order)=>n+order.quantity,0)}
 return !props.config.retail||legacy.stock||legacy.incoming?[legacy,...retail]:retail
})
function money(value:number):string {
  return `${formatMoney(value)} ${props.config.retail?.currency??'KRD'}`
}
function upgrade():void {
  if(props.busy||!eligibility.value.allowed)return
  emit('action',{type:'upgrade'},targetName.value==='Магазин'?'Ларёк улучшен до магазина':`Точка улучшена до «${targetName.value}»`)
}
function savePrices():void {
  if(props.busy)return
  try {
    const nextPurchase=parseMoneyInput(purchase.value),nextSale=parseMoneyInput(sale.value)
    priceError.value=''
    emit('action',{type:'set-prices',purchase:nextPurchase,sale:nextSale},'Цены точки сохранены')
  } catch(error) { priceError.value=error instanceof Error?error.message:'Проверьте цены' }
}
</script>
<template>
  <q-dialog v-model="visible" :maximized="$q.screen.lt.sm || $q.screen.height < 600" aria-labelledby="settings-title">
    <q-card class="hud-dialog column no-wrap">
      <q-card-section class="row items-center no-wrap col-auto q-py-sm">
        <h2 id="settings-title" tabindex="-1" class="text-h6 q-ma-none col ellipsis">{{ state.location?.name??'Сводка точки' }}</h2>
        <q-btn class="col-auto" flat label="Закрыть" color="primary" v-close-popup />
      </q-card-section>
      <q-separator />
      <q-card-section class="col scroll">
        <p class="text-subtitle1 text-weight-bold q-mt-none location-summary-name">{{ state.location?.name }}</p>
        <section v-if="state.location" aria-labelledby="location-now-title">
          <h3 id="location-now-title" class="text-subtitle1 text-weight-bold">Сейчас</h3>
          <p class="text-caption">Состояние точки на день {{ state.day }}. Этот срез не зависит от периода статистики.</p>
          <q-list bordered separator><q-item v-for="row in [{label:'Касса',value:state.location.cash},{label:'Зарезервировано',value:state.location.reserved},{label:'Доступно',value:available(state)},{label:'Неоплаченные начисления',value:unpaidTotal}]" :key="row.label"><q-item-section>{{ row.label }}</q-item-section><q-item-section side><strong class="text-grey-10">{{ money(row.value) }}</strong></q-item-section></q-item></q-list>
          <h4 class="text-subtitle2">Остатки и поставки</h4>
          <q-list bordered separator><q-item v-for="item in inventory" :key="item.id"><q-item-section>{{ item.name }}</q-item-section><q-item-section side class="text-grey-10">Остаток: {{ item.stock }} · В пути: {{ item.incoming }}</q-item-section></q-item><q-item v-if="!inventory.length"><q-item-section>Товаров пока нет.</q-item-section></q-item></q-list>
        </section>
        <q-separator class="q-my-lg" />
        <section aria-label="Уровень и развитие точки">
          <q-card v-if="state.location" flat bordered>
            <q-card-section>
              <h3 class="text-subtitle1 text-weight-bold q-mt-none">Уровень и развитие</h3>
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
            <q-input class="col-12 col-sm-6" outlined for="purchase-price" label="Цена закупки" :aria-invalid="feedback.prices?.invalid || undefined" aria-describedby="prices-feedback" v-model="purchase" inputmode="decimal" required :disable="busy" />
            <q-input class="col-12 col-sm-6" outlined label="Цена продажи" :aria-invalid="feedback.prices?.invalid || undefined" aria-describedby="prices-feedback" v-model="sale" inputmode="decimal" required :disable="busy" />
          </div>
          <q-btn class="q-mt-md" type="submit" label="Сохранить цены" outline color="primary" :disable="busy" />
          <q-banner v-if="priceError" role="alert" class="bg-red-1 text-negative q-mt-md">{{ priceError }}</q-banner>
          <action-feedback id="prices-feedback" :feedback="feedback.prices" :pending="activeArea === 'prices'" />
        </q-form>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<style scoped>
/* Exception: full stored names wrap only inside the scrollable summary content.
   The standard ellipsis title keeps the close control in the fixed dialog header. */
.location-summary-name{overflow-wrap:anywhere}
</style>
