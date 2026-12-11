<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { GameService } from '../app/game-service'
import { earliestDeliveryDay } from '../game-core/delivery-date'
import { demoConfig, levelDescriptor, moneyConfig } from '../game-core/game-config'
import { available, stock, type GameState } from '../game-core/game-state'
import type { Action } from '../game-core/actions'
import { IndexedDbRepository } from '../persistence/indexed-db-repository'
import ActionFeedback from '../components/action-feedback.vue'
import type { ActionFeedback as Feedback, FeedbackMap } from '../components/action-feedback'
import SvgStoreScene from '../components/svg-store-scene.vue'
import { saleAfterCommit, type CommittedSale, type CommittedVisit } from '../components/scene-presentation'
import StatisticsDialog from '../components/statistics-dialog.vue'
import LocationGrowth from '../components/location-growth.vue'
import OrderAutomation from '../components/order-automation.vue'
import ProductTable from '../components/product-table.vue'
import ProductOrder from '../components/product-order.vue'
import TimeAdvanceDialog from '../components/time-advance-dialog.vue'
import CashDialog from '../components/cash-dialog.vue'
import { formatMoney, parseMoneyInput } from '../game-core/ledger'
// Browser acceptance tests inject an isolated fixture; regular play uses config.
const testFixture = (window as Window & { __retailTestConfig?: typeof demoConfig }).__retailTestConfig
const sourceConfig = testFixture ?? demoConfig
const config = moneyConfig(sourceConfig)
const service = new GameService(new IndexedDbRepository(), sourceConfig)
const currentLevel = computed(() => levelDescriptor(config, state.value?.location?.level ?? 'kiosk'))
const $q = useQuasar()
const committedSale = ref<CommittedSale | null>(null)
const tradeDialog = ref(false), settingsDialog = ref(false), automationDialog = ref(false), statisticsDialog = ref(false)
const productsDialog = ref(false), productOrderDialog = ref(false)
const timeDialog = ref(false), suppressVisits = ref(false), clockError = ref('')
const timeSaving = ref(false), timeCancelling = ref(false)
let timeController:AbortController | null = null
function cancelTimeAdvance():void {
  if (!timeController || timeSaving.value) return
  timeCancelling.value = true
  timeController.abort()
}
const cashDialog = ref(false)
const openingDialog = ref(false), openingName = ref(''), openingCommitted = ref(false)
const openLocationOption = '__open-new-location__'
const compactDialog = computed(() => $q.screen.lt.sm || $q.screen.height < 600)
const locationOptions = computed(() => [
  {label:'Открыть точку…',value:openLocationOption},
  ...(state.value?.locations?.map(loc => ({label:`${loc.name} · ${levelDescriptor(config,loc.level??'kiosk').name}`,value:loc.id}))??[])
])
const loadFailed=ref(false)
const state = ref<GameState | null>(null); const notice = ref(''); const busy = ref(false)
const transfer = ref('400'); const quantity = ref(20); const sellQuantity = ref(10); const arrival = ref(1)
const feedback = ref<FeedbackMap>({}); const activeArea = ref('')
const tradeHidden = ref(true)
let tradeOpener:HTMLElement | null = null
async function restoreTradeFocus():Promise<void> {
  const target = tradeOpener
  if (!target || tradeDialog.value || !tradeHidden.value || busy.value) return
  await nextTick()
  if (target !== tradeOpener || !target.isConnected || tradeDialog.value || busy.value || target.hasAttribute('disabled')) return
  const anotherDialog = settingsDialog.value || automationDialog.value || statisticsDialog.value || productsDialog.value || productOrderDialog.value || timeDialog.value || cashDialog.value || openingDialog.value
  const active = document.activeElement
  // Do not move focus out of another surface opened while this one was hiding.
  if (!anotherDialog && (active === document.body || active === target || (active !== null && target.contains(active)))) {
    target.scrollIntoView({block:'nearest',inline:'nearest'})
    target.focus({preventScroll:true})
  }
  tradeOpener = null
}
function afterTradeHidden():void {
  tradeHidden.value = true
  void restoreTradeFocus()
}
watch(tradeDialog, open => {
  if (!open) return
  const active = document.activeElement
  tradeOpener = active instanceof HTMLElement ? active.closest<HTMLElement>('button, [role="button"]') ?? active : null
  tradeHidden.value = false
})
watch(busy, pending => { if (!pending) void restoreTradeFocus() })
const money = (value:number) => `${formatMoney(value)} ${config.retail?.currency??'KRD'}`
const purchasePrice = computed(() => state.value?.location?.purchasePrice ?? config.purchasePrice)
const salePrice = computed(() => state.value?.location?.salePrice ?? config.salePrice)
const deficit = computed(() => Math.max(0, quantity.value * purchasePrice.value - (state.value ? available(state.value) : 0)))
const clock = computed(() => { const hour = state.value?.hour ?? 0; return `${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.round((hour % 1) * 60)).padStart(2, '0')}` })
const areaFor = (action: Action) => (({'advance-to':'advance-days','start-trading':'sell','next-day':'day','set-prices':'prices','configure-auto':'automation','reset-demand':'demand','select-location':'selection','upgrade':'growth','open':'open'} as Partial<Record<Action['type'],string>>)[action.type] ?? action.type)
const invalid = (area: string) => feedback.value[area]?.invalid || undefined
async function openLocationDialog() {
  if(busy.value||!state.value)return
  delete feedback.value.open
  openingCommitted.value=false
  await nextTick()
  openingDialog.value=true
}
async function selectLocation(id:unknown) {
  if(busy.value||!state.value)return
  if(id===openLocationOption){await openLocationDialog();return}
  if(typeof id==='string'&&id!==state.value.selectedLocationId&&state.value.locations?.some(location=>location.id===id))
    await run({type:'select-location',id},'Точка выбрана')
}
function submitOpening() {
  if(busy.value)return
  void run({type:'open',name:openingName.value},'Точка открыта')
}
async function afterOpeningHidden() {
  if(!openingCommitted.value)return
  openingCommitted.value=false
  openingName.value=''
  await nextTick()
  document.getElementById('location-select')?.focus({preventScroll:true})
}
async function announce(message: string) { if(notice.value === message){notice.value = ''; await nextTick()} notice.value = message }
function showVisitResult(visit:CommittedVisit) {
  if(suppressVisits.value||visit.locationId!==state.value?.selectedLocationId)return
  const {result}=visit
  const location=state.value.locations?.find(item=>item.id===visit.locationId)
  const purchased=result.items.filter(item=>item.sold>0).map(item=>`${item.name} × ${item.sold}`)
  const missing=result.items.filter(item=>item.unfulfilled>0).map(item=>`${item.name} × ${item.unfulfilled}`)
  const message=result.outcome==='purchase'?`Покупка: ${purchased.join(', ')}`:result.outcome==='unavailable'?`Не хватило: ${missing.join(', ')}`:'Покупатель ушёл без покупки'
  $q.notify({type:result.outcome==='purchase'?'positive':'info',position:'top-right',group:false,timeout:2500,message,caption:result.outcome==='purchase'?`${location?.name??'Точка'} · ${money(result.amount)}`:location?.name??'Точка'})
}
function startClock() {
  if (!config.retail) return
  clockError.value = ''
  service.startClock((next, previous) => {
    state.value = next
    committedSale.value = suppressVisits.value?null:saleAfterCommit(previous,next)
  }, error => {
    clockError.value = error instanceof Error ? error.message : 'Не удалось сохранить ход времени'
    void announce(clockError.value)
  })
}
async function saveProductMarkup(action:Extract<Action, { type:'set-markup' }>):Promise<Feedback> {
  try {
    // Autosave remains editable while commits are queued by the service. Each
    // action carries its original location, so a later selection cannot retarget it.
    state.value = await service.dispatch(action)
    return { type:'success', message:'Наценка сохранена и применится при ближайшем открытии' }
  } catch (error) {
    return { type:'error', message:error instanceof Error ? error.message : 'Не удалось сохранить наценку' }
  }
}
async function orderProduct(action:Extract<Action, { type:'order-products' }>):Promise<boolean> {
  return (await run(action, 'Заказ запланирован, деньги зарезервированы')) === true
}
async function transferLegacy(direction:'in'|'out'):Promise<void> {
  if (busy.value) return
  const submittedDraft = transfer.value
  try {
    const amount = parseMoneyInput(submittedDraft)
    void run({type:'transfer',amount,direction},direction==='in'?'Касса пополнена':'Деньги переведены владельцу')
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Проверьте сумму перевода'
    feedback.value.transfer = { type:'error', message, invalid:true }
    await announce(message)
    await nextTick()
    if (tradeDialog.value && transfer.value === submittedDraft) {
      const field = document.getElementById('transfer-amount')
      field?.scrollIntoView({block:'nearest',inline:'nearest'})
      field?.focus({preventScroll:true})
    }
  }
}
async function run(action: Action, success: string) {
  if (busy.value) return
  const initiator = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const advancing = action.type === 'advance-days' || action.type === 'advance-to'
  const controller = advancing ? new AbortController() : null
  if (controller) { timeController = controller; timeSaving.value = false; timeCancelling.value = false }
  if(advancing)suppressVisits.value=true
  committedSale.value = null
  const area = areaFor(action); activeArea.value = area; busy.value = true; delete feedback.value[area]
  let failed = false; let fieldError = false
  try {
    const previous = state.value!
    const next = await service.dispatch(action, controller?.signal, advancing ? () => { timeSaving.value = true } : undefined)
    suppressVisits.value = advancing
    state.value = next
    if (!advancing) committedSale.value = saleAfterCommit(previous, next)
    if (advancing) {
      timeDialog.value = false
    }
    if (action.type === 'open') {
      openingCommitted.value=true
      openingDialog.value=false
    }
    if (!config.retail && (action.type === 'transfer' || action.type === 'order')) tradeDialog.value = false
    await nextTick()
    suppressVisits.value = false
    if (action.type === 'select-location' || action.type === 'open') feedback.value = {}
    // Success remains an internal completion signal for the submitted form.
    // Errors in other operations stay available until that operation is retried.
    feedback.value[area] = { message: success, type: 'success' }
    if (action.type !== 'select-location') $q.notify({type:'positive',message:success,timeout:2500})
    await announce(success)
  } catch (e) {
    failed = true
    const cancelled = advancing && e instanceof DOMException && e.name === 'AbortError'
    if (cancelled) {
      timeDialog.value = false
      delete feedback.value[area]
      await announce('Перемотка отменена')
    } else {
      const message = e instanceof Error ? e.message : 'Ошибка сохранения'
      fieldError = !/сохран|хранилищ|другой вкладке/i.test(message)
      feedback.value[area] = { message, type: 'error', invalid: fieldError }
      await announce(message)
    }
  } finally {
    if (controller === timeController) { timeController = null; timeSaving.value = false; timeCancelling.value = false }
    busy.value = false; activeArea.value = ''; await nextTick()
    suppressVisits.value=false
    const active = document.activeElement
    if (active === document.body || active === initiator || !active?.isConnected) {
      let target: HTMLElement | null = initiator?.isConnected ? initiator : null
      const errorFields: Record<string,string> = {transfer:'transfer-amount',order:'order-quantity',sell:'sell-quantity',prices:'purchase-price',automation:'auto-minimum',simulate:'simulation-days'}
      if (failed && fieldError && errorFields[area]) target = document.getElementById(errorFields[area])
      else if (advancing && !timeDialog.value) target = document.getElementById('time-launcher')
      else if (!failed && action.type === 'open') target = document.getElementById('location-select')
      else if (!failed && action.type === 'start-trading') target = document.getElementById('sell-quantity')
      else if (!failed && action.type === 'upgrade') target = document.getElementById('settings-title')
      target?.focus({preventScroll:failed || target===initiator})
      if(failed)document.getElementById(`${area}-feedback`)?.scrollIntoView({block:'nearest'})
    }
  }
  return !failed
}
watch(() => state.value && earliestDeliveryDay(state.value.day,state.value.hour,config), earliest => { if (earliest !== null && earliest !== undefined && arrival.value < earliest) arrival.value = earliest })
async function initialize(){if(busy.value)return;const retry=loadFailed.value;busy.value=true;suppressVisits.value=true;committedSale.value=null;service.stopClock();loadFailed.value=false;notice.value='';try{state.value=await service.initialize();arrival.value=earliestDeliveryDay(state.value.day,state.value.hour,config);startClock()}catch{loadFailed.value=true;notice.value='Не удалось открыть сохранение. Проверьте доступ к хранилищу браузера.'}finally{busy.value=false;await nextTick();suppressVisits.value=false;if(retry && document.activeElement===document.body)document.getElementById(loadFailed.value?'retry-loading':state.value?.location?(config.retail?'cash-hud-launcher':'trade-launcher'):'open-location')?.focus({preventScroll:loadFailed.value})}}
function stopSessionClock() { service.stopClock();suppressVisits.value=true }
function resumeCachedPage(event:PageTransitionEvent) {
  if (event.persisted && service.state && !clockError.value) {
    state.value = service.state
    committedSale.value = null
    void nextTick(()=>{suppressVisits.value=false})
    startClock()
  }
}
onMounted(() => {
  window.addEventListener('pagehide', stopSessionClock)
  window.addEventListener('pageshow', resumeCachedPage)
  void initialize()
})
onBeforeUnmount(() => {
  service.stopClock()
  window.removeEventListener('pagehide', stopSessionClock)
  window.removeEventListener('pageshow', resumeCachedPage)
})
</script>
<template>
  <q-layout view="hHh lpr fFf" container class="game-layout bg-grey-1 text-grey-10">
    <q-header class="bg-white text-grey-10" bordered>
      <q-toolbar class="hud-toolbar hud-toolbar-modern q-px-md">
        <div class="hud-account">
          <q-input dense outlined readonly hide-bottom-space label="Личный счёт" :model-value="state ? formatMoney(state.owner) : '…'" :suffix="config.retail?.currency??'KRD'" />
          <span v-if="state&&config.retail" data-testid="owner" class="sr-only" aria-hidden="true">{{ formatMoney(state.owner) }}</span>
        </div>
        <q-select for="location-select" class="hud-location" dense outlined label="Выбранная точка" :model-value="state?.selectedLocationId??null" :options="locationOptions" emit-value map-options :display-value="state?.location ? undefined : 'Точка не открыта'" :disable="busy||!state" @update:model-value="selectLocation" />
        <div class="hud-toolbar-space" />
        <q-btn v-if="state" id="time-launcher" data-testid="game-clock" class="hud-time" flat color="primary" no-caps padding="12px 8px" :label="`День ${state.day} · ${clock}`" :aria-label="`День ${state.day} · ${clock}. Перемотать время`" aria-haspopup="dialog" @click="timeDialog = true" />
      </q-toolbar>
    </q-header>
    <q-page-container>
      <q-page :style-fn="offset => ({ height: `calc(100dvh - ${offset}px)`, minHeight: '0' })" class="column no-wrap q-pa-md hud-page" :class="{ 'hud-page-modern':config.retail }">
        <p :role="notice ? 'status' : undefined" aria-live="polite" aria-atomic="true" class="sr-only">{{ notice }}</p>
        <template v-if="!state">
          <div class="col column flex-center q-gutter-md">
            <h2 class="text-h6 q-ma-none">Открываем ваш магазин</h2>
            <q-banner v-if="loadFailed" class="bg-red-1 text-negative">{{ notice }}<template #action><q-btn id="retry-loading" label="Повторить загрузку" color="primary" :disable="busy" @click="initialize" /></template></q-banner>
            <template v-else><q-spinner color="primary" size="40px" /><p>Загрузка игры…</p></template>
          </div>
        </template>
        <template v-else>
          <q-banner v-if="clockError" role="alert" class="bg-red-1 text-negative q-mb-sm">{{ clockError }}<template #action><q-btn label="Загрузить сохранение" color="primary" :disable="busy" @click="initialize" /></template></q-banner>
          <section v-if="!config.retail" aria-label="Ресурсы" class="row q-col-gutter-sm hud-metrics">
            <div v-for="metric in [{label:'Личный счёт',id:'owner',value:state.owner},{label:'Касса точки',id:'cash',value:state.location?.cash??0},{label:'Чай на складе',id:'stock',value:stock(state)}]" :key="metric.id" class="col-4 col-sm-3"><q-card flat bordered class="q-pa-sm"><div class="text-caption text-grey-7">{{ metric.label }}</div><strong :data-testid="metric.id" class="text-h6">{{ metric.value }}</strong></q-card></div>
            <div class="col-12 col-sm-3"><q-card flat bordered class="q-pa-sm reserve-card"><div class="text-caption text-grey-7">Доступно · резерв</div><strong class="text-h6"><span data-testid="available">{{ available(state) }}</span> · <span data-testid="reserved">{{ state.location?.reserved ?? 0 }}</span></strong></q-card></div>
          </section>
          <div class="col column no-wrap scene-region">
          <SvgStoreScene class="col q-my-sm" :state="state" :notice="notice" :config="config" :sale="committedSale" :busy="busy" :suppress-visits="suppressVisits" @cash="cashDialog = true" @visit-result="showVisitResult">
            <template #actions>
              <q-btn v-if="config.retail?.products.length" id="products-launcher" class="bg-white" label="Товары" color="primary" outline no-caps aria-haspopup="dialog" @click="productsDialog = true" />
              <q-btn v-if="!config.retail" id="trade-launcher" class="bg-white" label="Торговля" color="primary" outline no-caps aria-haspopup="dialog" @click="tradeDialog = true" />
              <q-btn class="bg-white" label="Автозаказ" color="primary" outline no-caps aria-haspopup="dialog" @click="automationDialog = true" />
              <q-btn id="statistics-launcher" class="bg-white" label="Статистика" color="primary" outline no-caps aria-haspopup="dialog" @click="statisticsDialog = true" />
            </template>
            <template v-if="!state.location" #opening>
              <q-card flat class="q-pa-md opening-card bg-white text-grey-10"><p class="q-mb-md">Стоимость открытия — {{ money(config.openingCost) }}</p><q-btn id="open-location" class="full-width" label="Открыть ларёк" color="primary" :disable="busy" aria-haspopup="dialog" @click="openLocationDialog" /></q-card>
            </template>
          </SvgStoreScene>
          <q-btn v-if="state.location" id="location-summary-launcher" class="location-summary" outline color="primary" no-caps :aria-label="`Сводка точки ${state.location.name}`" aria-haspopup="dialog" :disable="busy" @click="settingsDialog=true"><span class="ellipsis">Сводка · {{ state.location.name }}</span></q-btn>
          </div>
          <q-dialog v-model="openingDialog" :maximized="compactDialog" :persistent="activeArea==='open'" aria-labelledby="opening-title" @hide="afterOpeningHidden">
            <q-card class="opening-dialog column no-wrap">
              <q-card-section><h2 id="opening-title" class="text-h6 q-ma-none">Открыть точку</h2></q-card-section>
              <q-form class="column no-wrap col" :aria-busy="activeArea==='open'" @submit="submitOpening">
                <q-card-section class="col scroll q-pt-none">
                  <q-input for="opening-name" v-model="openingName" outlined autofocus label="Имя точки" :rules="[value=>!!String(value??'').trim()||'Введите имя точки']" :disable="busy" :aria-invalid="feedback.open?.invalid||undefined" :aria-describedby="feedback.open?.type==='error'?'open-feedback':undefined" />
                  <q-banner v-if="feedback.open?.type==='error'" id="open-feedback" role="alert" class="bg-red-1 text-negative">{{ feedback.open.message }}</q-banner>
                </q-card-section>
                <q-card-actions align="right" class="q-pa-md q-pt-none">
                  <q-btn flat label="Отмена" color="primary" padding="12px 16px" :disable="busy" v-close-popup />
                  <q-btn type="submit" :label="`Открыть · ${money(config.openingCost)}`" color="primary" padding="12px 16px" :loading="activeArea==='open'" :disable="busy" />
                </q-card-actions>
              </q-form>
            </q-card>
          </q-dialog>
          <nav v-if="!state.location" aria-label="Отчёты" class="row justify-end q-gutter-sm"><q-btn id="statistics-launcher" label="Статистика" flat color="primary" aria-haspopup="dialog" @click="statisticsDialog = true" /></nav>
          <action-feedback id="selection-feedback" :feedback="feedback.selection?.type==='error' ? feedback.selection : undefined" />
          <ProductTable v-model="productsDialog" :state="state" :config="config" :busy="busy" :pending="activeArea === 'set-markup'" :save-markup="saveProductMarkup" :order-product="orderProduct" v-bind="feedback['order-products'] ? { orderFeedback:feedback['order-products']! } : {}" :order-pending="activeArea === 'order-products'" @action="run" @order="productOrderDialog = true" />
          <ProductOrder v-model="productOrderDialog" :state="state" :config="config" :busy="busy" v-bind="feedback['order-products'] ? { feedback:feedback['order-products']! } : {}" :pending="activeArea === 'order-products'" @action="run" />
          <TimeAdvanceDialog v-model="timeDialog" :state="state" :config="config" :busy="busy" v-bind="feedback['advance-days'] ? { feedback:feedback['advance-days']! } : {}" :pending="activeArea === 'advance-days'" :saving="timeSaving" :cancelling="timeCancelling" @cancel="cancelTimeAdvance" @action="run" />
          <CashDialog v-model="cashDialog" :state="state" :config="config" :busy="busy" v-bind="feedback.transfer ? { feedback:feedback.transfer } : {}" :pending="activeArea === 'transfer'" @action="run" />
          <q-dialog v-if="!config.retail" v-model="tradeDialog" :maximized="compactDialog" aria-labelledby="trade-title" @hide="afterTradeHidden">
            <q-card class="hud-dialog column no-wrap">
              <q-card-section class="row items-center no-wrap q-py-sm"><h2 id="trade-title" class="text-h6 q-ma-none col">Торговля</h2><q-btn flat label="Закрыть" color="primary" v-close-popup /></q-card-section><q-separator />
              <q-card-section v-if="state.location" class="col scroll">
                <div class="text-caption text-grey-7 q-mb-md">{{ currentLevel.name }} · {{ state.location.name }} · {{ clock }} · Закупка {{ purchasePrice }}, продажа {{ salePrice }}</div>
                <div class="row q-col-gutter-lg">
                  <q-form class="col-12 col-md-4" :aria-busy="activeArea==='transfer'" @submit="transferLegacy('in')">
                    <h3 class="text-subtitle1 text-weight-bold q-mt-none">Деньги</h3>
                    <q-input for="transfer-amount" outlined v-model="transfer" type="text" inputmode="decimal" required label="Сумма перевода" :aria-invalid="invalid('transfer')" aria-describedby="transfer-feedback transfer-help" />
                    <div class="row q-gutter-sm q-mt-sm"><q-btn type="submit" label="Пополнить кассу" color="primary" :disable="busy" /><q-btn label="Забрать себе" outline color="primary" :disable="busy" @click="transferLegacy('out')" /></div>
                    <p id="transfer-help" class="text-caption q-mt-md">Личный счёт: {{ state.owner }} · Можно забрать из кассы: {{ available(state) }}</p><action-feedback id="transfer-feedback" :feedback="feedback.transfer" :pending="activeArea==='transfer'" />
                  </q-form>
                  <q-form class="col-12 col-md-4" :aria-busy="activeArea==='order'" @submit="run({type:'order',quantity:Number(quantity),arrivalDay:Number(arrival)},'Заказ запланирован, деньги зарезервированы')">
                    <h3 class="text-subtitle1 text-weight-bold q-mt-none">Заказ поставщику</h3><q-input for="order-quantity" outlined v-model.number="quantity" type="number" min="1" required label="Количество чая" :aria-invalid="invalid('order')" aria-describedby="order-feedback" /><q-input class="q-mt-sm" outlined v-model.number="arrival" type="number" :min="earliestDeliveryDay(state.day,state.hour,config)" required label="День прибытия" :aria-invalid="invalid('order')" aria-describedby="order-feedback" />
                    <p class="q-mt-md">Стоимость: {{ quantity * purchasePrice }} <span v-if="deficit" class="text-negative">· не хватает {{ deficit }}</span></p><q-btn type="submit" label="Подтвердить заказ" color="primary" :disable="busy" /><action-feedback id="order-feedback" :feedback="feedback.order" :pending="activeArea==='order'" />
                  </q-form>
                  <q-form v-if="!config.retail" class="col-12 col-md-4" :aria-busy="activeArea==='sell'" @submit="run({type:'sell',quantity:Number(sellQuantity)},'Продажа проведена')">
                    <h3 class="text-subtitle1 text-weight-bold q-mt-none">Продажа</h3><p v-if="state.hour < (config.tradeStart??10) || state.hour >= (config.tradeEnd??18)">Продажи доступны в торговые часы.</p><q-btn v-if="state.hour < (config.tradeStart??10)" outline class="q-mb-md" label="Начать торговый день" color="primary" :disable="busy" @click="run({type:'start-trading'},'Торговый день начался')" /><q-input for="sell-quantity" outlined v-model.number="sellQuantity" type="number" min="1" required label="Количество чая" :aria-invalid="invalid('sell')" aria-describedby="sell-feedback sell-help" /><q-btn class="q-mt-md" type="submit" label="Продать" color="primary" :disable="busy || state.hour < (config.tradeStart??10) || state.hour >= (config.tradeEnd??18)" /><p id="sell-help" class="text-caption q-mt-md">Доступно для продажи: {{ stock(state) }}</p><action-feedback id="sell-feedback" :feedback="feedback.sell" :pending="activeArea==='sell'" />
                  </q-form>
                </div>
                <q-separator class="q-my-lg" /><h3 class="text-subtitle1 text-weight-bold">Следующий день</h3><p>Плановые поставки будут приняты утром.</p><q-btn outline color="primary" label="Перейти к следующему дню" :disable="busy" @click="run({type:'next-day'},'Наступил следующий день')" /><action-feedback id="day-feedback" :feedback="feedback.day" :pending="activeArea==='day'" />
              </q-card-section>
            </q-card>
          </q-dialog>
          <location-growth v-if="state.location" v-model="settingsDialog" :state="state" :busy="busy" :config="config" :feedback="feedback" :active-area="activeArea" @action="run" @products="productsDialog = true" />
          <order-automation v-if="state.location" v-model="automationDialog" :key="state.selectedLocationId ?? ''" :state="state" :config="config" :busy="busy" :feedback="feedback" :active-area="activeArea" @action="run" />
          <StatisticsDialog v-model="statisticsDialog" :state="state" :busy="busy" :config="config" :feedback="feedback" :active-area="activeArea" @action="run" />
        </template>
      </q-page>
    </q-page-container>
  </q-layout>
</template>
<style>
/* Exception: bounded viewport and scene/HUD composition; controls use Quasar. */
html,body,#q-app{height:100%;width:100%;margin:0}
.game-layout{height:100vh;height:100dvh;min-height:0!important}
.hud-page{min-width:0;gap:0;overflow:hidden}
.hud-toolbar{min-height:52px}
.hud-metrics{flex-shrink:0}
.hud-dialog{width:1080px;max-width:96vw!important;max-height:92dvh!important;min-height:0}
.q-dialog__inner--maximized>.hud-dialog{max-width:100vw!important;max-height:100dvh!important;height:100dvh}
.hud-dialog>.scroll{min-height:0;overscroll-behavior:contain}
.opening-card{max-width:340px}
/* Exception: long historical calculation evidence needs readable wrapping. */
.evidence-table .evidence-cell{white-space:normal;min-width:280px;max-width:480px;overflow-wrap:anywhere}
/* Exception: the installed Quasar package has no visually-hidden live-region utility. */
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
@media(max-width:599px){.hud-page{padding:10px}.hud-toolbar{padding:0 10px}.hud-toolbar h1{font-size:14px}.hud-metrics .text-caption{font-size:11px}.hud-metrics .text-h6{font-size:19px;line-height:1.3}.reserve-card{display:flex;justify-content:space-between;align-items:center;padding-top:4px;padding-bottom:4px}}
@media(max-height:500px){.hud-page{padding:6px 10px}.hud-toolbar{min-height:40px}.hud-metrics .q-card{padding:3px 8px}.hud-metrics .text-h6{font-size:17px;line-height:1.2}.hud-metrics .text-caption{font-size:10px;line-height:1.3}}
@media(max-width:499px) and (max-height:500px){.hud-page [data-testid="store-scene"]{margin-top:4px!important;margin-bottom:4px!important}.hud-metrics{margin-top:-4px}.hud-metrics>div{padding-top:4px}}
/* Exception: scene/HUD composition keeps the play area and every action in one viewport. */
.hud-toolbar-modern{display:grid;grid-template-columns:minmax(0,max-content) minmax(0,max-content) minmax(0,1fr) auto;gap:12px;padding:clamp(2px,1dvh,6px) 16px;min-height:0}
.hud-account,.hud-location{min-width:0}
.hud-account{width:max-content;max-width:100%}
.hud-account .q-field__native{width:12ch;min-width:0}
.hud-location{width:max-content;max-width:100%;justify-self:start}
.hud-location .q-field__native>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.scene-region{position:relative;min-height:0;min-width:0;--scene-actions-width:clamp(104px,15vw,184px)}
/* Exception: the summary is a HUD anchor below the selected facade, not a row
   taken away from the bounded scene; its standard QBtn stays keyboard reachable. */
.location-summary{position:absolute;bottom:0;left:50%;transform:translateX(-50%);max-width:calc(100% - 16px);min-height:44px}
.location-summary .q-btn__content{flex-wrap:nowrap;min-width:0}
/* Exception: a short narrow scene shares its bottom edge with the HUD rail;
   reserve that rail's width so the summary can never cover another action. */
@media(max-width:599px) and (max-height:500px){.location-summary{left:calc((100% - var(--scene-actions-width) - 16px)/2);max-width:calc(100% - var(--scene-actions-width) - 24px)}}
.opening-dialog{width:420px;max-width:96vw!important;max-height:92dvh!important;min-height:0}
.opening-dialog>.q-form,.opening-dialog .scroll{min-height:0}
.q-dialog__inner--maximized>.opening-dialog{max-width:100vw!important;max-height:100dvh!important;height:100dvh}
.hud-time{min-height:44px}
.hud-page-modern{padding:clamp(2px,1dvh,8px) 16px}
.hud-page-modern [data-testid="store-scene"]{margin-top:clamp(4px,1dvh,8px)!important;margin-bottom:clamp(4px,1dvh,8px)!important}
@media(max-width:767px){.hud-toolbar-modern{gap:8px;padding-inline:10px}.hud-page-modern{padding-inline:10px}}
@media(max-width:499px){.hud-toolbar-modern{grid-template-columns:minmax(0,1fr) auto;gap:4px 8px}.hud-toolbar-modern .hud-account{grid-column:1;grid-row:1}.hud-toolbar-modern .hud-location{grid-column:1/-1;grid-row:2}.hud-toolbar-modern .hud-time{grid-column:2;grid-row:1}.hud-toolbar-space{display:none}.hud-page-modern{padding-inline:8px}.hud-account .text-subtitle1{font-size:15px}}

</style>
