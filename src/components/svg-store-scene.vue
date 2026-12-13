<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { available, locationPalette, type GameState } from '../game-core/game-state'
import { dayPhaseAt, levelDescriptor, type GameConfig } from '../game-core/game-config'
import { formatMoney } from '../game-core/ledger'
import { customerPhaseDuration, CustomerPresentationQueue, sceneCamera, sceneCelestialBody, visitsAfterCommit, type CustomerArrival, type CustomerPresentation, type CommittedSale, type CommittedVisit } from './scene-presentation'
import SceneBackground from './scene-background.vue'
import SceneBuilding from './scene-building.vue'
import SceneCustomer from './scene-customer.vue'

const props = withDefaults(defineProps<{ state:GameState; notice:string; config:GameConfig; sale:CommittedSale|null; busy?:boolean; suppressVisits?:boolean; paused?:boolean }>(), { busy:false, suppressVisits:false, paused:false })
const emit = defineEmits<{ cash:[]; 'visit-result':[visit:CommittedVisit] }>()
const descriptor = computed(() => levelDescriptor(props.config, props.state.location?.level ?? 'kiosk'))
const phase = computed(() => dayPhaseAt(props.config, props.state.hour))
const night = computed(() => phase.value === 'night')
const lightingFilter = computed(() => phase.value === 'day' ? undefined : 'url(#svg-scene-lighting)')
const palette = computed(() => props.state.location?.palette ?? locationPalette(props.state.location?.id ?? props.state.selectedLocationId ?? 'location-1'))
const backgroundClass = computed(() => ({morning:'bg-amber-1',day:'bg-green-1',evening:'bg-deep-orange-2',night:'bg-blue-grey-10'})[phase.value])
const art = ref<SVGSVGElement|null>(null)
const opening = ref<HTMLElement|null>(null)
const openingFrame = ref({ width:300, height:118 })
const artFrame = ref({ width:640, height:360 })
let resizeObserver:ResizeObserver|undefined
onMounted(() => {
  resizeObserver = new ResizeObserver(entries => {
    for (const entry of entries) {
      const rect = entry.target.getBoundingClientRect()
      if (entry.target === art.value && rect.width > 0 && rect.height > 0) artFrame.value = { width:rect.width, height:rect.height }
      if (entry.target === opening.value) openingFrame.value = { width:rect.width, height:rect.height }
    }
  })
  if (art.value) resizeObserver.observe(art.value)
  if (opening.value) resizeObserver.observe(opening.value)
})
watch(opening, (next, previous) => { if (previous) resizeObserver?.unobserve(previous); if (next) resizeObserver?.observe(next) })
onBeforeUnmount(() => { resizeObserver?.disconnect() })

// Exception: project SVG coordinates determine the camera and its HTML control anchors.
// Time is deliberately absent, so a change of lighting cannot move a building or control.
const camera = computed(() => sceneCamera(artFrame.value.width,artFrame.value.height,descriptor.value.scene))
const light = computed(() => sceneCelestialBody(camera.value,descriptor.value.scene,props.state.hour))
const actionsRow = computed(() => artFrame.value.height <= 320)
const compactActions = computed(() => artFrame.value.width < 600 || artFrame.value.height < 420)
const hudInset = computed(() => artFrame.value.width <= 599 ? 8 : artFrame.value.width <= 767 ? 10 : 16)
const pointControlMaxWidth = computed(() => {
  const actionCount = props.config.retail ? 3 : 4
  const gap = artFrame.value.height <= 320 ? 4 : 8
  const railWidth = !props.state.location ? 0 : actionsRow.value
    ? actionCount * 44 + (actionCount - 1) * gap
    : compactActions.value ? 44 : Math.min(184,Math.max(132,window.innerWidth * .15))
  return `${Math.max(0,artFrame.value.width - railWidth - hudInset.value * 2 - (railWidth ? 8 : 0))}px`
})
const openingPosition = computed(() => {
  const { width, height } = artFrame.value
  const x = (320 - camera.value.left) * camera.value.scale
  const y = (247 - camera.value.top) * camera.value.scale
  return { left:`${Math.max(8, Math.min(width - openingFrame.value.width - 8, x - openingFrame.value.width / 2))}px`, top:`${Math.max(8, Math.min(height - openingFrame.value.height - 8, y - openingFrame.value.height / 2))}px`, maxHeight:`${Math.max(44, height - 16)}px` }
})
function money(value:number):string { return `${formatMoney(value)} ${props.config.retail?.currency ?? 'KRD'}` }

const visibleCustomers = ref<CustomerPresentation[]>([])
const customerPositions=new Map<string,number>()
let nextCustomerPosition=0
let reducedMotion=false
let motionQuery:MediaQueryList|undefined
function updateMotion(){reducedMotion=motionQuery?.matches??false}
onMounted(()=>{motionQuery=window.matchMedia('(prefers-reduced-motion: reduce)');updateMotion();motionQuery.addEventListener('change',updateMotion)})
// Every saved result has its own lifecycle. The launch interval affects only
// presentation, never the game's clock, random generator, ledger or visit order.
const customerQueue=new CustomerPresentationQueue(
  customers=>{
    const active=new Set(customers.map(customer=>customer.id))
    for(const id of customerPositions.keys())if(!active.has(id))customerPositions.delete(id)
    for(const customer of customers)if(!customerPositions.has(customer.id)){
      customerPositions.set(customer.id,customer.visit?[0,-64,64][nextCustomerPosition++%3]!:0)
    }
    if(!customers.length)nextCustomerPosition=0
    visibleCustomers.value=customers
  },
  visit=>emit('visit-result',visit),
  ()=>props.config.scenePresentation?.customerStartIntervalMs??500,
  ()=>reducedMotion,
)
function clearCustomer() {customerQueue.clear()}
watch(() => props.paused, paused => customerQueue.setPaused(paused), {immediate:true,flush:'sync'})
// Exception: three sidewalk positions separate the three overlapping waiting
// phases at the existing 500 ms launch interval. Each position stays attached
// to its visitor throughout approach/wait/leave; no queue timing is changed.
function customerPosition(customer:CustomerPresentation):number {return customerPositions.get(customer.id)??0}
function customerOffset(customer:CustomerPresentation):string {
  const anchor=(descriptor.value.scene==='store'?395:337)+customerPosition(customer)
  return `${customer.side==='left'?camera.value.left-anchor-40:camera.value.right-anchor+40}px`
}
// Non-immediate immutable snapshots are the event boundary. Merely loading or
// selecting a point cannot replay its persisted completed visits.
watch(() => [props.state,props.sale] as const, ([state,sale],[previous,previousSale]) => {
  if (props.suppressVisits) { clearCustomer(); return }
  if(state.selectedLocationId!==previous.selectedLocationId){clearCustomer();return}
  const arrivals:CustomerArrival[]=visitsAfterCommit(previous,state).map(visit=>({id:visit.id,purchased:visit.result.outcome==='purchase',visit,side:Math.random()<.5?'left':'right'}))
  if(sale && sale!==previousSale && sale.locationId===state.selectedLocationId)arrivals.push({id:sale.id,purchased:true,side:'left'})
  customerQueue.enqueue(arrivals)
})
watch(() => props.suppressVisits, suppressed => { if (suppressed) clearCustomer() })
watch(() => props.state.selectedLocationId, clearCustomer)
onBeforeUnmount(()=>{clearCustomer();motionQuery?.removeEventListener('change',updateMotion)})
</script>
<template>
  <section class="svg-store-scene" :class="[backgroundClass,{'scene-paused':paused}]" data-testid="store-scene" :data-time-of-day="phase" :data-scene-paused="paused" :style="{'--customer-motion-duration':`${customerPhaseDuration.approach}ms`,'--scene-hud-inset':`${hudInset}px`}" :aria-label="state.location ? `Сцена: ${state.location.name ?? descriptor.name}` : 'Место для первого ларька'">
    <svg ref="art" class="svg-scene-art" :viewBox="camera.viewBox" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id="svg-scene-foreground"><rect :x="camera.left" :y="camera.top" :width="camera.right-camera.left" :height="camera.bottom-camera.top" /></clipPath>
        <!-- Exception: alpha-bound SVG lighting preserves scenery occlusion without
             tinting celestial bodies. It has no Quasar component equivalent. -->
        <filter id="svg-scene-lighting" filterUnits="userSpaceOnUse" :x="camera.left" :y="camera.top" :width="camera.right-camera.left" :height="camera.bottom-camera.top" color-interpolation-filters="sRGB">
          <feFlood :flood-color="night ? '#142B42' : 'currentColor'" :class="phase === 'morning' ? 'text-amber-3' : 'text-deep-orange-4'" :flood-opacity="night ? .28 : phase === 'morning' ? .06 : .12" result="tint" :data-testid="`scene-${phase}-lighting`" />
          <feComposite in="tint" in2="SourceAlpha" operator="in" result="surface-tint" />
          <feMerge><feMergeNode in="SourceGraphic" /><feMergeNode in="surface-tint" /></feMerge>
        </filter>
      </defs>
      <scene-background :left="camera.left" :right="camera.right" :top="camera.top" :bottom="camera.bottom" :light="light" :absolute-minute="state.day*1440+Math.round(state.hour*60)" :camera-key="camera.viewBox" :scope-key="state.selectedLocationId??''" :paused="paused" :immediate="suppressVisits" :lighting-filter="lightingFilter" :phase="phase" />
      <g data-scene-layer="locations" clip-path="url(#svg-scene-foreground)" :filter="lightingFilter">
        <g v-if="state.location" data-testid="scene-selected-building" :data-location-id="state.selectedLocationId"><scene-building :level="descriptor.scene" :palette="palette" /></g>
        <g v-else data-testid="scene-empty" fill="none" stroke="currentColor" :class="night ? 'text-blue-grey-3' : 'text-green-8'" stroke-width="3" stroke-linecap="round" stroke-dasharray="7 7"><path d="M213 299h214M230 299v-91h180v91m-190-91 15-24h170l15 24" /></g>
      </g>
      <g data-scene-layer="transaction" clip-path="url(#svg-scene-foreground)">
        <g v-for="customer in visibleCustomers" :key="customer.id" :data-testid="customer.purchased ? 'scene-sale' : 'scene-visitor'" :data-sale-id="customer.purchased ? customer.visit?.result.entryIds[0]??customer.id : undefined" :data-visit-id="customer.visit?.id" :data-visit-phase="customer.visit ? customer.phase : undefined" :data-visit-side="customer.visit ? customer.side : undefined" :class="customer.visit ? ['scene-customer',`scene-customer-${customer.phase}`] : 'scene-sale'" :style="{ '--customer-offset':customerOffset(customer) }">
          <g :transform="`translate(${customerPosition(customer)} 0)`"><scene-customer :level="descriptor.scene" :purchased="customer.purchased && (!customer.visit || customer.phase!=='approach')" /></g>
        </g>
      </g>
    </svg>
    <slot name="notifications" />
    <div class="svg-scene-point" :style="{maxWidth:pointControlMaxWidth}"><slot name="point-selection" /></div>
    <div class="svg-scene-time"><slot name="time-control" /></div>
    <div v-if="!state.location" ref="opening" class="svg-scene-opening" :style="openingPosition" data-testid="scene-opening-anchor"><slot name="opening" /></div>
    <template v-else>
      <nav aria-label="Действия магазина" class="svg-scene-actions no-wrap" :class="{ 'actions-row':actionsRow, 'actions-compact':compactActions }" data-testid="scene-actions">
        <q-btn id="cash-hud-launcher" class="svg-scene-cash bg-white" outline color="primary" no-caps :dense="compactActions" :disable="busy" aria-label="Касса" aria-describedby="cash-scene-name cash-scene-amount" aria-haspopup="dialog" data-testid="cash-scene-launcher" @click="emit('cash')">
          <q-icon class="q-ml-sm" name="sym_r_payments" aria-hidden="true" />
          <span class="scene-action-copy column items-end no-wrap q-mr-sm"><span id="cash-scene-name" class="text-caption ellipsis full-width">{{ state.location.name ?? descriptor.name }}</span><strong id="cash-scene-amount" data-testid="cash-scene-available">{{ money(available(state)) }}</strong></span>
          <q-tooltip>Касса</q-tooltip>
        </q-btn>
        <slot name="actions" :compact="compactActions" />
      </nav>
    </template>
  </section>
</template>
<style scoped>
/* Exception: bounded SVG game scene, original illustration, and coordinate-bound HUD controls. */
.svg-store-scene{position:relative;min-height:0;min-width:0;display:flex;overflow:hidden}
.svg-scene-art{display:block;width:100%;height:100%;min-height:0;flex:1;pointer-events:none}
.svg-scene-opening{position:absolute;z-index:2;width:min(300px,calc(100% - 16px));overflow:auto;overscroll-behavior:contain;scroll-padding-block:8px}
.svg-scene-opening :deep(.opening-card){padding:12px;max-width:none}
.svg-scene-opening :deep(.opening-card>p){font-size:12px;line-height:1.35;margin-bottom:8px}
.svg-scene-opening :deep(.q-btn){min-height:44px}
.svg-scene-opening :deep(.q-banner){padding:8px;min-height:0}
.svg-scene-opening :deep(.q-banner__content){font-size:12px;line-height:1.35}
/* Exception: scene-space HUD rail keeps every Quasar action visible over the
   scene. Its DOM order is the visual order, including the single cash opener. */
/* Exception: scene HUD anchors move the former outer page spacing inside the
   edge-to-edge scene while reserving the existing right-hand action rail. */
.svg-scene-point{position:absolute;z-index:3;top:var(--scene-hud-inset);left:var(--scene-hud-inset);width:clamp(132px,15vw,184px);min-width:0}
.svg-scene-point :deep(.q-field__control){min-height:44px}
.svg-scene-time{position:absolute;z-index:3;bottom:var(--scene-hud-inset);left:var(--scene-hud-inset);width:clamp(132px,15vw,184px);max-width:calc(100% - 2 * var(--scene-hud-inset))}
.svg-scene-time :deep(.q-btn){min-width:44px;min-height:44px;width:100%;max-width:100%}
.svg-scene-actions{position:absolute;z-index:3;top:var(--scene-hud-inset);right:var(--scene-hud-inset);display:flex;flex-direction:column;width:clamp(132px,15vw,184px);max-width:calc(100% - 2 * var(--scene-hud-inset));gap:8px}
.svg-scene-actions.actions-row{flex-direction:row;justify-content:flex-end;width:auto;gap:4px}
.svg-scene-actions.actions-compact{width:44px}
.svg-scene-actions.actions-compact.actions-row{width:auto}
.svg-scene-actions.actions-compact :deep(.scene-action-copy){display:none}
.svg-scene-actions :deep(.q-btn){min-width:44px;min-height:44px;padding:4px 8px;flex:0 0 auto}
.svg-scene-actions.actions-compact :deep(.q-btn){width:44px;padding:4px}
.svg-scene-actions :deep(.q-btn__content){font-size:13px;line-height:16px;min-width:0;flex-wrap:nowrap;justify-content:space-between;gap:12px}
.svg-scene-actions :deep(.scene-action-copy){text-align:right}
.svg-scene-actions.actions-compact :deep(.q-btn__content){justify-content:center}
.svg-scene-actions :deep(.q-icon){font-size:24px;flex-shrink:0}
.svg-scene-actions.actions-compact :deep(.q-icon){margin-left:0}
.svg-scene-cash{min-height:44px;max-width:184px}
.svg-scene-cash .scene-action-copy{min-width:0;flex:1 1 auto}
.svg-scene-cash strong{max-width:100%;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums;white-space:nowrap}
.scene-sale{animation:completed-purchase 700ms ease-out both;pointer-events:none}
.scene-customer{pointer-events:none}
.scene-customer-approach{animation:customer-approach var(--customer-motion-duration) ease-out both}
.scene-customer-leave{animation:customer-leave var(--customer-motion-duration) ease-in both}
.scene-paused .scene-sale,.scene-paused .scene-customer{animation-play-state:paused}
@keyframes completed-purchase{0%{opacity:0;transform:translateX(-22px)}25%,60%{opacity:1;transform:translateX(0)}100%{opacity:0;transform:translateX(24px)}}
/* Exception: scene-space movement follows the SVG camera, and has no Quasar equivalent. */
@keyframes customer-approach{from{transform:translateX(var(--customer-offset))}to{transform:translateX(0)}}
@keyframes customer-leave{from{transform:translateX(0)}to{transform:translateX(var(--customer-offset))}}
@media(max-height:500px){.svg-scene-actions{gap:4px}}
@media(prefers-reduced-motion:reduce){.scene-sale,.scene-customer{animation:none}}
</style>
