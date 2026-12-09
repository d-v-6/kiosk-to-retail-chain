<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { GameState } from '../game-core/game-state'
import { levelDescriptor, type GameConfig } from '../game-core/game-config'
import type { CommittedSale } from './scene-presentation'
import SceneBackground from './scene-background.vue'
import SceneBuilding from './scene-building.vue'
import SceneCustomer from './scene-customer.vue'
const props = defineProps<{ state: GameState; notice: string; config: GameConfig; sale: CommittedSale | null }>()
const descriptor = computed(() => levelDescriptor(props.config, props.state.location?.level ?? 'kiosk'))
const neighbors = computed(() => (props.state.locations ?? []).filter(location => location.id !== props.state.selectedLocationId).slice(0, 2))
const art = ref<SVGSVGElement | null>(null)
const copy = ref<HTMLElement | null>(null)
const copyFrame = ref({ width: 360, height: 100 })
const artFrame = ref({ width: 640, height: 360, viewportHeight: 900, viewportWidth: 1440 })
let resizeObserver: ResizeObserver | undefined
function updateViewport() { artFrame.value = { ...artFrame.value, viewportHeight: window.innerHeight, viewportWidth: window.innerWidth } }
onMounted(() => {
  updateViewport()
  window.addEventListener('resize', updateViewport)
  resizeObserver = new ResizeObserver(entries => {
    for (const entry of entries) {
      const rect = entry.target.getBoundingClientRect()
      if (entry.target === art.value && rect.width > 0 && rect.height > 0) artFrame.value = { width: rect.width, height: rect.height, viewportHeight: window.innerHeight, viewportWidth: window.innerWidth }
      if (entry.target === copy.value) copyFrame.value = { width: rect.width, height: rect.height }
    }
  })
  if (art.value) resizeObserver.observe(art.value)
  if (copy.value) resizeObserver.observe(copy.value)
})
onBeforeUnmount(() => { resizeObserver?.disconnect(); window.removeEventListener('resize', updateViewport) })
const compactCopy = computed(() => artFrame.value.viewportHeight <= 500)
const copyLayout = computed(() => {
  const { width, height, viewportWidth, viewportHeight } = artFrame.value
  const mix = Math.max(0, Math.min(1, (viewportWidth / viewportHeight - 1) * 2))
  const copyWidth = Math.min(360, width * (1 - mix * (props.state.location ? .48 : .56)))
  const reserveBelow = width - copyWidth - 16 < 120 ? Math.min(100, height * .32) : 0
  return { width: `${copyWidth}px`, maxHeight: `${Math.max(1, height - reserveBelow)}px` }
})
// Compare the actual room below and beside the copy instead of a viewport-ratio switch.
const camera = computed(() => {
  const { width, height, viewportHeight } = artFrame.value
  const selected = descriptor.value.scene === 'store' ? { left: 145, right: 495 } : { left: 201, right: 439 }
  const leftEdge = neighbors.value.length ? selected.left - 118 : 100
  const rightEdge = neighbors.value.length > 1 ? selected.right + 118 : neighbors.value.length ? selected.right + 44 : 540
  const frameWidth = Math.max(rightEdge - leftEdge, width * .6)
  const copyRight = Math.min(width, copyFrame.value.width + 16)
  const copyBottom = Math.min(height, copyFrame.value.height + 4)
  const belowCeiling = props.state.location ? Infinity : Math.max(110, (viewportHeight - 285) * .53) / 218
  const belowFit = Math.min(width / frameWidth, Math.max(1, height - copyBottom) / 218, belowCeiling)
  // Prefer a whole row below the copy before spending the side region on a tighter crop.
  const rightFit = Math.min(Math.max(0, width - copyRight) / frameWidth, height / 218) * .8
  const heightBudget = Math.max(70, (viewportHeight - 200) * .53)
  const scale = Math.min(Math.max(belowFit, rightFit), props.state.location ? heightBudget / 218 : Infinity)
  const preference = rightFit / belowFit
  const horizontalMix = Math.max(0, Math.min(1, (preference - .7) / .3))
  const verticalMix = Math.max(0, Math.min(1, (preference - 1) / .3))
  const halfFrame = frameWidth * scale / 2
  const rightCenter = (copyRight + width) / 2
  const centerX = Math.max(halfFrame, Math.min(width - halfFrame, width / 2 + (rightCenter - width / 2) * horizontalMix))
  const frameHeight = 218 * scale
  const belowTop = copyBottom + Math.max(0, height - copyBottom - frameHeight) * .75
  const rightTop = Math.max(0, height - frameHeight) * .75
  const frameTop = Math.max(0, Math.min(height - frameHeight, belowTop + (rightTop - belowTop) * verticalMix))
  const viewWidth = width / scale, viewHeight = height / scale
  const left = (leftEdge + rightEdge) / 2 - centerX / scale
  const top = 116 - frameTop / scale
  // A single vertical crop never removes a horizontal slice of a facade.
  const cropMix = Math.max(0, Math.min(1, (copyBottom - frameTop) / (5 * scale)))
  return { left, right: left + viewWidth, top, bottom: top + viewHeight,
    treeLeft: left + copyRight * horizontalMix / scale,
    clipLeft: left + copyRight * cropMix / scale,
    viewBox: `${left} ${top} ${viewWidth} ${viewHeight}` }
})
function neighborOffset(index: number, level: 'kiosk' | 'store') {
  const selected = descriptor.value.scene === 'store' ? {left:145,right:495} : {left:201,right:439}
  const neighbor = level === 'store' ? {left:145,right:495} : {left:201,right:439}
  return index === 0 ? selected.left - 20 - neighbor.right : selected.right + 20 - neighbor.left
}
const locationCount = computed(() => props.state.locations?.length ?? 0)
const latest = computed(() => [...props.state.entries].reverse().find(entry => entry.locationId === props.state.selectedLocationId && (entry.kind === 'Продажа' || entry.kind === 'Поставка')))
const status = computed(() => {
  if (!props.state.location) return 'Здесь появится ваш первый ларёк.'
  if (props.notice.includes('Недостаточно товара')) return props.notice
  if (latest.value?.kind === 'Продажа') return `Продано ${latest.value.quantity} шт. · день ${latest.value.day}`
  if (latest.value?.kind === 'Поставка') return `Поставка ${latest.value.quantity} шт. · день ${latest.value.day}`
  return 'Точка открыта. Товаров пока не поступало.'
})
const visibleSale = ref<CommittedSale | null>(null)
let saleTimer: ReturnType<typeof setTimeout> | undefined
function clearSale() { clearTimeout(saleTimer); visibleSale.value = null }
// Deliberately not immediate: mounting or switching adapters never replays a sale.
watch(() => props.sale, sale => {
  clearSale()
  if (sale && sale.locationId === props.state.selectedLocationId) {
    visibleSale.value = sale
    saleTimer = setTimeout(clearSale, 700)
  }
})
watch(() => props.state.selectedLocationId, clearSale)
onBeforeUnmount(clearSale)
</script>
<template>
  <section class="svg-store-scene rounded-borders" :class="{ 'svg-scene-compact': compactCopy, 'svg-scene-empty': !state.location }" data-testid="store-scene" data-scene-adapter="svg" aria-labelledby="scene-title">
    <div ref="copy" class="svg-scene-copy q-pa-md" :style="copyLayout">
      <div class="row items-center q-gutter-sm"><h2 id="scene-title" class="text-h6 text-weight-bold q-ma-none">{{ state.location ? state.location.name : 'Место для первого ларька' }}</h2><q-badge role="generic" color="teal-9" data-testid="scene-level">{{ !state.location ? 'Точка ещё не открыта' : descriptor.name }}</q-badge><q-badge v-if="locationCount > 1" role="generic" color="teal-1" text-color="teal-10" data-testid="scene-network">Сеть · {{ locationCount }} {{ locationCount < 5 ? 'точки' : 'точек' }}</q-badge></div>
      <p v-if="state.location" class="text-caption q-mt-xs q-mb-xs svg-scene-description">{{ descriptor.description }}</p><p class="text-body2 q-mt-xs q-mb-none" data-testid="scene-status">{{ status }}</p>
      <div v-if="!state.location" class="q-mt-md"><slot name="opening" /></div>
    </div>
    <svg ref="art" class="svg-scene-art" :viewBox="camera.viewBox" aria-hidden="true" focusable="false">
      <defs><clipPath id="svg-scene-foreground"><rect :x="camera.clipLeft" :y="camera.top" :width="Math.max(0, camera.right - camera.clipLeft)" :height="camera.bottom - camera.top" /></clipPath></defs>
      <scene-background :left="camera.left" :right="camera.right" :top="camera.top" :bottom="camera.bottom" :tree-left="camera.treeLeft" />
      <g data-scene-layer="locations" clip-path="url(#svg-scene-foreground)">
        <g v-for="(neighbor, index) in neighbors" :key="neighbor.id" :data-location-id="neighbor.id" :transform="`translate(${neighborOffset(index, levelDescriptor(config, neighbor.level ?? 'kiosk').scene)} 0)`">
          <scene-building :level="levelDescriptor(config, neighbor.level ?? 'kiosk').scene" />
        </g>
        <g v-if="state.location" data-testid="scene-selected-building" :data-location-id="state.selectedLocationId">
          <scene-building :level="descriptor.scene" />
        </g>
        <g v-else data-testid="scene-empty" fill="none" stroke="#829F7E" stroke-width="3" stroke-linecap="round" stroke-dasharray="7 7">
          <path d="M213 299h214M230 299v-91h180v91m-190-91 15-24h170l15 24" />
        </g>
      </g>
      <g data-scene-layer="transaction" clip-path="url(#svg-scene-foreground)">
        <g v-if="visibleSale" :key="visibleSale.id" data-testid="scene-sale" :data-sale-id="visibleSale.id" class="scene-sale">
          <scene-customer :level="descriptor.scene" />
        </g>
      </g>
    </svg>
  </section>
</template>
<style scoped>
/* Exception: original layered game illustration and bounded scene composition. */
.svg-store-scene{position:relative;min-height:0;min-width:0;display:flex;flex-direction:column;overflow:hidden;background:#E9F3EC}
.svg-scene-copy{position:absolute;top:0;left:0;z-index:1;overflow:auto;overscroll-behavior:contain;scroll-padding-block:8px;padding:clamp(10px,1.1vw,16px)}
.svg-scene-copy h2{font-size:clamp(18px,1.4vw,20px);line-height:1.3}
.svg-scene-copy p{font-size:12px;line-height:1.3}
.svg-scene-art{display:block;width:100%;height:100%;min-height:0;flex:1;pointer-events:none}
/* Compact copy preserves room for the illustration and scrolls feedback internally. */
.svg-scene-compact .svg-scene-copy{padding:8px}
.svg-scene-compact .svg-scene-copy h2{font-size:16px}
.svg-scene-compact .svg-scene-description,.svg-scene-empty .svg-scene-copy [data-testid="scene-level"],.svg-scene-empty .svg-scene-copy [data-testid="scene-status"]{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
.svg-scene-empty .svg-scene-copy>.q-mt-md{margin-top:8px}
.svg-scene-empty .svg-scene-copy :deep(.opening-card){padding:8px;display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.svg-scene-empty .svg-scene-copy :deep(.opening-card>p){flex:1 1 100px;margin:0;font-size:12px;line-height:1.3}
.svg-scene-empty .svg-scene-copy :deep(.opening-card>.q-banner){flex-basis:100%;margin-top:0;min-height:0;padding:8px}
.svg-scene-empty .svg-scene-copy :deep(.opening-card>.q-banner .q-banner__content){font-size:12px;line-height:1.3}
.svg-scene-empty .svg-scene-copy :deep(.opening-card .q-btn){min-height:44px;font-size:clamp(12px,calc(8px + 1vw),14px)}
.scene-sale{animation:completed-purchase 700ms ease-out both;pointer-events:none}
@keyframes completed-purchase{0%,55%{opacity:1;transform:translateX(0)}100%{opacity:0;transform:translateX(10px)}}
@media(prefers-reduced-motion:reduce){.scene-sale{animation:none}}
</style>
