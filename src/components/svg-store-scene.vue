<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { available, locationPalette, type GameState } from '../game-core/game-state'
import { dayPhaseAt, levelDescriptor, type GameConfig } from '../game-core/game-config'
import { formatMoney } from '../game-core/ledger'
import { visitsAfterCommit, type CommittedSale, type CommittedVisit } from './scene-presentation'
import SceneBackground from './scene-background.vue'
import SceneBuilding from './scene-building.vue'
import SceneCustomer from './scene-customer.vue'

const props = withDefaults(defineProps<{ state:GameState; notice:string; config:GameConfig; sale:CommittedSale|null; busy?:boolean; suppressVisits?:boolean }>(), { busy:false, suppressVisits:false })
const emit = defineEmits<{ cash:[]; 'visit-result':[visit:CommittedVisit] }>()
const descriptor = computed(() => levelDescriptor(props.config, props.state.location?.level ?? 'kiosk'))
const phase = computed(() => dayPhaseAt(props.config, props.state.hour))
const night = computed(() => phase.value === 'night')
const palette = computed(() => props.state.location?.palette ?? locationPalette(props.state.location?.id ?? props.state.selectedLocationId ?? 'location-1'))
const backgroundClass = computed(() => ({morning:'bg-amber-1',day:'bg-green-1',evening:'bg-deep-orange-2',night:'bg-blue-grey-10'})[phase.value])
const art = ref<SVGSVGElement|null>(null)
const opening = ref<HTMLElement|null>(null)
const openingFrame = ref({ width:300, height:118 })
const artFrame = ref({ width:640, height:360 })
const viewportHeight = ref(900)
const compactCash = computed(() => artFrame.value.height < 150)
let resizeObserver:ResizeObserver|undefined
function updateViewport() { viewportHeight.value = window.innerHeight }
onMounted(() => {
  updateViewport()
  window.addEventListener('resize', updateViewport)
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
onBeforeUnmount(() => { resizeObserver?.disconnect(); window.removeEventListener('resize', updateViewport) })

// Exception: project SVG coordinates determine the camera and its HTML control anchors.
// Time is deliberately absent, so a change of lighting cannot move a building or control.
const camera = computed(() => {
  const { width, height } = artFrame.value
  const buildingWidth = descriptor.value.scene === 'store' ? 350 : 238
  // On a tall phone the facade sits below the full action rail. A short scene
  // instead uses the space to its left; the continuous inset prevents jumps.
  const topInset = props.state.location ? Math.min(width < 600 ? 216 : 98, height * (width < 600 ? .5 : .3)) : 18
  // Only the selected facade is framed; adding or changing other points cannot zoom it.
  const horizontalSpan = buildingWidth + 120
  // HUD rows have compact breakpoints. A continuous viewport budget keeps a
  // one-pixel resize from abruptly zooming the scene when those rows change size.
  const continuousHeightBudget = props.state.location ? Math.max(40, (viewportHeight.value - 160) * .65) : Infinity
  const scale = Math.max(.01, Math.min(width / horizontalSpan, Math.max(1, height - topInset - 20) / 218, continuousHeightBudget / 218, 2))
  const viewWidth = width / scale, viewHeight = height / scale
  // On a short phone scene, use the space alongside the card instead of covering the facade.
  const centerX = props.state.location && !compactCash.value && width < 600 && height < 300
    ? Math.max(buildingWidth * scale / 2 + 12, (width - 210) / 2)
    : width / 2
  const left = 320 - centerX / scale, top = 116 - topInset / scale
  return { left, right:left + viewWidth, top, bottom:top + viewHeight, scale, viewBox:`${left} ${top} ${viewWidth} ${viewHeight}` }
})
const openingPosition = computed(() => {
  const { width, height } = artFrame.value
  const x = (320 - camera.value.left) * camera.value.scale
  const y = (247 - camera.value.top) * camera.value.scale
  return { left:`${Math.max(8, Math.min(width - openingFrame.value.width - 8, x - openingFrame.value.width / 2))}px`, top:`${Math.max(8, Math.min(height - openingFrame.value.height - 8, y - openingFrame.value.height / 2))}px`, maxHeight:`${Math.max(44, height - 16)}px` }
})
function money(value:number):string { return `${formatMoney(value)} ${props.config.retail?.currency ?? 'KRD'}` }

type CustomerPhase='approach'|'waiting'|'leave'
type CustomerPresentation={id:string; purchased:boolean; visit?:CommittedVisit; side:'left'|'right'; phase:CustomerPhase}
const visibleCustomer = ref<CustomerPresentation|null>(null)
const customerQueue:CustomerPresentation[]=[]
let customerTimer:ReturnType<typeof setTimeout>|undefined
let reducedMotion=false
let motionQuery:MediaQueryList|undefined
function updateMotion(){reducedMotion=motionQuery?.matches??false}
onMounted(()=>{motionQuery=window.matchMedia('(prefers-reduced-motion: reduce)');updateMotion();motionQuery.addEventListener('change',updateMotion)})
function clearCustomer() { clearTimeout(customerTimer); customerQueue.length=0; visibleCustomer.value = null }
function nextCustomer() {
  clearTimeout(customerTimer)
  const customer=customerQueue.shift()
  visibleCustomer.value=customer??null
  if(!customer)return
  if(!customer.visit){customerTimer=setTimeout(nextCustomer,700);return}
  // Result data is already committed. Each queued visit gets one result, even
  // when no ledger sale exists, without consuming the game's random generator.
  const approach=reducedMotion?0:600
  customerTimer=setTimeout(()=>{
    if(!visibleCustomer.value)return
    visibleCustomer.value.phase='waiting'
    emit('visit-result',customer.visit!)
    customerTimer=setTimeout(()=>{
      if(!visibleCustomer.value)return
      visibleCustomer.value.phase='leave'
      customerTimer=setTimeout(nextCustomer,reducedMotion?0:600)
    },1500)
  },approach)
}
const customerOffset=computed(()=>{
  const customer=visibleCustomer.value
  if(!customer)return '0px'
  const anchor=descriptor.value.scene==='store'?395:337
  return `${customer.side==='left'?camera.value.left-anchor-40:camera.value.right-anchor+40}px`
})
// Non-immediate immutable snapshots are the event boundary. Merely loading or
// selecting a point cannot replay its persisted completed visits.
watch(() => [props.state,props.sale] as const, ([state,sale],[previous,previousSale]) => {
  if (props.suppressVisits) { clearCustomer(); return }
  if(state.selectedLocationId!==previous.selectedLocationId){clearCustomer();return}
  for(const visit of visitsAfterCommit(previous,state))customerQueue.push({id:visit.id,purchased:visit.result.outcome==='purchase',visit,side:Math.random()<.5?'left':'right',phase:'approach'})
  if(sale && sale!==previousSale && sale.locationId===state.selectedLocationId)customerQueue.push({id:sale.id,purchased:true,side:'left',phase:'waiting'})
  if(!visibleCustomer.value)nextCustomer()
})
watch(() => props.suppressVisits, suppressed => { if (suppressed) clearCustomer() })
watch(() => props.state.selectedLocationId, clearCustomer)
onBeforeUnmount(()=>{clearCustomer();motionQuery?.removeEventListener('change',updateMotion)})
</script>
<template>
  <section class="svg-store-scene rounded-borders" :class="backgroundClass" data-testid="store-scene" :data-time-of-day="phase" :aria-label="state.location ? `Сцена: ${state.location.name ?? descriptor.name}` : 'Место для первого ларька'">
    <svg ref="art" class="svg-scene-art" :viewBox="camera.viewBox" aria-hidden="true" focusable="false">
      <defs><clipPath id="svg-scene-foreground"><rect :x="camera.left" :y="camera.top" :width="camera.right-camera.left" :height="camera.bottom-camera.top" /></clipPath></defs>
      <scene-background :left="camera.left" :right="camera.right" :top="camera.top" :bottom="camera.bottom" :tree-left="camera.left" :phase="phase" />
      <g data-scene-layer="locations" clip-path="url(#svg-scene-foreground)">
        <g v-if="state.location" data-testid="scene-selected-building" :data-location-id="state.selectedLocationId"><scene-building :level="descriptor.scene" :palette="palette" /></g>
        <g v-else data-testid="scene-empty" fill="none" stroke="currentColor" :class="night ? 'text-blue-grey-3' : 'text-green-8'" stroke-width="3" stroke-linecap="round" stroke-dasharray="7 7"><path d="M213 299h214M230 299v-91h180v91m-190-91 15-24h170l15 24" /></g>
      </g>
      <rect v-if="night" :x="camera.left" :y="camera.top" :width="camera.right-camera.left" :height="camera.bottom-camera.top" fill="#142B42" opacity=".28" data-testid="scene-night-lighting" />
      <rect v-else-if="phase === 'morning' || phase === 'evening'" :x="camera.left" :y="camera.top" :width="camera.right-camera.left" :height="camera.bottom-camera.top" fill="currentColor" :class="phase === 'morning' ? 'text-amber-3' : 'text-deep-orange-4'" :opacity="phase === 'morning' ? .06 : .12" :data-testid="`scene-${phase}-lighting`" />
      <g data-scene-layer="transaction" clip-path="url(#svg-scene-foreground)">
        <g v-if="visibleCustomer" :key="visibleCustomer.id" :data-testid="visibleCustomer.purchased ? 'scene-sale' : 'scene-visitor'" :data-sale-id="visibleCustomer.purchased ? visibleCustomer.visit?.result.entryIds[0]??visibleCustomer.id : undefined" :data-visit-id="visibleCustomer.visit?.id" :data-visit-phase="visibleCustomer.visit ? visibleCustomer.phase : undefined" :data-visit-side="visibleCustomer.visit ? visibleCustomer.side : undefined" :class="visibleCustomer.visit ? ['scene-customer',`scene-customer-${visibleCustomer.phase}`] : 'scene-sale'" :style="{ '--customer-offset':customerOffset }">
          <scene-customer :level="descriptor.scene" :purchased="visibleCustomer.purchased && (!visibleCustomer.visit || visibleCustomer.phase!=='approach')" />
        </g>
      </g>
    </svg>
    <div v-if="!state.location" ref="opening" class="svg-scene-opening" :style="openingPosition" data-testid="scene-opening-anchor"><slot name="opening" /></div>
    <nav v-else aria-label="Действия магазина" class="svg-scene-actions column no-wrap" data-testid="scene-actions">
      <q-btn id="cash-hud-launcher" class="svg-scene-cash bg-white" flat color="primary" no-caps :disable="busy" aria-label="Касса" aria-describedby="cash-scene-amount" aria-haspopup="dialog" data-testid="cash-scene-launcher" @click="emit('cash')">
        <span class="column items-center full-width no-wrap"><span>Касса</span><strong id="cash-scene-amount" data-testid="cash-scene-available">{{ money(available(state)) }}</strong></span>
      </q-btn>
      <slot name="actions" />
    </nav>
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
.svg-scene-actions{position:absolute;z-index:2;top:8px;right:8px;width:var(--scene-actions-width,clamp(104px,15vw,184px));max-width:calc(100% - 16px);gap:8px}
.svg-scene-actions :deep(.q-btn){min-width:0;min-height:44px;padding:4px 8px;flex:0 0 auto}
.svg-scene-actions :deep(.q-btn__content){font-size:13px;line-height:16px;min-width:0}
.svg-scene-cash{min-height:44px}
.svg-scene-cash strong{max-width:100%;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums;white-space:nowrap}
.scene-sale{animation:completed-purchase 700ms ease-out both;pointer-events:none}
.scene-customer{pointer-events:none}
.scene-customer-approach{animation:customer-approach 600ms ease-out both}
.scene-customer-leave{animation:customer-leave 600ms ease-in both}
@keyframes completed-purchase{0%{opacity:0;transform:translateX(-22px)}25%,60%{opacity:1;transform:translateX(0)}100%{opacity:0;transform:translateX(24px)}}
/* Exception: scene-space movement follows the SVG camera, and has no Quasar equivalent. */
@keyframes customer-approach{from{transform:translateX(var(--customer-offset))}to{transform:translateX(0)}}
@keyframes customer-leave{from{transform:translateX(0)}to{transform:translateX(var(--customer-offset))}}
@media(max-height:500px){.svg-scene-actions{gap:4px}}
@media(prefers-reduced-motion:reduce){.scene-sale,.scene-customer{animation:none}}
</style>
