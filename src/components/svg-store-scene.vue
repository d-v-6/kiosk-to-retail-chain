<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { available, type GameState } from '../game-core/game-state'
import { levelDescriptor, tradingHours, type GameConfig } from '../game-core/game-config'
import type { CommittedSale } from './scene-presentation'
import SceneBackground from './scene-background.vue'
import SceneBuilding from './scene-building.vue'
import SceneCustomer from './scene-customer.vue'

const props = withDefaults(defineProps<{ state:GameState; notice:string; config:GameConfig; sale:CommittedSale|null; busy?:boolean; suppressVisits?:boolean }>(), { busy:false, suppressVisits:false })
const emit = defineEmits<{ cash:[] }>()
const descriptor = computed(() => levelDescriptor(props.config, props.state.location?.level ?? 'kiosk'))
const neighbors = computed(() => (props.state.locations ?? []).filter(location => location.id !== props.state.selectedLocationId).slice(0, 2))
const night = computed(() => { const hours = tradingHours(props.config); return props.state.hour < hours.start || props.state.hour >= hours.end })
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
  const topInset = props.state.location ? Math.min(compactCash.value ? 68 : 98, height * .3) : 18
  // Keep a quarter of each neighboring facade in frame while the selected facade
  // still occupies most of the row. The same scale applies to every building.
  const horizontalSpan = neighbors.value.length ? buildingWidth * 1.5 + 40 : buildingWidth + 120
  // HUD rows have compact breakpoints. A continuous viewport budget keeps a
  // one-pixel resize from abruptly zooming the scene when those rows change size.
  const continuousHeightBudget = props.state.location ? Math.max(40, (viewportHeight.value - 160) * .65) : Infinity
  const scale = Math.max(.01, Math.min(width / horizontalSpan, Math.max(1, height - topInset - 20) / 218, continuousHeightBudget / 218, 2))
  const viewWidth = width / scale, viewHeight = height / scale
  // On a short phone scene, use the space alongside the card instead of covering the facade.
  const centerX = props.state.location && !neighbors.value.length && !compactCash.value && width < 600 && height < 300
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
function neighborOffset(index:number, level:'kiosk'|'store') {
  const selected = descriptor.value.scene === 'store' ? {left:145,right:495} : {left:201,right:439}
  const neighbor = level === 'store' ? {left:145,right:495} : {left:201,right:439}
  return index === 0 ? selected.left - 20 - neighbor.right : selected.right + 20 - neighbor.left
}
const locationCount = computed(() => props.state.locations?.length ?? 0)
const latest = computed(() => [...props.state.entries].reverse().find(entry => entry.locationId === props.state.selectedLocationId && (entry.kind === 'Продажа' || entry.kind === 'Поставка')))
const status = computed(() => {
  if (props.notice.includes('Недостаточно товара')) return props.notice
  if (latest.value?.kind === 'Продажа') return `Продано ${latest.value.quantity} шт. · день ${latest.value.day}`
  if (latest.value?.kind === 'Поставка') return `Поставка ${latest.value.quantity} шт. · день ${latest.value.day}`
  return ''
})
function money(value:number):string { return `${(value / (props.config.retail?.minorUnitsPerKrd ?? 1)).toLocaleString('ru-RU', {maximumFractionDigits:6})} ${props.config.retail?.currency ?? 'KRD'}` }

const visibleCustomer = ref<{id:string; purchased:boolean}|null>(null)
let customerTimer:ReturnType<typeof setTimeout>|undefined
function clearCustomer() { clearTimeout(customerTimer); visibleCustomer.value = null }
function showCustomer(id:string, purchased:boolean) {
  clearCustomer()
  visibleCustomer.value = { id, purchased }
  customerTimer = setTimeout(clearCustomer, purchased ? 700 : 1600)
}
// Not immediate: loading, changing location and reopening the app never replay visits.
watch(() => [props.sale, props.state.visitors] as const, ([sale, visits], [previousSale, previousVisits]) => {
  if (props.suppressVisits) { clearCustomer(); return }
  if (sale && sale !== previousSale && sale.locationId === props.state.selectedLocationId) { showCustomer(sale.id, true); return }
  const previous = new Map((previousVisits ?? []).map(visit => [visit.id, visit.status]))
  const visit = visits?.findLast(visit => visit.locationId === props.state.selectedLocationId && visit.status === 'completed' && previous.get(visit.id) !== 'completed')
  if (visit) showCustomer(visit.id, false)
})
watch(() => props.suppressVisits, suppressed => { if (suppressed) clearCustomer() })
watch(() => props.state.selectedLocationId, clearCustomer)
onBeforeUnmount(clearCustomer)
</script>
<template>
  <section class="svg-store-scene rounded-borders" :class="night ? 'bg-blue-grey-10' : 'bg-green-1'" data-testid="store-scene" :data-time-of-day="night ? 'night' : 'day'" :aria-label="state.location ? `Сцена: ${state.location.name ?? descriptor.name}` : 'Место для первого ларька'">
    <svg ref="art" class="svg-scene-art" :viewBox="camera.viewBox" aria-hidden="true" focusable="false">
      <defs><clipPath id="svg-scene-foreground"><rect :x="camera.left" :y="camera.top" :width="camera.right-camera.left" :height="camera.bottom-camera.top" /></clipPath></defs>
      <scene-background :left="camera.left" :right="camera.right" :top="camera.top" :bottom="camera.bottom" :tree-left="camera.left" :night="night" />
      <g data-scene-layer="locations" clip-path="url(#svg-scene-foreground)">
        <g v-for="(neighbor, index) in neighbors" :key="neighbor.id" :data-location-id="neighbor.id" :transform="`translate(${neighborOffset(index, levelDescriptor(config, neighbor.level ?? 'kiosk').scene)} 0)`"><scene-building :level="levelDescriptor(config, neighbor.level ?? 'kiosk').scene" /></g>
        <g v-if="state.location" data-testid="scene-selected-building" :data-location-id="state.selectedLocationId"><scene-building :level="descriptor.scene" /></g>
        <g v-else data-testid="scene-empty" fill="none" stroke="currentColor" :class="night ? 'text-blue-grey-3' : 'text-green-8'" stroke-width="3" stroke-linecap="round" stroke-dasharray="7 7"><path d="M213 299h214M230 299v-91h180v91m-190-91 15-24h170l15 24" /></g>
      </g>
      <rect v-if="night" :x="camera.left" :y="camera.top" :width="camera.right-camera.left" :height="camera.bottom-camera.top" fill="#142B42" opacity=".28" data-testid="scene-night-lighting" />
      <g data-scene-layer="transaction" clip-path="url(#svg-scene-foreground)">
        <g v-if="visibleCustomer" :key="visibleCustomer.id" :data-testid="visibleCustomer.purchased ? 'scene-sale' : 'scene-visitor'" :data-sale-id="visibleCustomer.purchased ? visibleCustomer.id : undefined" :data-visit-id="visibleCustomer.id" :class="visibleCustomer.purchased ? 'scene-sale' : 'scene-visitor'">
          <scene-customer v-if="visibleCustomer.purchased" :level="descriptor.scene" />
          <g v-else :transform="descriptor.scene === 'store' ? 'translate(58 0)' : undefined"><ellipse cx="337" cy="303" rx="18" ry="4" fill="#91AD86" /><path d="m330 277-3 23m18-23 3 23" stroke="#294D43" stroke-width="6" stroke-linecap="round" /><path d="M323 246q14-10 27 0l5 34h-37z" fill="#BA6953" stroke="#294D43" stroke-width="2.5" /><circle cx="337" cy="231" r="11" fill="#D6A880" stroke="#294D43" stroke-width="2.5" /></g>
        </g>
      </g>
    </svg>
    <div v-if="!state.location" ref="opening" class="svg-scene-opening" :style="openingPosition" data-testid="scene-opening-anchor"><slot name="opening" /></div>
    <template v-else>
      <div class="svg-scene-labels row q-gutter-xs"><q-badge role="generic" color="teal-9" data-testid="scene-level">{{ descriptor.name }}</q-badge><q-badge v-if="locationCount > 1" role="generic" color="teal-1" text-color="teal-10" data-testid="scene-network">Сеть · {{ locationCount }} {{ locationCount < 5 ? 'точки' : 'точек' }}</q-badge></div>
      <q-btn class="svg-scene-cash q-pa-sm" :class="{ 'svg-scene-cash-compact':compactCash }" color="white" text-color="grey-10" no-caps unelevated :disable="busy" aria-label="Открыть кассу точки" data-testid="cash-scene-launcher" @click="emit('cash')">
        <span v-if="compactCash" class="row items-center justify-between full-width no-wrap text-left q-gutter-x-sm"><span class="text-subtitle2">Касса</span><span class="column"><span class="text-caption">Доступно</span><strong data-testid="cash-scene-available">{{ money(available(state)) }}</strong></span><span class="column"><span class="text-caption">Резерв</span><span data-testid="cash-scene-reserved">{{ money(state.location.reserved) }}</span></span></span>
        <span v-else class="column items-stretch full-width text-left"><span class="text-subtitle2">Касса</span><span class="row justify-between no-wrap q-gutter-x-md"><span class="text-caption">Доступно</span><strong data-testid="cash-scene-available">{{ money(available(state)) }}</strong></span><span class="row justify-between no-wrap q-gutter-x-md"><span class="text-caption">Резерв</span><span data-testid="cash-scene-reserved">{{ money(state.location.reserved) }}</span></span></span>
      </q-btn>
      <q-badge v-if="status" role="generic" class="svg-scene-status" color="white" text-color="grey-10" data-testid="scene-status">{{ status }}</q-badge>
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
.svg-scene-labels{position:absolute;top:10px;left:10px;max-width:calc(100% - 230px)}
.svg-scene-cash{position:absolute;top:8px;right:8px;min-height:44px;min-width:190px;max-width:calc(100% - 16px)}
.svg-scene-cash strong,.svg-scene-cash [data-testid="cash-scene-reserved"]{font-variant-numeric:tabular-nums;white-space:nowrap}
.svg-scene-cash-compact{left:8px;min-width:0!important;padding:4px 8px!important}
.svg-scene-status{position:absolute;bottom:8px;left:8px;max-width:calc(100% - 16px);white-space:normal;line-height:1.3}
.scene-sale{animation:completed-purchase 700ms ease-out both;pointer-events:none}
.scene-visitor{animation:visit-store 1600ms ease-in-out both;pointer-events:none}
@keyframes completed-purchase{0%{opacity:0;transform:translateX(-22px)}25%,60%{opacity:1;transform:translateX(0)}100%{opacity:0;transform:translateX(24px)}}
@keyframes visit-store{0%{opacity:0;transform:translateX(-45px)}30%,65%{opacity:1;transform:translateX(0)}100%{opacity:0;transform:translateX(45px)}}
@media(max-width:399px){.svg-scene-cash{min-width:172px;padding:6px}.svg-scene-labels{max-width:calc(100% - 194px)}}
@media(prefers-reduced-motion:reduce){.scene-sale,.scene-visitor{animation:none}}
</style>
