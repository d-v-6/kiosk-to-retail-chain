<script setup lang="ts">
import DialogHeader from '../components/dialog-header.vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { GameService } from '../app/game-service'
import { installGameDebug } from '../app/game-debug'
import { startingStockQuote } from '../game-core/starting-stock'
import { earliestDeliveryDay } from '../game-core/delivery-date'
import { demoConfig, levelDescriptor, moneyConfig, tradingHours } from '../game-core/game-config'
import { available, stock, type GameState } from '../game-core/game-state'
import type { Action } from '../game-core/actions'
import { IndexedDbRepository } from '../persistence/indexed-db-repository'
import ActionFeedback from '../components/action-feedback.vue'
import type { ActionFeedback as Feedback, FeedbackMap } from '../components/action-feedback'
import SvgStoreScene from '../components/svg-store-scene.vue'
import SceneNoticeStack from '../components/scene-notice-stack.vue'
import { visitNoticeContent } from '../components/scene-notices'
import { saleAfterCommit, type CommittedSale, type CommittedVisit } from '../components/scene-presentation'
import StatisticsDialog from '../components/statistics-dialog.vue'
import OrderAutomation from '../components/order-automation.vue'
import ProductTable from '../components/product-table.vue'
import ProductOrder from '../components/product-order.vue'
import TimeAdvanceDialog from '../components/time-advance-dialog.vue'
import CashDialog from '../components/cash-dialog.vue'
import GameMenu from '../components/game-menu.vue'
import DeliveryDaySelect from '../components/delivery-day-select.vue'
import { formatMoney, parseMoneyInput } from '../game-core/ledger'
// Browser acceptance tests inject an isolated fixture; regular play uses config.
const testFixture = (window as Window & { __retailTestConfig?: typeof demoConfig }).__retailTestConfig
const sourceConfig = testFixture ?? demoConfig
const config = moneyConfig(sourceConfig)
const salesHours = tradingHours(config)
const formatSalesHour = (hour:number) => {
  const minute = Math.round(hour * 60)
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
}
const salesHoursRange = `${formatSalesHour(salesHours.start)}–${formatSalesHour(salesHours.end)}`
const service = new GameService(new IndexedDbRepository(), sourceConfig)
const currentLevel = computed(() => levelDescriptor(config, state.value?.location?.level ?? 'kiosk', state.value?.location))
const $q = useQuasar()
const committedSale = ref<CommittedSale | null>(null)
const sceneNotices=ref<InstanceType<typeof SceneNoticeStack>|null>(null)
const tradeDialog = ref(false), automationDialog = ref(false), statisticsDialog = ref(false)
const productsDialog = ref(false), productOrderDialog = ref(false)
const menuDialog = ref(false)
const sessionPause = ref<GameService['pauseState']>('running')
const menuTransition = ref(false), resetPending = ref(false), menuError = ref(''), resetVersion = ref(0)
const gamePaused = computed(() => sessionPause.value !== 'running')
let menuOpener:HTMLElement|null = null
let pageDisposed = false
let removeGameDebug = ():void => {}
const timeDialog = ref(false), suppressVisits = ref(false), clockError = ref('')
const timeSaving = ref(false), timeCancelling = ref(false)
let timeController:AbortController | null = null
function cancelTimeAdvance():void {
  if (!timeController || timeSaving.value) return
  timeCancelling.value = true
  timeController.abort()
}
const cashDialog = ref(false)
const includeStartingStock = ref(false)
const canBuyStartingStock = computed(() => !!state.value?.startingStockEligible && !!config.startingKiosk && !(state.value.locations?.length))
const starterQuote = computed(() => startingStockQuote(config))
const starterFunds = computed(() => state.value ? Math.max(0,state.value.owner-config.openingCost) : 0)
const starterCash = computed(() => starterFunds.value-starterQuote.value.amount)
const startingExpenses = computed(() => config.startingKiosk?.dailyExpense ?? 0)
const openingDialog = ref(false), openingName = ref(''), openingCommitted = ref(false)
const openLocationOption = '__open-new-location__'
const locationOptions = computed(() => [
  {label:'Открыть точку',value:openLocationOption},
  ...(state.value?.locations?.map(loc => ({label:`${loc.name} · ${levelDescriptor(config,loc.level??'kiosk').name}`,value:loc.id}))??[])
])
const loadFailed=ref(false)
const state = ref<GameState | null>(null); const notice = ref(''); const busy = ref(false)
watch(()=>[state.value?.selectedLocationId,resetVersion.value,suppressVisits.value] as const,([location,version,suppressed],[previousLocation,previousVersion])=>{
  if(suppressed||location!==previousLocation||version!==previousVersion)sceneNotices.value?.clear()
},{flush:'sync'})
const transfer = ref('400'); const quantity = ref(20); const sellQuantity = ref(10); const arrival = ref<number|string|null>(1)
const earliestArrival = computed(() => {
  if (!state.value) return null
  try { return earliestDeliveryDay(state.value.day,state.value.hour,config) } catch { return null }
})
const validLegacyArrival = computed(() => typeof arrival.value === 'number' && Number.isSafeInteger(arrival.value) && earliestArrival.value !== null && arrival.value >= earliestArrival.value)
const legacyPurchase = ref(String(config.purchasePrice)), legacySale = ref(String(config.salePrice))
const legacyPriceError = ref(''), legacyPriceField = ref('')
const feedback = ref<FeedbackMap>({}); const activeArea = ref('')
const tradeHidden = ref(true)
let tradeOpener:HTMLElement | null = null
async function restoreTradeFocus():Promise<void> {
  const target = tradeOpener
  if (!target || tradeDialog.value || !tradeHidden.value || busy.value) return
  await nextTick()
  if (target !== tradeOpener || !target.isConnected || tradeDialog.value || busy.value || target.hasAttribute('disabled')) return
  const anotherDialog = menuDialog.value || automationDialog.value || statisticsDialog.value || productsDialog.value || productOrderDialog.value || timeDialog.value || cashDialog.value || openingDialog.value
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
watch(() => state.value?.selectedLocationId, () => {
  legacyPurchase.value = String(purchasePrice.value)
  legacySale.value = String(salePrice.value)
  legacyPriceError.value = ''
  legacyPriceField.value = ''
})
const deficit = computed(() => Math.max(0, quantity.value * purchasePrice.value - (state.value ? available(state.value) : 0)))
const clock = computed(() => { const hour = state.value?.hour ?? 0; return `${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.round((hour % 1) * 60)).padStart(2, '0')}` })
const areaFor = (action: Action) => (({'advance-to':'advance-days','start-trading':'sell','next-day':'day','set-prices':'prices','configure-auto':'automation','reset-demand':'demand','select-location':'selection','upgrade':'growth','open':'open'} as Partial<Record<Action['type'],string>>)[action.type] ?? action.type)
const invalid = (area: string) => feedback.value[area]?.invalid || undefined
async function openLocationDialog() {
  if(busy.value||!state.value)return
  delete feedback.value.open
  openingCommitted.value=false
  includeStartingStock.value=false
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
  void run({type:'open',name:openingName.value,...(includeStartingStock.value&&canBuyStartingStock.value?{startingStock:true}:{})},includeStartingStock.value&&canBuyStartingStock.value?'Точка открыта, первая закупка оплачена и получена':'Точка открыта')
}
async function afterOpeningHidden() {
  if(!openingCommitted.value)return
  openingCommitted.value=false
  openingName.value=''
  await nextTick()
  document.getElementById('location-select')?.focus({preventScroll:true})
}
async function announce(message: string) { if(notice.value === message){notice.value = ''; await nextTick()} notice.value = message }
async function openMenu():Promise<void> {
  if (!state.value || menuDialog.value || menuTransition.value) return
  const active = document.activeElement
  menuOpener = active instanceof HTMLElement ? active.closest<HTMLElement>('button,[role="button"]') ?? active : document.getElementById('menu-launcher')
  menuError.value = ''
  menuTransition.value = true
  const pausing = service.pause()
  sessionPause.value = service.pauseState
  try {
    await pausing
    if (pageDisposed) return
    sessionPause.value = service.pauseState
    menuDialog.value = true
  } catch (error) {
    if (pageDisposed) return
    sessionPause.value = service.pauseState
    const message = error instanceof Error ? error.message : 'Не удалось поставить игру на паузу'
    await announce(message)
    $q.notify({type:'negative',message,timeout:2500})
  } finally { if (!pageDisposed) menuTransition.value = false }
}
function closeMenu():void {
  if (!menuDialog.value || menuTransition.value || resetPending.value) return
  // Resume after QDialog has fully hidden, so scene timers stay frozen behind it.
  menuTransition.value = true
  menuDialog.value = false
}
async function afterMenuHidden():Promise<void> {
  if (pageDisposed || !menuTransition.value || menuDialog.value) return
  const resuming = service.resume()
  sessionPause.value = service.pauseState
  try {
    await resuming
    if (pageDisposed) return
    sessionPause.value = service.pauseState
    menuTransition.value = false
    await nextTick()
    const target = menuOpener?.isConnected ? menuOpener : document.getElementById('menu-launcher')
    if (!menuDialog.value && !gamePaused.value && target && !target.hasAttribute('disabled')) {
      target.scrollIntoView({block:'nearest',inline:'nearest'})
      target.focus({preventScroll:true})
    }
    menuOpener = null
  } catch (error) {
    if (pageDisposed) return
    sessionPause.value = service.pauseState
    menuTransition.value = false
    menuError.value = error instanceof Error ? error.message : 'Не удалось продолжить игру'
    menuDialog.value = true
  }
}
async function resetGame():Promise<void> {
  if (!menuDialog.value || resetPending.value || menuTransition.value) return
  resetPending.value = true
  menuError.value = ''
  try {
    const next = await service.reset()
    if (pageDisposed) return
    suppressVisits.value = true
    committedSale.value = null
    state.value = next
    feedback.value = {}
    activeArea.value = ''
    tradeDialog.value = automationDialog.value = statisticsDialog.value = false
    productsDialog.value = productOrderDialog.value = timeDialog.value = cashDialog.value = openingDialog.value = false
    openingName.value = ''
    transfer.value = '400'
    quantity.value = 20
    sellQuantity.value = 10
    arrival.value = earliestArrival.value
    sessionPause.value = service.pauseState
    // Register the new live session while still paused. Resume supplies its fresh origin.
    startClock()
    resetVersion.value++
    await nextTick()
    suppressVisits.value = false
    const message = 'Новая игра начата'
    $q.notify({type:'positive',message,timeout:2500})
    await announce(message)
  } catch (error) {
    if (pageDisposed) return
    menuError.value = `Не удалось сбросить игру: ${error instanceof Error ? error.message : 'Ошибка сохранения'}`
    await announce(menuError.value)
  } finally { if (!pageDisposed) resetPending.value = false }
}
function showVisitResult(visit:CommittedVisit) {
  if(suppressVisits.value||visit.locationId!==state.value?.selectedLocationId)return
  sceneNotices.value?.show(visitNoticeContent(visit.result,money))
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
function connectGameDebug():void {
  removeGameDebug()
  if (pageDisposed) return
  removeGameDebug = installGameDebug(service, next => {
    const previous = state.value
    if (pageDisposed || loadFailed.value || !previous || next.revision <= previous.revision) return
    // Publishing the immutable committed snapshot lets SvgStoreScene run its
    // existing visitsAfterCommit boundary once, including visits without sales.
    // Use the last published UI state rather than a snapshot captured before a
    // potentially queued debug operation.
    state.value = next
    committedSale.value = suppressVisits.value ? null : saleAfterCommit(previous,next)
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
async function saveLegacyPrices():Promise<void> {
  if (busy.value) return
  let field = 'purchase-price'
  try {
    const purchase = parseMoneyInput(legacyPurchase.value)
    if (purchase <= 0) throw new Error('Укажите положительную цену закупки')
    field = 'sale-price'
    const sale = parseMoneyInput(legacySale.value)
    if (sale <= 0) throw new Error('Укажите положительную цену продажи')
    legacyPriceError.value = ''
    legacyPriceField.value = ''
    await run({type:'set-prices',purchase,sale},'Цены точки сохранены')
  } catch (error) {
    legacyPriceError.value = error instanceof Error ? error.message : 'Проверьте цены'
    legacyPriceField.value = field
    await announce(legacyPriceError.value)
    await nextTick()
    if (tradeDialog.value) {
      const input = document.getElementById(field)
      input?.scrollIntoView({block:'nearest',inline:'nearest'})
      input?.focus({preventScroll:true})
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
      else if (!failed && action.type === 'upgrade') target = document.getElementById('cash-dialog-title')
      target?.focus({preventScroll:failed || target===initiator})
      if(failed)document.getElementById(`${area}-feedback`)?.scrollIntoView({block:'nearest'})
    }
  }
  return !failed
}
watch(earliestArrival, earliest => { if (earliest === null || typeof arrival.value !== 'number' || arrival.value < earliest) arrival.value = earliest })
async function initialize(){
  if(busy.value)return
  const retry=loadFailed.value
  busy.value=true;suppressVisits.value=true;committedSale.value=null
  removeGameDebug();service.stopClock();loadFailed.value=false;notice.value=''
  try{
    const next=await service.initialize()
    if(pageDisposed)return
    state.value=next
    arrival.value=earliestArrival.value
    startClock();connectGameDebug()
  }catch{
    if(pageDisposed)return
    loadFailed.value=true;notice.value='Не удалось открыть сохранение. Проверьте доступ к хранилищу браузера.'
  }finally{
    if(!pageDisposed){
      busy.value=false;await nextTick();suppressVisits.value=false
      if(retry && document.activeElement===document.body)document.getElementById(loadFailed.value?'retry-loading':state.value?.location?(config.retail?'cash-hud-launcher':'trade-launcher'):'open-location')?.focus({preventScroll:loadFailed.value})
    }
  }
}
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
  pageDisposed = true
  removeGameDebug()
  service.stopClock()
  window.removeEventListener('pagehide', stopSessionClock)
  window.removeEventListener('pageshow', resumeCachedPage)
})
</script>
<template>
  <q-layout view="hHh lpr fFf" container class="game-layout bg-grey-1 text-grey-10">
    <q-header class="bg-white text-grey-10" bordered>
      <q-toolbar class="hud-toolbar hud-toolbar-modern q-px-md">
        <q-btn id="menu-launcher" class="hud-menu" flat round dense color="primary" icon="sym_r_menu" aria-label="Меню" aria-haspopup="dialog" :disable="menuTransition || menuDialog || !state" @click="openMenu"><q-tooltip>Меню</q-tooltip></q-btn>
        <div data-testid="sales-hours" class="hud-sales-hours" role="group" aria-label="Режим продаж">
          <div class="text-caption text-grey-7">Продажи</div>
          <div data-testid="sales-hours-range" class="text-no-wrap hud-account-value">{{ salesHoursRange }}</div>
        </div>
        <div class="hud-account">
          <q-card flat class="text-right" role="group" aria-label="Личный счёт">
            <div class="text-caption text-grey-7">Личный счёт</div>
            <div class="text-no-wrap hud-account-value">{{ state ? formatMoney(state.owner) : '…' }} {{ config.retail?.currency??'KRD' }}</div>
          </q-card>
          <span v-if="state&&config.retail" data-testid="owner" class="sr-only" aria-hidden="true">{{ formatMoney(state.owner) }}</span>
        </div>
      </q-toolbar>
    </q-header>
    <q-page-container>
      <q-page :style-fn="offset => ({ height: `calc(100dvh - ${offset}px)`, minHeight: '0' })" class="column no-wrap q-pa-none hud-page" :class="{ 'hud-page-modern':config.retail }">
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
          <SvgStoreScene class="col" :state="state" :notice="notice" :config="config" :scene-customers="() => service.sceneCustomers()" :sale="committedSale" :busy="busy || gamePaused" :paused="gamePaused" :suppress-visits="suppressVisits" @cash="cashDialog = true" @visit-result="showVisitResult">
            <template #notifications><SceneNoticeStack ref="sceneNotices" :paused="gamePaused" /></template>
            <template #point-selection>
              <q-select for="location-select" class="hud-location bg-white rounded-borders" color="primary" dense outlined label="Выбранная точка" :model-value="state.selectedLocationId??null" :options="locationOptions" emit-value map-options :display-value="state.location ? undefined : 'Точка не открыта'" :disable="busy" @update:model-value="selectLocation">
                <template #option="scope">
                  <q-item v-bind="scope.itemProps" :class="{ 'text-primary':scope.opt.value === openLocationOption }">
                    <q-item-section v-if="scope.opt.value === openLocationOption" side class="q-pr-sm"><q-icon name="sym_r_add_business" color="primary" aria-hidden="true" /></q-item-section>
                    <q-item-section><q-item-label>{{ scope.opt.label }}</q-item-label></q-item-section>
                  </q-item>
                  <q-separator v-if="scope.opt.value === openLocationOption" class="q-virtual-scroll--with-prev" />
                </template>
              </q-select>
            </template>
            <template #time-control>
              <q-btn id="time-launcher" data-testid="game-clock" class="hud-time bg-white" outline color="primary" no-caps :aria-label="`День ${state.day} · ${clock}. Перемотать время`" aria-haspopup="dialog" @click="timeDialog = true">
                <span class="row no-wrap items-center justify-center"><span class="q-mx-xs text-no-wrap">День {{ state.day }}</span><span class="q-mx-xs text-no-wrap">{{ clock }}</span></span>
              </q-btn>
            </template>
            <template #actions="{ compact }">
              <q-btn v-if="config.retail?.products.length" id="products-launcher" class="bg-white" color="primary" outline no-caps :dense="compact" aria-label="Товары" aria-haspopup="dialog" @click="productsDialog = true"><q-icon class="q-ml-sm" name="sym_r_inventory_2" aria-hidden="true" /><span class="scene-action-copy q-mr-sm">Товары</span><q-tooltip>Товары</q-tooltip></q-btn>
              <q-btn v-if="!config.retail" id="trade-launcher" class="bg-white" color="primary" outline no-caps :dense="compact" aria-label="Торговля" aria-haspopup="dialog" @click="tradeDialog = true"><q-icon class="q-ml-sm" name="sym_r_storefront" aria-hidden="true" /><span class="scene-action-copy q-mr-sm">Торговля</span><q-tooltip>Торговля</q-tooltip></q-btn>
              <q-btn v-if="!config.retail" class="bg-white" color="primary" outline no-caps :dense="compact" aria-label="Автозаказ" aria-haspopup="dialog" @click="automationDialog = true"><q-icon class="q-ml-sm" name="sym_r_event_repeat" aria-hidden="true" /><span class="scene-action-copy q-mr-sm">Автозаказ</span><q-tooltip>Автозаказ</q-tooltip></q-btn>
              <q-btn v-if="state.location" id="statistics-launcher" class="bg-white" color="primary" outline no-caps :dense="compact" aria-label="Статистика" aria-haspopup="dialog" @click="statisticsDialog = true"><q-icon class="q-ml-sm" name="sym_r_monitoring" aria-hidden="true" /><span class="scene-action-copy q-mr-sm">Статистика</span><q-tooltip>Статистика</q-tooltip></q-btn>
            </template>
            <template v-if="!state.location" #opening>
              <q-card flat class="q-pa-md opening-card bg-white text-grey-10"><q-btn id="open-location" class="full-width" :label="`Открыть ларёк (${money(config.openingCost)})`" no-caps color="primary" padding="12px 16px" :disable="busy" aria-haspopup="dialog" @click="openLocationDialog" /></q-card>
            </template>
          </SvgStoreScene>
          </div>
          <GameMenu :model-value="menuDialog" :resuming="menuTransition" :resetting="resetPending" :error="menuError" :reset-version="resetVersion" @resume="closeMenu" @reset="resetGame" @hidden="afterMenuHidden" />
          <q-dialog v-model="openingDialog" :persistent="activeArea==='open'" aria-labelledby="opening-title" @hide="afterOpeningHidden">
            <q-card class="opening-dialog column no-wrap">
              <DialogHeader title-id="opening-title" :disabled="busy">Открыть точку</DialogHeader>
              <q-form class="column no-wrap col" :aria-busy="activeArea==='open'" @submit="submitOpening">
                <q-card-section class="col scroll">
                  <q-input for="opening-name" v-model="openingName" outlined autofocus label="Имя точки" :rules="[value=>!!String(value??'').trim()||'Введите имя точки']" :disable="busy" :aria-invalid="feedback.open?.invalid||undefined" :aria-describedby="feedback.open?.type==='error'?'open-feedback':undefined" />
                  <template v-if="canBuyStartingStock">
                    <q-checkbox v-model="includeStartingStock" dense class="full-width q-py-md" label="Купить стартовый набор к открытию" :disable="busy" />
                    <div class="text-body2 bg-grey-1 rounded-borders q-pa-md" data-testid="starting-stock-offer">
                      <div class="text-weight-medium">{{ starterQuote.quantity }} единиц · {{ money(starterQuote.amount) }}</div>
                      <div class="text-caption text-grey-8 q-mt-xs">{{ starterQuote.lines.map(line => `${line.name} ${line.quantity}`).join(' · ') }}</div>
                      <div v-if="includeStartingStock" class="q-mt-md">
                        <p class="q-mt-none q-mb-sm">Открытие: {{ money(config.openingCost) }}. В кассу будет переведено {{ money(starterFunds) }} с личного счёта, из них {{ money(starterQuote.amount) }} сразу уйдут на закупку.</p>
                        <p class="q-mt-none q-mb-sm">После покупки: личный счёт {{ money(0) }}, касса {{ money(starterCash) }}. Содержание — {{ money(startingExpenses) }} в день; {{ Math.max(0, Math.floor(starterCash / startingExpenses)) }} полных дней без продаж.</p>
                        <p class="text-caption text-grey-8 q-ma-none">Товар поступит сразу к открытию. Следующие заказы доставляются в обычный срок.</p>
                      </div>
                    </div>
                  </template>
                  <q-banner v-if="feedback.open?.type==='error'" id="open-feedback" role="alert" class="bg-red-1 text-negative">{{ feedback.open.message }}</q-banner>
                </q-card-section>
                <q-card-actions align="right" class="q-pa-md q-pt-none">
                  <q-btn flat label="Отмена" color="primary" padding="12px 16px" :disable="busy" v-close-popup />
                  <q-btn type="submit" :label="includeStartingStock && canBuyStartingStock ? `Открыть и купить · ${money(config.openingCost + starterQuote.amount)}` : `Открыть · ${money(config.openingCost)}`" color="primary" padding="12px 16px" :loading="activeArea==='open'" :disable="busy" />
                </q-card-actions>
              </q-form>
            </q-card>
          </q-dialog>
          <action-feedback id="selection-feedback" :feedback="feedback.selection?.type==='error' ? feedback.selection : undefined" />
          <ProductTable v-model="productsDialog" :state="state" :config="config" :busy="busy" :pending="activeArea === 'set-markup'" :save-markup="saveProductMarkup" :order-product="orderProduct" v-bind="feedback['order-products'] ? { orderFeedback:feedback['order-products']! } : {}" :order-pending="activeArea === 'order-products'" @action="run" @order="productOrderDialog = true" @automation="automationDialog = true" />
          <ProductOrder v-model="productOrderDialog" :state="state" :config="config" :busy="busy" v-bind="feedback['order-products'] ? { feedback:feedback['order-products']! } : {}" :pending="activeArea === 'order-products'" @action="run" />
          <TimeAdvanceDialog v-model="timeDialog" :state="state" :config="config" :busy="busy" v-bind="feedback['advance-days'] ? { feedback:feedback['advance-days']! } : {}" :pending="activeArea === 'advance-days'" :saving="timeSaving" :cancelling="timeCancelling" @cancel="cancelTimeAdvance" @action="run" />
          <CashDialog v-model="cashDialog" :state="state" :config="config" :busy="busy" v-bind="{ ...(feedback.transfer ? { feedback:feedback.transfer } : {}), ...(feedback.growth ? { growthFeedback:feedback.growth } : {}) }" :pending="activeArea === 'transfer'" :growth-pending="activeArea === 'growth'" @action="run" />
          <q-dialog v-if="!config.retail" v-model="tradeDialog" aria-labelledby="trade-title" @hide="afterTradeHidden">
            <q-card class="hud-dialog column no-wrap">
              <DialogHeader title-id="trade-title">Торговля</DialogHeader>
              <q-card-section v-if="state.location" class="col scroll">
                <div class="text-caption text-grey-7 q-mb-md">{{ currentLevel.name }} · {{ state.location.name }} · {{ clock }} · Закупка {{ purchasePrice }}, продажа {{ salePrice }}</div>
                <div class="row q-col-gutter-lg">
                  <q-form class="col-12 col-md-4" :aria-busy="activeArea==='transfer'" @submit="transferLegacy('in')">
                    <h3 class="text-subtitle1 text-weight-bold q-mt-none">Деньги</h3>
                    <q-input for="transfer-amount" outlined v-model="transfer" type="text" inputmode="decimal" required label="Сумма перевода" :aria-invalid="invalid('transfer')" aria-describedby="transfer-feedback transfer-help" />
                    <div class="row q-gutter-sm q-mt-sm"><q-btn type="submit" label="Пополнить кассу" color="primary" :disable="busy" /><q-btn label="Забрать себе" outline color="primary" :disable="busy" @click="transferLegacy('out')" /></div>
                    <p id="transfer-help" class="text-caption q-mt-md">Личный счёт: {{ state.owner }} · Можно забрать из кассы: {{ available(state) }}</p><action-feedback id="transfer-feedback" :feedback="feedback.transfer" :pending="activeArea==='transfer'" />
                  </q-form>
                  <q-form class="col-12 col-md-4" :aria-busy="activeArea==='order'" @submit="validLegacyArrival && run({type:'order',quantity:Number(quantity),arrivalDay:Number(arrival)},'Заказ запланирован, деньги зарезервированы')">
                    <h3 class="text-subtitle1 text-weight-bold q-mt-none">Заказ поставщику</h3><q-input for="order-quantity" outlined v-model.number="quantity" type="number" min="1" required label="Количество чая" :aria-invalid="invalid('order')" aria-describedby="order-feedback" /><DeliveryDaySelect class="q-mt-sm" v-model="arrival" :state="state" :config="config" :disable="busy" :aria-invalid="invalid('order')" aria-describedby="order-feedback" />
                    <p class="q-mt-md">Стоимость: {{ quantity * purchasePrice }} <span v-if="deficit" class="text-negative">· не хватает {{ deficit }}</span></p><q-btn type="submit" label="Подтвердить заказ" color="primary" :disable="busy || !validLegacyArrival" /><action-feedback id="order-feedback" :feedback="feedback.order" :pending="activeArea==='order'" />
                  </q-form>
                  <q-form v-if="!config.retail" class="col-12 col-md-4" :aria-busy="activeArea==='sell'" @submit="run({type:'sell',quantity:Number(sellQuantity)},'Продажа проведена')">
                    <h3 class="text-subtitle1 text-weight-bold q-mt-none">Продажа</h3><p v-if="state.hour < (config.tradeStart??10) || state.hour >= (config.tradeEnd??18)">Продажи доступны в торговые часы.</p><q-btn v-if="state.hour < (config.tradeStart??10)" outline class="q-mb-md" label="Начать торговый день" color="primary" :disable="busy" @click="run({type:'start-trading'},'Торговый день начался')" /><q-input for="sell-quantity" outlined v-model.number="sellQuantity" type="number" min="1" required label="Количество чая" :aria-invalid="invalid('sell')" aria-describedby="sell-feedback sell-help" /><q-btn class="q-mt-md" type="submit" label="Продать" color="primary" :disable="busy || state.hour < (config.tradeStart??10) || state.hour >= (config.tradeEnd??18)" /><p id="sell-help" class="text-caption q-mt-md">Доступно для продажи: {{ stock(state) }}</p><action-feedback id="sell-feedback" :feedback="feedback.sell" :pending="activeArea==='sell'" />
                  </q-form>
                </div>
                <q-separator class="q-my-lg" />
                <q-form :aria-busy="activeArea==='prices'" @submit="saveLegacyPrices">
                  <h3 class="text-subtitle1 text-weight-bold q-mt-none">Цены выбранной точки</h3>
                  <div class="row q-col-gutter-md">
                    <q-input class="col-12 col-sm-6" outlined for="purchase-price" label="Цена закупки" v-model="legacyPurchase" inputmode="decimal" required :disable="busy" :aria-invalid="legacyPriceField==='purchase-price' || invalid('prices')" :aria-describedby="legacyPriceError ? 'prices-validation' : 'prices-feedback'" @update:model-value="legacyPriceError='';legacyPriceField=''" />
                    <q-input class="col-12 col-sm-6" outlined for="sale-price" label="Цена продажи" v-model="legacySale" inputmode="decimal" required :disable="busy" :aria-invalid="legacyPriceField==='sale-price' || invalid('prices')" :aria-describedby="legacyPriceError ? 'prices-validation' : 'prices-feedback'" @update:model-value="legacyPriceError='';legacyPriceField=''" />
                  </div>
                  <q-btn class="q-mt-md" type="submit" label="Сохранить цены" outline color="primary" padding="12px 16px" :loading="activeArea==='prices'" :disable="busy" />
                  <q-banner v-if="legacyPriceError" id="prices-validation" role="alert" class="bg-red-1 text-negative q-mt-md">{{ legacyPriceError }}</q-banner>
                  <action-feedback id="prices-feedback" :feedback="feedback.prices" :pending="activeArea==='prices'" />
                </q-form>
                <q-separator class="q-my-lg" /><h3 class="text-subtitle1 text-weight-bold">Следующий день</h3><p>Плановые поставки будут приняты утром.</p><q-btn outline color="primary" label="Перейти к следующему дню" :disable="busy" @click="run({type:'next-day'},'Наступил следующий день')" /><action-feedback id="day-feedback" :feedback="feedback.day" :pending="activeArea==='day'" />
              </q-card-section>
            </q-card>
          </q-dialog>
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
.hud-dialog{width:1080px;max-width:calc(100vw - 48px)!important;max-height:calc(100dvh - 48px)!important;min-height:0}
.hud-dialog>.scroll{min-height:0;overscroll-behavior:contain}
.opening-card{max-width:340px}
/* QTable table-style targets the scroll DIV, so native intrinsic sizing needs this rule.
   Keep the standard Quasar scroll viewport bounded while columns retain their content width and short tables fill the viewport. */
.q-dialog .dialog-data-table{width:100%;max-width:100%;min-width:0}
.q-dialog .dialog-data-table .q-table{width:max-content;min-width:100%;max-width:none}
/* Exception: the installed Quasar package has no visually-hidden live-region utility. */
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
@media(max-width:599px){.hud-toolbar{padding:0 10px}.hud-toolbar h1{font-size:14px}.hud-metrics .text-caption{font-size:11px}.hud-metrics .text-h6{font-size:19px;line-height:1.3}.reserve-card{display:flex;justify-content:space-between;align-items:center;padding-top:4px;padding-bottom:4px}}
@media(max-height:500px){.hud-toolbar{min-height:40px}.hud-metrics .q-card{padding:3px 8px}.hud-metrics .text-h6{font-size:17px;line-height:1.2}.hud-metrics .text-caption{font-size:10px;line-height:1.3}}
@media(max-width:499px) and (max-height:500px){.hud-metrics{margin-top:-4px}.hud-metrics>div{padding-top:4px}}
/* Exception: scene/HUD composition keeps the play area and every action in one viewport. */
.hud-toolbar-modern{display:flex;flex-wrap:wrap;gap:8px 12px;padding:clamp(2px,1dvh,6px) 16px;min-height:0}
.hud-account,.hud-location{min-width:0}
.hud-account{flex:0 0 auto;width:max-content;max-width:100%;margin-left:auto}
.hud-sales-hours,.hud-toolbar-modern .hud-menu{flex:0 0 auto}
.hud-account-value{line-height:1}
.hud-toolbar-modern .q-btn.hud-menu{min-width:44px;min-height:44px}
.hud-location{width:100%;max-width:100%;min-width:0}
.hud-location .q-field__native>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.scene-region{position:relative;min-height:0;min-width:0}
.opening-dialog{width:420px;max-width:calc(100vw - 48px)!important;max-height:calc(100dvh - 48px)!important;min-height:0}
.opening-dialog>.q-form,.opening-dialog .scroll{min-height:0}
.q-btn.hud-time{min-height:44px;white-space:nowrap}

</style>
