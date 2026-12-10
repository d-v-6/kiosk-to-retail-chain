<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { GameService } from '../app/game-service'
import { periodSummary } from '../game-core/period-summary'
import { earliestDeliveryDay } from '../game-core/delivery-date'
import { demoConfig, levelDescriptor } from '../game-core/game-config'
import { available, stock, type GameState } from '../game-core/game-state'
import type { Action } from '../game-core/actions'
import { IndexedDbRepository } from '../persistence/indexed-db-repository'
import ActionFeedback from '../components/action-feedback.vue'
import type { FeedbackMap } from '../components/action-feedback'
import SvgStoreScene from '../components/svg-store-scene.vue'
import { saleAfterCommit, type CommittedSale } from '../components/scene-presentation'
import DemandExplanation from '../components/demand-explanation.vue'
import LocationGrowth from '../components/location-growth.vue'
import JournalTable from '../components/journal-table.vue'
import OrderAutomation from '../components/order-automation.vue'
import ProductTable from '../components/product-table.vue'
import ProductOrder from '../components/product-order.vue'
import TimeAdvanceDialog from '../components/time-advance-dialog.vue'
import CashDialog from '../components/cash-dialog.vue'
// Browser acceptance tests inject an isolated fixture; regular play uses config.
const testFixture = (window as Window & { __retailTestConfig?: typeof demoConfig }).__retailTestConfig
const config = testFixture ?? demoConfig
const service = new GameService(new IndexedDbRepository(), config)
const currentLevel = computed(() => levelDescriptor(config, state.value?.location?.level ?? 'kiosk'))
const $q = useQuasar()
const committedSale = ref<CommittedSale | null>(null)
const tradeDialog = ref(false), settingsDialog = ref(false), automationDialog = ref(false), demandDialog = ref(false), reportDialog = ref(false), journalDialog = ref(false)
const productsDialog = ref(false), productOrderDialog = ref(false)
const timeDialog = ref(false), suppressVisits = ref(false), clockError = ref('')
const cashDialog = ref(false)
const compactDialog = computed(() => $q.screen.lt.sm || $q.screen.height < 600)
const locationOptions = computed(() => state.value?.locations?.map(loc => ({label: `${loc.name} · ${levelDescriptor(config, loc.level ?? 'kiosk').name}`, value: loc.id})) ?? [])
const loadFailed=ref(false)
const state = ref<GameState | null>(null); const notice = ref(''); const busy = ref(false)
const transfer = ref(400); const quantity = ref(20); const sellQuantity = ref(10); const arrival = ref(1)
const periodFrom = ref(""); const periodTo = ref("")
const feedback = ref<FeedbackMap>({}); const activeArea = ref('')
const periodError = computed(() => {
  const values = [periodFrom.value, periodTo.value]
  if (values.some(value => value !== '' && (!Number.isSafeInteger(Number(value)) || Number(value) < 0))) return 'Укажите неотрицательные целые дни'
  if (periodFrom.value !== '' && periodTo.value !== '' && Number(periodFrom.value) > Number(periodTo.value)) return 'Конечный день должен быть не меньше начального'
  return ''
})
const totals = computed(() => periodSummary(state.value?.entries ?? [], state.value?.selectedLocationId, periodFrom.value === '' ? undefined : Number(periodFrom.value), periodTo.value === '' ? undefined : Number(periodTo.value)))
const money = (value:number) => `${(value / (config.retail?.minorUnitsPerKrd ?? 1)).toLocaleString('ru-RU', { maximumFractionDigits:6 })} ${config.retail?.currency ?? 'KRD'}`
const totalValue = (value: number) => periodError.value ? '—' : config.retail ? money(value) : value
const purchasePrice = computed(() => state.value?.location?.purchasePrice ?? config.purchasePrice)
const salePrice = computed(() => state.value?.location?.salePrice ?? config.salePrice)
const deficit = computed(() => Math.max(0, quantity.value * purchasePrice.value - (state.value ? available(state.value) : 0)))
const clock = computed(() => { const hour = state.value?.hour ?? 0; return `${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.round((hour % 1) * 60)).padStart(2, '0')}` })
const areaFor = (action: Action) => (({'start-trading':'sell','next-day':'day','set-prices':'prices','configure-auto':'automation','reset-demand':'demand','select-location':'selection','upgrade':'growth','open':state.value?.location?'growth':'open'} as Partial<Record<Action['type'],string>>)[action.type] ?? action.type)
const invalid = (area: string) => feedback.value[area]?.invalid || undefined
async function announce(message: string) { if(notice.value === message){notice.value = ''; await nextTick()} notice.value = message }
function showCommittedPurchases(previous:GameState, next:GameState) {
  committedSale.value = saleAfterCommit(previous, next)
  const purchases = new Map<string, { locationId:string | undefined; items:string[]; amount:number }>()
  for (const entry of next.entries.slice(previous.entries.length)) {
    if (entry.kind !== 'Продажа' || entry.quantity <= 0) continue
    const key = `${entry.locationId}:${entry.day}:${entry.hour}`
    const purchase = purchases.get(key) ?? { locationId:entry.locationId, items:[], amount:0 }
    const product = config.retail?.products.find(item => item.id === entry.productId)
    purchase.items.push(`${product?.name ?? entry.product ?? 'Товар'} × ${entry.quantity}`)
    purchase.amount += entry.amount
    purchases.set(key, purchase)
  }
  for (const purchase of purchases.values()) {
    const location = next.locations?.find(item => item.id === purchase.locationId)
    const amount = (purchase.amount / (config.retail?.minorUnitsPerKrd ?? 1)).toLocaleString('ru-RU', { maximumFractionDigits:6 })
    $q.notify({ type:'positive', position:'top-right', group:false, message:`Покупка: ${purchase.items.join(', ')}`, caption:`${location?.name ?? 'Точка'} · ${amount} ${config.retail?.currency ?? 'KRD'}` })
  }
}
function startClock() {
  if (!config.retail) return
  clockError.value = ''
  service.startClock((next, previous) => {
    state.value = next
    showCommittedPurchases(previous, next)
  }, error => {
    clockError.value = error instanceof Error ? error.message : 'Не удалось сохранить ход времени'
    void announce(clockError.value)
  })
}
async function run(action: Action, success: string) {
  if (busy.value) return
  const initiator = document.activeElement instanceof HTMLElement ? document.activeElement : null
  committedSale.value = null
  const area = areaFor(action); activeArea.value = area; busy.value = true; delete feedback.value[area]
  let failed = false; let fieldError = false
  try {
    const previous = state.value!
    const next = await service.dispatch(action)
    suppressVisits.value = action.type === 'advance-days'
    state.value = next
    if (action.type !== 'advance-days') committedSale.value = saleAfterCommit(previous, next)
    if (action.type === 'advance-days') timeDialog.value = false
    await nextTick()
    suppressVisits.value = false
    if (action.type === 'select-location' || action.type === 'open') feedback.value = {}
    else for(const key of Object.keys(feedback.value)) if(feedback.value[key]?.type === 'error') delete feedback.value[key]
    feedback.value[area] = { message: success, type: 'success' }
    await announce(success)
  } catch (e) {
    failed = true
    const message = e instanceof Error ? e.message : 'Ошибка сохранения'
    fieldError = !/сохран|хранилищ|другой вкладке/i.test(message)
    feedback.value[area] = { message, type: 'error', invalid: fieldError }
    await announce(message)
  } finally {
    busy.value = false; activeArea.value = ''; await nextTick()
    const active = document.activeElement
    if (active === document.body || active === initiator || !active?.isConnected) {
      let target: HTMLElement | null = initiator?.isConnected ? initiator : null
      const errorFields: Record<string,string> = {transfer:'transfer-amount',order:'order-quantity',sell:'sell-quantity',prices:'purchase-price',automation:'auto-minimum',simulate:'simulation-days'}
      if (failed && fieldError && errorFields[area]) target = document.getElementById(errorFields[area])
      else if (!failed && action.type === 'open') target = document.getElementById(settingsDialog.value ? 'settings-title' : config.retail ? 'cash-hud-launcher' : 'trade-launcher')
      else if (!failed && action.type === 'start-trading') target = document.getElementById('sell-quantity')
      else if (!failed && action.type === 'upgrade') target = document.getElementById('settings-title')
      target?.focus({preventScroll:failed || target===initiator})
      if(failed)document.getElementById(`${area}-feedback`)?.scrollIntoView({block:'nearest'})
    }
  }
}
watch(() => state.value && earliestDeliveryDay(state.value.day,state.value.hour,config), earliest => { if (earliest !== null && earliest !== undefined && arrival.value < earliest) arrival.value = earliest })
async function initialize(){if(busy.value)return;const retry=loadFailed.value;busy.value=true;service.stopClock();loadFailed.value=false;notice.value='';try{state.value=await service.initialize();arrival.value=earliestDeliveryDay(state.value.day,state.value.hour,config);startClock()}catch{loadFailed.value=true;notice.value='Не удалось открыть сохранение. Проверьте доступ к хранилищу браузера.'}finally{busy.value=false;await nextTick();if(retry && document.activeElement===document.body)document.getElementById(loadFailed.value?'retry-loading':state.value?.location?(config.retail?'cash-hud-launcher':'trade-launcher'):'open-location')?.focus({preventScroll:loadFailed.value})}}
function stopSessionClock() { service.stopClock() }
function resumeCachedPage(event:PageTransitionEvent) {
  if (event.persisted && service.state && !clockError.value) {
    state.value = service.state
    committedSale.value = null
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
      <q-toolbar class="hud-toolbar q-px-md" :class="{ 'hud-toolbar-modern':config.retail }">
        <template v-if="config.retail">
          <div class="hud-account">
            <div class="text-caption text-grey-7">Личный счёт</div>
            <div v-if="state" class="text-subtitle1 text-weight-bold no-wrap"><strong data-testid="owner">{{ state.owner / config.retail.minorUnitsPerKrd }}</strong> {{ config.retail.currency }}</div>
            <q-spinner v-else color="primary" />
          </div>
          <q-select v-if="state?.location" class="hud-location" dense outlined label="Выбранная точка" :model-value="state.selectedLocationId" :options="locationOptions" emit-value map-options :disable="busy" @update:model-value="id => run({type:'select-location',id},'Точка выбрана')" />
          <div v-else class="hud-location text-body2 text-grey-7 ellipsis">Точка не открыта</div>
          <q-btn v-if="state" id="time-launcher" data-testid="game-clock" class="hud-time" flat color="primary" no-caps padding="12px 8px" :label="`День ${state.day} · ${clock}`" :aria-label="`День ${state.day} · ${clock}. Перемотать время`" aria-haspopup="dialog" @click="timeDialog = true" />
        </template>
        <template v-else>
        <q-toolbar-title class="col">
          <h1 class="text-subtitle1 text-weight-bold q-ma-none ellipsis">От ларька до торговой сети</h1>
        </q-toolbar-title>
        <q-badge role="generic" v-if="state" color="teal-1" text-color="teal-10" class="q-pa-sm">День {{ state.day }} · {{ clock }}</q-badge>
        </template>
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
          <div v-if="state.location && !config.retail" class="row items-center q-mt-sm no-wrap">
            <q-select class="col" dense outlined label="Выбранная точка" :model-value="state.selectedLocationId" :options="locationOptions" emit-value map-options :disable="busy" @update:model-value="id => run({type:'select-location',id},'Точка выбрана')" />
          </div>
          <SvgStoreScene class="col q-my-sm" :state="state" :notice="notice" :config="config" :sale="committedSale" :busy="busy" :suppress-visits="suppressVisits" @cash="cashDialog = true">
            <template v-if="!state.location" #opening>
              <q-card flat class="q-pa-md opening-card"><p class="q-mb-sm">Стоимость открытия — {{ config.retail ? money(config.openingCost) : config.openingCost }}. Новая касса будет пустой.</p><q-btn id="open-location" label="Открыть ларёк" color="primary" :disable="busy" @click="run({type:'open'},'Ларёк открыт. Пополните кассу.')" /><action-feedback id="open-feedback" :feedback="feedback.open" :pending="activeArea === 'open'" /></q-card>
            </template>
          </SvgStoreScene>
          <nav v-if="state.location" aria-label="Действия магазина" class="hud-actions" :class="{ 'hud-actions-modern':config.retail }">
            <q-btn v-if="config.retail" id="cash-hud-launcher" label="Касса" color="primary" no-caps :disable="busy" @click="cashDialog = true" />
            <q-btn v-if="config.retail?.products.length" id="products-launcher" label="Товары" color="primary" outline no-caps @click="productsDialog = true" />
            <q-btn v-if="!config.retail" id="trade-launcher" label="Торговля" color="primary" no-caps @click="tradeDialog = true" />
            <q-btn :label="config.retail ? 'Развитие' : 'Настройки'" color="primary" outline no-caps @click="settingsDialog = true" />
            <q-btn label="Автозаказ" color="primary" outline no-caps @click="automationDialog = true" />
            <q-btn label="Прогноз" color="primary" outline no-caps @click="demandDialog = true" />
            <q-btn label="Итоги" color="primary" outline no-caps @click="reportDialog = true" />
            <q-btn label="Журнал" color="primary" outline no-caps @click="journalDialog = true" />
          </nav>
          <nav v-else aria-label="Отчёты" class="row justify-end q-gutter-sm"><q-btn label="Итоги" flat color="primary" @click="reportDialog = true" /><q-btn label="Журнал" flat color="primary" @click="journalDialog = true" /></nav>
          <action-feedback id="selection-feedback" :feedback="feedback.selection?.type==='error' ? feedback.selection : undefined" />
          <ProductTable v-model="productsDialog" :state="state" :config="config" :busy="busy" v-bind="feedback['set-markup'] ? { feedback:feedback['set-markup']! } : {}" :pending="activeArea === 'set-markup'" @action="run" @order="productOrderDialog = true" />
          <ProductOrder v-model="productOrderDialog" :state="state" :config="config" :busy="busy" v-bind="feedback['order-products'] ? { feedback:feedback['order-products']! } : {}" :pending="activeArea === 'order-products'" @action="run" />
          <TimeAdvanceDialog v-model="timeDialog" :state="state" :config="config" :busy="busy" v-bind="feedback['advance-days'] ? { feedback:feedback['advance-days']! } : {}" :pending="activeArea === 'advance-days'" @action="run" />
          <CashDialog v-model="cashDialog" :state="state" :config="config" :busy="busy" v-bind="feedback.transfer ? { feedback:feedback.transfer } : {}" :pending="activeArea === 'transfer'" @action="run" />
          <q-dialog v-if="!config.retail" v-model="tradeDialog" :maximized="compactDialog" aria-labelledby="trade-title">
            <q-card class="hud-dialog column no-wrap">
              <q-card-section class="row items-center no-wrap q-py-sm"><h2 id="trade-title" class="text-h6 q-ma-none col">Торговля</h2><q-btn flat label="Закрыть" color="primary" v-close-popup /></q-card-section><q-separator />
              <q-card-section v-if="state.location" class="col scroll">
                <div class="text-caption text-grey-7 q-mb-md">{{ currentLevel.name }} · {{ state.location.name }} · {{ clock }} · Закупка {{ purchasePrice }}, продажа {{ salePrice }}</div>
                <div class="row q-col-gutter-lg">
                  <q-form class="col-12 col-md-4" :aria-busy="activeArea==='transfer'" @submit="run({type:'transfer',amount:Number(transfer),direction:'in'},'Касса пополнена')">
                    <h3 class="text-subtitle1 text-weight-bold q-mt-none">Деньги</h3>
                    <q-input for="transfer-amount" outlined v-model.number="transfer" type="number" min="1" required label="Сумма перевода" :aria-invalid="invalid('transfer')" aria-describedby="transfer-feedback transfer-help" />
                    <div class="row q-gutter-sm q-mt-sm"><q-btn type="submit" label="Пополнить кассу" color="primary" :disable="busy" /><q-btn label="Забрать себе" outline color="primary" :disable="busy" @click="run({type:'transfer',amount:Number(transfer),direction:'out'},'Деньги переведены владельцу')" /></div>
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
          <q-dialog v-model="reportDialog" :maximized="compactDialog" aria-labelledby="report-title">
            <q-card class="hud-dialog column no-wrap"><q-card-section class="row items-center no-wrap q-py-sm"><h2 id="report-title" class="text-h6 q-ma-none col">Как идут дела</h2><q-btn flat label="Закрыть" color="primary" v-close-popup /></q-card-section><q-separator />
              <q-card-section class="col scroll"><p>Выбранная точка · выбранный период</p><div class="row q-col-gutter-md"><q-input class="col-6" outlined label="Период с дня" v-model="periodFrom" type="number" min="0" placeholder="Начало" :aria-invalid="!!periodError || undefined" :aria-describedby="periodError ? 'period-error' : undefined" /><q-input class="col-6" outlined label="По день" v-model="periodTo" type="number" min="0" placeholder="Сегодня" :aria-invalid="!!periodError || undefined" :aria-describedby="periodError ? 'period-error' : undefined" /></div>
                <q-banner v-if="periodError" id="period-error" class="bg-red-1 text-negative q-mt-md">{{ periodError }}. Исправьте период, чтобы увидеть итоги.</q-banner><span class="sr-only" aria-live="polite" aria-atomic="true">{{ periodError || `Итоги периода обновлены: с ${periodFrom || 'начала'} по ${periodTo || 'сегодня'}` }}</span>
                <q-list separator class="q-mt-md"><q-item v-for="row in [{label:'Выручка',id:'revenue',value:totals.revenue},{label:'Себестоимость',value:totals.cost},{label:'Начислено расходов',value:totals.accrued},{label:'Прибыль',id:'profit',value:totals.profit}]" :key="row.label"><q-item-section>{{ row.label }}</q-item-section><q-item-section side><strong :data-testid="'id' in row ? row.id : undefined" class="text-grey-10">{{ totalValue(row.value) }}</strong></q-item-section></q-item></q-list><q-separator class="q-my-md" /><h3 class="text-subtitle1 text-weight-bold">Движение денег точки</h3>
                <q-list separator><q-item v-for="row in [{label:'Поступления',id:'cash-in',value:totals.cashIn},{label:'Выплаты',id:'cash-out',value:totals.cashOut},{label:'Изменение кассы',id:'cash-change',value:totals.cashChange},{label:'Продажи',value:totals.salesIn},{label:'Оплата поставок',value:totals.supplierOut},{label:'Оплата расходов',value:totals.expenseOut},{label:'Пополнение владельцем',value:totals.ownerIn},{label:'Вывод владельцу',value:totals.ownerOut},{label:'Улучшение из кассы',value:totals.upgradeOut},{label:'Открытие из личного счёта',id:'opening-owner',value:totals.openingOwner}]" :key="row.label"><q-item-section>{{ row.label }}</q-item-section><q-item-section side><strong :data-testid="'id' in row ? row.id : undefined" class="text-grey-10">{{ totalValue(row.value) }}</strong></q-item-section></q-item></q-list>
                <p class="text-caption q-mt-md">Открытие оплачено владельцем и не входит в изменение кассы. Резервы и неоплаченные начисления не являются денежными выплатами.</p><p class="text-caption">Значения для демо предварительные.</p>
              </q-card-section>
            </q-card>
          </q-dialog>
          <location-growth v-if="state.location" v-model="settingsDialog" :state="state" :busy="busy" :config="config" :feedback="feedback" :active-area="activeArea" @action="run" @products="productsDialog = true" />
          <order-automation v-if="state.location" v-model="automationDialog" :key="state.selectedLocationId ?? ''" :state="state" :config="config" :busy="busy" :feedback="feedback" :active-area="activeArea" @action="run" />
          <demand-explanation v-if="state.location" v-model="demandDialog" :state="state" :busy="busy" :config="config" :feedback="feedback" :active-area="activeArea" @action="run" />
          <journal-table v-model="journalDialog" :state="state" :config="config" />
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
.hud-actions{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px;flex-shrink:0}
.hud-actions .q-btn{min-height:44px}
.hud-dialog{width:1080px;max-width:96vw!important;max-height:92dvh!important;min-height:0}
.q-dialog__inner--maximized>.hud-dialog{max-width:100vw!important;max-height:100dvh!important;height:100dvh}
.hud-dialog>.scroll{min-height:0;overscroll-behavior:contain}
.opening-card{max-width:340px}
/* Exception: long historical calculation evidence needs readable wrapping. */
.evidence-table .evidence-cell{white-space:normal;min-width:280px;max-width:480px;overflow-wrap:anywhere}
/* Exception: the installed Quasar package has no visually-hidden live-region utility. */
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
@media(max-width:599px){.hud-page{padding:10px}.hud-actions{grid-template-columns:repeat(3,minmax(0,1fr))}.hud-toolbar{padding:0 10px}.hud-toolbar h1{font-size:14px}.hud-metrics .text-caption{font-size:11px}.hud-metrics .text-h6{font-size:19px;line-height:1.3}.reserve-card{display:flex;justify-content:space-between;align-items:center;padding-top:4px;padding-bottom:4px}}
@media(max-height:500px){.hud-page{padding:6px 10px}.hud-toolbar{min-height:40px}.hud-metrics .q-card{padding:3px 8px}.hud-metrics .text-h6{font-size:17px;line-height:1.2}.hud-actions{grid-template-columns:repeat(6,minmax(0,1fr));gap:4px}.hud-actions .q-btn{min-height:44px;font-size:12px;padding:4px}.hud-metrics .text-caption{font-size:10px;line-height:1.3}}
@media(max-width:499px) and (max-height:500px){.hud-actions{grid-template-columns:repeat(3,minmax(0,1fr))}.hud-page [data-testid="store-scene"]{margin-top:4px!important;margin-bottom:4px!important}.hud-metrics{margin-top:-4px}.hud-metrics>div{padding-top:4px}}
/* Exception: scene/HUD composition keeps the play area and every action in one viewport. */
.hud-toolbar-modern{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:12px;padding:6px 16px;min-height:56px}
.hud-account,.hud-location{min-width:0}
.hud-time{min-height:44px}
.hud-page-modern{padding:8px 16px}
.hud-actions-modern{grid-template-columns:repeat(7,minmax(0,1fr));gap:8px}
.hud-actions-modern .q-btn{min-width:0;min-height:44px;padding:6px 8px}
@media(max-width:767px){.hud-actions-modern{grid-template-columns:repeat(4,minmax(0,1fr))}.hud-toolbar-modern{gap:8px;padding:6px 10px}.hud-page-modern{padding:6px 10px}.hud-actions-modern .q-btn{font-size:12px}}
@media(max-width:499px){.hud-toolbar-modern{grid-template-columns:auto minmax(0,1fr) auto;gap:4px 8px}.hud-toolbar-modern .hud-account{grid-column:1/3;grid-row:1}.hud-toolbar-modern .hud-location{grid-column:1/-1;grid-row:2}.hud-toolbar-modern .hud-time{grid-column:3;grid-row:1}.hud-actions-modern{grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}.hud-page-modern{padding:4px 8px}.hud-account .text-subtitle1{font-size:15px}}
@media(max-height:500px){.hud-toolbar-modern{padding-top:2px;padding-bottom:2px;min-height:48px}.hud-page-modern{padding-top:2px;padding-bottom:4px}.hud-actions-modern{gap:4px}.hud-actions-modern .q-btn{font-size:12px;padding:4px}.hud-page-modern [data-testid="store-scene"]{margin-top:4px!important;margin-bottom:4px!important}}
</style>
