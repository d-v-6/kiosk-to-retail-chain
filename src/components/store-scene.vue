<script setup lang="ts">
import { computed } from 'vue'
import { stock, type GameState } from '../game-core/game-state'
import { levelDescriptor, type GameConfig } from '../game-core/game-config'
const props = defineProps<{ state: GameState; notice: string; config: GameConfig }>()
const descriptor = computed(() => levelDescriptor(props.config, props.state.location?.level ?? 'kiosk'))
const sceneLevel = computed(() => descriptor.value.scene)
const latest = computed(() => [...props.state.entries].reverse().find(e => e.locationId === props.state.selectedLocationId && (e.kind === 'Продажа' || e.kind === 'Поставка')))
const status = computed(() => {
  if (!props.state.location) return 'Здесь появится ваш первый ларёк.'
  if (props.notice.includes('Недостаточно товара')) return props.notice
  if (latest.value?.kind === 'Продажа') return `Продано ${latest.value.quantity} шт. · день ${latest.value.day}`
  if (latest.value?.kind === 'Поставка') return `Поставка ${latest.value.quantity} шт. · день ${latest.value.day}`
  return 'Точка открыта. Товаров пока не поступало.'
})
const windowX = computed(() => sceneLevel.value === 'store' ? 130 : 169)
const windowWidth = computed(() => sceneLevel.value === 'store' ? 92 : 72)
const clock = computed(() => `${String(Math.floor(props.state.hour)).padStart(2, '0')}:${String(Math.round((props.state.hour % 1) * 60)).padStart(2, '0')}`)
</script>
<template>
  <section class="store-scene" data-testid="store-scene" aria-labelledby="scene-title">
    <div class="scene-copy"><span class="scene-label">ИГРОВОЙ МИР</span><h2 id="scene-title">{{ state.location ? state.location.name : 'Место для первого ларька' }}</h2><p class="scene-type" data-testid="scene-level">{{ !state.location ? 'Точка ещё не открыта' : descriptor.name }}</p><p v-if="state.location" class="scene-status">{{ descriptor.description }}</p><p class="scene-status" data-testid="scene-status">{{ status }}</p><div class="scene-facts"><span>День {{ state.day }} · {{ clock }}</span><span v-if="state.location">Чай на складе: {{ stock(state) }}</span></div><slot name="opening" /></div>
    <svg class="scene-art" viewBox="0 0 480 210" role="img" :aria-label="!state.location ? 'Пустое место для ларька' : sceneLevel === 'store' ? 'Магазин и покупатели' : 'Ларёк и покупатели'">
      <rect x="0" y="170" width="480" height="40" rx="8" fill="#d6e8d4"/><circle cx="420" cy="37" r="24" fill="#f3d999"/><path d="M38 169V83l18-18 17 18v86" fill="#b7d4be"/><circle cx="55" cy="60" r="25" fill="#a5c9ab"/>
      <template v-if="state.location"><rect :x="sceneLevel === 'store' ? 110 : 150" y="64" :width="sceneLevel === 'store' ? 240 : 160" height="108" rx="8" fill="#fffaf0" stroke="#2c6144" stroke-width="4"/><path :d="sceneLevel === 'store' ? 'M100 65h260l-14-27H114z' : 'M140 65h180l-13-27H153z'" fill="#d99070" stroke="#a65d47" stroke-width="3"/><rect :x="windowX" y="90" :width="windowWidth" height="55" rx="3" fill="#cfe6df" stroke="#4b8064" stroke-width="3"/><path :d="`M${windowX + windowWidth / 2} 91v53M${windowX} 118h${windowWidth}`" stroke="#8ab7a2" stroke-width="2"/><rect :x="sceneLevel === 'store' ? 281 : 264" y="96" width="35" height="76" rx="3" fill="#5b8c6b"/><circle :cx="sceneLevel === 'store' ? 309 : 292" cy="135" r="2" fill="#fff"/><rect :x="sceneLevel === 'store' ? 145 : 178" y="50" width="105" height="12" rx="6" fill="#fff2db"/><circle cx="384" cy="119" r="11" fill="#daaa89"/><path d="M369 168v-30q15-15 30 0v30" fill="#a65d47"/><circle cx="89" cy="126" r="10" fill="#c99a7c"/><path d="M76 168v-26q13-12 26 0v26" fill="#527a9a"/></template>
      <template v-else><path d="M146 170h190" stroke="#84a98c" stroke-width="4" stroke-dasharray="8 7"/><path d="M190 170v-60h100v60M181 110h118" fill="none" stroke="#9dbca3" stroke-width="4" stroke-dasharray="8 7"/><circle cx="220" cy="87" r="13" fill="#d4e5d2"/><path d="M220 80v14m-7-7h14" stroke="#5d8a69" stroke-width="3"/></template>
    </svg>
  </section>
</template>
<style scoped>
.store-scene{display:grid;grid-template-columns:minmax(0,1fr) minmax(230px,42%);align-items:center;gap:12px;background:#edf5e9;border:1px solid #d5e5d1;border-radius:16px;padding:24px;margin:0 0 16px;overflow:hidden}.scene-copy{min-width:0}.scene-label{font-size:.72rem;letter-spacing:.13em;font-weight:800;color:#397455}.scene-copy h2{margin:8px 0 4px;font-size:1.45rem}.scene-type{font-weight:700;color:#2b6544;margin:0 0 12px}.scene-status{margin:0 0 14px;color:#294c39;overflow-wrap:anywhere}.scene-facts{display:flex;flex-wrap:wrap;gap:8px}.scene-facts span{background:#fff;border:1px solid #d7e8d4;padding:6px 10px;border-radius:8px;font-size:.85rem;font-weight:650}.scene-art{display:block;width:100%;height:auto;max-height:210px}@media(max-width:650px){.store-scene{grid-template-columns:1fr;padding:18px}.scene-art{max-height:150px}.scene-copy h2{font-size:1.25rem}}
</style>
