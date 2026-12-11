<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useQuasar, type QBanner, type QTable, type QTableColumn } from 'quasar'
import type { GameState, ReplenishmentRule } from '../game-core/game-state'
import type { GameConfig } from '../game-core/game-config'
import type { FeedbackMap, ActionFeedback } from './action-feedback'
import type { Action } from '../game-core/actions'
import { orderExplanation } from '../game-core/forecast-evidence'
import { formatMoney } from '../game-core/ledger'

const props = defineProps<{ state:GameState; busy:boolean; feedback:FeedbackMap; activeArea:string; config?:GameConfig }>()
const emit = defineEmits<{ action:[action:Action, message:string] }>()
const visible = defineModel<boolean>({ default:false })
const $q = useQuasar()
const compact = computed(() => $q.screen.lt.sm || $q.screen.height < 600)
const location = computed(() => props.state.location)
const rules = computed(() => location.value?.replenishmentRules ?? [])
const products = computed(() => props.config?.retail?.products ?? [])
const productOptions = computed(() => products.value.filter(product => location.value?.products?.some(item => item.productId === product.id)).map(product => ({ label:product.name, value:product.id })))
const productName = (id:string):string => products.value.find(product => product.id === id)?.name ?? id
const clock = (hour:number):string => `${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.round(hour * 60) % 60).padStart(2, '0')}`
const money = (amount:number):string => `${formatMoney(amount)} ${props.config?.retail?.currency ?? 'KRD'}`
// HUD composition exception: bound the standard QTable virtual viewports so
// long rule/history lists scroll inside the dialog rather than growing the body.
const tableStyle = computed(() => ({ maxHeight:`${Math.max(160, Math.min(480, $q.screen.height * .45))}px`, overscrollBehavior:'contain' as const }))
const ruleTable = ref<QTable | null>(null), orderTable = ref<QTable | null>(null)
async function labelTables():Promise<void> {
  await nextTick()
  // Quasar 2.36 forwards ARIA attributes to its wrapper, with no native-table
  // attribute prop. Label only its generated table; all rendering stays QTable.
  for (const [table, title] of [[ruleTable.value, 'automation-rules-title'], [orderTable.value, 'orders-title']] as const) {
    (table?.$el as HTMLElement | undefined)?.querySelector('table')?.setAttribute('aria-labelledby', title)
  }
}
const ruleColumns:QTableColumn[] = [
  { name:'product', label:'Товар', field:'productId', align:'left' },
  { name:'hour', label:'Время проверки', field:'hour', align:'left' },
  { name:'minimum', label:'Минимальный прогнозируемый запас', field:'minimum', align:'right' },
  { name:'quantity', label:'Количество заказа', field:'quantity', align:'right' },
  { name:'active', label:'Активно', field:'active', align:'center' },
  { name:'remove', label:'', field:'id', align:'right' },
]
const orders = computed(() => [...(location.value?.orders ?? [])].reverse().map(order => ({
  ...order, sourceLabel:order.source === 'auto' ? 'Автозаказ' : 'Вручную',
  product:`${location.value?.name} / ${order.lines?.map(line => `${productName(line.productId)}: ${line.quantity}`).join(', ') ?? 'Чай'}`,
  arrival:`День ${order.arrivalDay}`, statusLabel:order.status === 'planned' ? 'Запланирован' : order.status === 'failed' ? 'Не выполнен' : 'Выполнен',
  explanation:`${order.reason ? `${order.reason} · ` : ''}${orderExplanation(order)}`,
})))
const orderColumns:QTableColumn[] = [
  { name:'source', label:'Источник', field:'sourceLabel', align:'left' },
  { name:'product', label:'Точка / товар', field:'product', align:'left' },
  { name:'quantity', label:'Количество', field:'quantity', align:'right' },
  { name:'amount', label:'Сумма', field:'amount', align:'right' },
  { name:'arrival', label:'Прибытие', field:'arrival', align:'left' },
  { name:'status', label:'Статус', field:'statusLabel', align:'left' },
  { name:'explanation', label:'Причина / расчёт', field:'explanation', align:'left' },
]
const createVisible = ref(false), deleteVisible = ref(false)
const productId = ref<string | null>(null)
const hour = ref('10:00'), minimum = ref<number | string | null>(10), quantity = ref<number | string | null>(1)
const legacyHour = ref('10:00'), legacyMinimum = ref<number | string | null>(10)
const deletion = ref<{ id:string; product:string; legacy:boolean } | null>(null)
type Operation = { area:string; kind:'create'|'delete'|'list'; previous:ActionFeedback | undefined }
const operation = ref<Operation | null>(null)
const error = ref('')
const errorSummary = ref<QBanner | null>(null), createError = ref<QBanner | null>(null), deleteError = ref<QBanner | null>(null)
let nestedOpener:HTMLElement | null = null
let nestedHidden = true, removedOpener = false
function integerRule(value:unknown, min = 0):true|string { return (value !== '' && value !== null && Number.isSafeInteger(Number(value)) && Number(value) >= min) || `Введите целое число от ${min}` }
function hourRule(value:unknown):true|string { return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value)) || 'Укажите время в формате ЧЧ:ММ.' }
function hourValue(value:string):number { const [hours, minutes] = value.split(':').map(Number); return hours! + minutes! / 60 }
function captureOpener():void {
  const active = document.activeElement
  nestedOpener = active instanceof HTMLElement ? active.closest<HTMLElement>('button, [role="button"]') ?? active : null
  nestedHidden = false; removedOpener = false
}
function openCreate():void {
  if (props.busy) return
  captureOpener(); productId.value = null; hour.value = '10:00'; minimum.value = 10; quantity.value = 1
  error.value = ''; operation.value = null; createVisible.value = true
}
function openDelete(rule?:ReplenishmentRule):void {
  if (props.busy || !location.value) return
  captureOpener()
  deletion.value = rule ? { id:rule.id, product:productName(rule.productId), legacy:false } : { id:location.value.id!, product:'Старое динамическое правило', legacy:true }
  error.value = ''; operation.value = null; deleteVisible.value = true
}
async function restoreFocus():Promise<void> {
  if (!visible.value || createVisible.value || deleteVisible.value || !nestedHidden || props.busy || !nestedOpener) return
  await nextTick()
  const target = removedOpener || !nestedOpener?.isConnected ? document.getElementById('add-replenishment-rule') ?? document.getElementById('automation-rules-title') : nestedOpener
  if (!target || !visible.value || createVisible.value || deleteVisible.value || props.busy || target.hasAttribute('disabled')) return
  target.scrollIntoView({ block:'nearest', inline:'nearest' }); target.focus({ preventScroll:true }); nestedOpener = null
}
function didHide():void { nestedHidden = true; void restoreFocus() }
async function showError(message:string):Promise<void> {
  error.value = message
  await nextTick()
  const banner = createVisible.value ? createError.value : deleteVisible.value ? deleteError.value : errorSummary.value
  ;(banner?.$el as HTMLElement | undefined)?.focus()
}
function dispatch(action:Action, message:string, kind:Operation['kind']):void {
  if (props.busy || operation.value) return
  error.value = ''
  const area = action.type === 'configure-auto' ? 'automation' : action.type
  operation.value = { area, kind, previous:props.feedback[area] }
  emit('action', action, message)
}
function create():void {
  if (!location.value?.id || !productId.value) { void showError('Выберите товар.'); return }
  if (hourRule(hour.value) !== true || integerRule(minimum.value) !== true || integerRule(quantity.value, 1) !== true) { void showError('Проверьте время, минимум и количество заказа.'); return }
  dispatch({ type:'create-replenishment-rule', locationId:location.value.id, productId:productId.value, hour:hourValue(hour.value), minimum:Number(minimum.value), quantity:Number(quantity.value), active:true }, 'Правило автозаказа добавлено', 'create')
}
function toggle(rule:ReplenishmentRule, active:boolean):void { dispatch({ type:'set-replenishment-rule-active', id:rule.id, active }, active ? 'Правило включено' : 'Правило выключено', 'list') }
function configureLegacy(enabled:boolean, savedValues = false):void {
  const saved = location.value?.automation
  if (!saved) return
  if (!savedValues && (hourRule(legacyHour.value) !== true || integerRule(legacyMinimum.value) !== true)) { void showError('Проверьте время и минимум старого правила.'); return }
  dispatch({ type:'configure-auto', enabled, hour:savedValues ? saved.hour : hourValue(legacyHour.value), minimum:savedValues ? saved.minimum : Number(legacyMinimum.value) }, 'Старое динамическое правило сохранено', 'list')
}
function remove():void {
  const target = deletion.value
  if (!target) return
  dispatch(target.legacy ? { type:'delete-legacy-auto', locationId:target.id } : { type:'delete-replenishment-rule', id:target.id }, 'Правило автозаказа удалено', 'delete')
}
watch(() => operation.value ? props.feedback[operation.value.area] : undefined, async feedback => {
  const current = operation.value
  if (!current || !feedback || feedback === current.previous) return
  operation.value = null
  if (feedback.type === 'error') { await showError(feedback.message); return }
  if (current.kind === 'create') createVisible.value = false
  if (current.kind === 'delete') { removedOpener = true; deleteVisible.value = false }
})
watch([visible, () => rules.value.length, () => orders.value.length], () => { void labelTables() }, { flush:'post' })
watch(() => props.busy, busy => { if (!busy) void restoreFocus() })
watch(visible, isVisible => {
  if (!isVisible) { createVisible.value = false; deleteVisible.value = false; return }
  error.value = ''; operation.value = null
  const saved = location.value?.automation
  legacyHour.value = clock(saved?.hour ?? 10); legacyMinimum.value = saved?.minimum ?? 10
})
</script>

<template>
  <q-dialog v-model="visible" :maximized="compact" aria-labelledby="automation-title" @show="labelTables">
    <q-card class="hud-dialog column no-wrap">
      <q-card-section class="row items-center no-wrap q-py-sm col-auto">
        <h2 id="automation-title" tabindex="-1" data-autofocus class="text-h6 q-ma-none col ellipsis">Автозаказ · {{ location?.name }}</h2>
        <q-btn flat label="Закрыть" color="primary" padding="12px 16px" class="col-auto" v-close-popup />
      </q-card-section>
      <q-separator />
      <q-card-section class="col scroll">
        <h3 id="automation-rules-title" tabindex="-1" class="text-subtitle1 text-weight-bold q-mt-none">Правила пополнения</h3>
        <q-banner v-if="error && !createVisible && !deleteVisible" ref="errorSummary" role="alert" tabindex="-1" class="bg-red-1 text-negative q-mb-md">{{ error }}</q-banner>
        <q-btn v-if="productOptions.length" id="add-replenishment-rule" color="primary" label="Добавить правило" padding="12px 16px" class="q-mb-md" :disable="busy" @click="openCreate" />
        <q-table ref="ruleTable" flat bordered virtual-scroll :rows="rules" :columns="ruleColumns" :table-style="tableStyle" row-key="id" separator="cell" wrap-cells :pagination="{ rowsPerPage:0 }" :rows-per-page-options="[0]" hide-pagination no-data-label="Правил пока нет." aria-labelledby="automation-rules-title">
          <template #body-cell-product="cell"><q-td :props="cell">{{ productName(cell.row.productId) }}</q-td></template>
          <template #body-cell-hour="cell"><q-td :props="cell">{{ clock(cell.row.hour) }}</q-td></template>
          <template #body-cell-active="cell"><q-td :props="cell"><q-toggle :model-value="cell.row.active" :aria-label="`Автозаказ: ${productName(cell.row.productId)}`" :disable="busy" color="primary" @update:model-value="toggle(cell.row, $event)" /></q-td></template>
          <template #body-cell-remove="cell"><q-td :props="cell"><q-btn flat color="negative" icon="delete" padding="12px" :aria-label="`Удалить правило: ${productName(cell.row.productId)}`" :disable="busy" @click="openDelete(cell.row)" /></q-td></template>
        </q-table>
        <section v-if="location?.automation" class="q-mt-lg" aria-labelledby="legacy-auto-title">
          <h3 id="legacy-auto-title" class="text-subtitle1 text-weight-bold">Старое динамическое правило</h3>
          <p>Количество заказа: <strong>Рассчитывается автоматически</strong></p>
          <p>Для каждого товара учитываются прогноз спроса, остаток и товары в пути. Количество заранее не фиксируется.</p>
          <q-toggle :model-value="location.automation.enabled" label="Активно" aria-label="Старое динамическое правило активно" :disable="busy" @update:model-value="configureLegacy($event, true)" />
          <q-form class="q-mt-sm" @submit="configureLegacy(location.automation!.enabled)">
            <div class="row q-col-gutter-sm">
              <q-input class="col-12 col-sm-6" outlined v-model="legacyHour" label="Время старого правила" type="time" :rules="[hourRule]" lazy-rules :disable="busy" />
              <q-input class="col-12 col-sm-6" outlined v-model="legacyMinimum" label="Минимум старого правила" type="number" min="0" step="1" :rules="[value => integerRule(value)]" lazy-rules :disable="busy" />
            </div>
            <div class="row q-gutter-sm q-mt-sm"><q-btn outline color="primary" type="submit" label="Сохранить старое правило" padding="12px 16px" :disable="busy" /><q-btn flat color="negative" label="Удалить старое правило" padding="12px 16px" :disable="busy" @click="openDelete()" /></div>
          </q-form>
        </section>
        <q-separator class="q-my-lg" />
        <h3 id="orders-title" class="text-subtitle1 text-weight-bold">Журнал заказов</h3>
        <q-table ref="orderTable" flat bordered virtual-scroll :rows="orders" :columns="orderColumns" :table-style="tableStyle" row-key="id" separator="cell" wrap-cells :pagination="{ rowsPerPage:0 }" :rows-per-page-options="[0]" hide-pagination no-data-label="Заказов пока нет." aria-labelledby="orders-title" class="evidence-table">
          <template #body-cell-amount="cell"><q-td :props="cell">{{ money(cell.row.amount) }}</q-td></template>
        </q-table>
      </q-card-section>
      <q-dialog v-model="createVisible" :maximized="compact" :persistent="busy && operation?.kind === 'create'" aria-labelledby="create-rule-title" @hide="didHide">
        <q-card class="hud-dialog column no-wrap">
          <q-card-section class="row items-center no-wrap q-py-sm col-auto"><h2 id="create-rule-title" tabindex="-1" data-autofocus class="text-h6 q-ma-none col">Новое правило автозаказа</h2><q-btn flat label="Отмена" color="primary" padding="12px 16px" :disable="busy" v-close-popup /></q-card-section>
          <q-separator />
          <q-card-section class="col scroll">
            <q-form :aria-busy="busy && operation?.kind === 'create'" @submit="create">
              <q-select v-model="productId" outlined emit-value map-options :options="productOptions" label="Товар" :rules="[value => !!value || 'Выберите товар.']" lazy-rules :disable="busy" />
              <q-input class="q-mt-sm" outlined v-model="hour" type="time" label="Время проверки" :rules="[hourRule]" lazy-rules :disable="busy" />
              <q-input class="q-mt-sm" outlined v-model="minimum" type="number" min="0" step="1" label="Минимальный прогнозируемый запас" :rules="[value => integerRule(value)]" lazy-rules :disable="busy" />
              <q-input class="q-mt-sm" outlined v-model="quantity" type="number" min="1" step="1" label="Количество заказа" :rules="[value => integerRule(value, 1)]" lazy-rules :disable="busy" />
              <q-banner v-if="error" ref="createError" role="alert" tabindex="-1" class="bg-red-1 text-negative q-mt-md">{{ error }}</q-banner>
              <q-btn class="q-mt-md" color="primary" type="submit" label="Добавить правило" padding="12px 16px" :loading="busy && operation?.kind === 'create'" :disable="busy" />
            </q-form>
          </q-card-section>
        </q-card>
      </q-dialog>
      <q-dialog v-model="deleteVisible" :maximized="compact" :persistent="busy && operation?.kind === 'delete'" aria-labelledby="delete-rule-title" @hide="didHide">
        <q-card class="hud-dialog column no-wrap">
          <q-card-section class="col-auto"><h2 id="delete-rule-title" tabindex="-1" data-autofocus class="text-h6 q-ma-none">Удалить правило автозаказа?</h2></q-card-section>
          <q-separator />
          <q-card-section class="col scroll"><p class="text-body1">{{ deletion?.product }} · {{ location?.name }}</p><p>Созданные заказы, резерв и история сохранятся.</p><q-banner v-if="error" ref="deleteError" role="alert" tabindex="-1" class="bg-red-1 text-negative">{{ error }}</q-banner></q-card-section>
          <q-card-actions align="right" class="col-auto"><q-btn flat label="Отмена" color="primary" padding="12px 16px" :disable="busy" v-close-popup /><q-btn label="Удалить" color="negative" padding="12px 16px" :loading="busy && operation?.kind === 'delete'" :disable="busy" @click="remove" /></q-card-actions>
        </q-card>
      </q-dialog>
    </q-card>
  </q-dialog>
</template>
