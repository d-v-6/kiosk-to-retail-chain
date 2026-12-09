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
const artFrame = ref({ width: 640, height: 360 })
let resizeObserver: ResizeObserver | undefined
onMounted(() => {
  resizeObserver = new ResizeObserver(entries => {
    const rect = entries[0]?.contentRect
    if (rect && rect.width > 0 && rect.height > 0) artFrame.value = { width: rect.width, height: rect.height }
  })
  if (art.value) resizeObserver.observe(art.value)
})
onBeforeUnmount(() => resizeObserver?.disconnect())
const camera = computed(() => {
  const { width, height } = artFrame.value
  const short = height < 220
  const scale = Math.min(width / (width < 600 ? 440 : 640), height / (short ? 190 : 360))
  const viewWidth = width / scale, viewHeight = height / scale
  const left = 320 - viewWidth / 2, top = 300 - viewHeight * (short ? .95 : .75)
  return { left, right: left + viewWidth, top, viewBox: `${left} ${top} ${viewWidth} ${viewHeight}` }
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
  <section class="svg-store-scene rounded-borders" data-testid="store-scene" data-scene-adapter="svg" aria-labelledby="scene-title">
    <div class="svg-scene-copy q-pa-md">
      <div class="row items-center q-gutter-sm"><h2 id="scene-title" class="text-h6 text-weight-bold q-ma-none">{{ state.location ? state.location.name : 'Место для первого ларька' }}</h2><q-badge role="generic" color="teal-9" data-testid="scene-level">{{ !state.location ? 'Точка ещё не открыта' : descriptor.name }}</q-badge><q-badge v-if="locationCount > 1" role="generic" color="teal-1" text-color="teal-10" data-testid="scene-network">Сеть · {{ locationCount }} {{ locationCount < 5 ? 'точки' : 'точек' }}</q-badge></div>
      <p v-if="state.location" class="text-caption q-mt-xs q-mb-xs svg-scene-description">{{ descriptor.description }}</p><p class="text-body2 q-mt-xs q-mb-none" data-testid="scene-status">{{ status }}</p>
      <div v-if="!state.location" class="q-mt-md"><slot name="opening" /></div>
    </div>
    <svg ref="art" class="svg-scene-art" :viewBox="camera.viewBox" aria-hidden="true" focusable="false">
      <scene-background :left="camera.left" :right="camera.right" :top="camera.top" />
      <g data-scene-layer="locations">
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
      <g data-scene-layer="transaction">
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
.svg-scene-copy{position:relative;z-index:1;flex-shrink:0}
.svg-scene-art{display:block;width:100%;height:100%;min-height:0;flex:1;pointer-events:none}
.scene-sale{animation:completed-purchase 700ms ease-out both;pointer-events:none}
@keyframes completed-purchase{0%,55%{opacity:1;transform:translateX(0)}100%{opacity:0;transform:translateX(10px)}}
@media(prefers-reduced-motion:reduce){.scene-sale{animation:none}}
@media(min-width:900px){.svg-scene-copy{position:absolute;top:8px;left:8px;max-width:45%}.svg-scene-art{padding:40px 32px 0}}
@media(max-width:599px) and (max-height:650px){.svg-scene-copy{padding:10px 12px}.svg-scene-copy h2{font-size:18px;line-height:1.3}.svg-scene-description{display:none}.svg-scene-copy p{font-size:12px;line-height:1.3}}
@media(max-height:500px){.svg-scene-copy{position:absolute;top:0;left:0;padding:8px;max-width:43%}.svg-scene-copy h2{font-size:15px}.svg-scene-description{display:none}.svg-scene-copy p{font-size:11px;line-height:1.2}.svg-scene-art{padding-left:24%}.svg-scene-copy:has(.opening-card){max-width:55%}}
</style>
