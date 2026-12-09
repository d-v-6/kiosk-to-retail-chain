<script setup lang="ts">
import { computed } from 'vue'
import type { GameState } from '../game-core/game-state'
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
</script>
<template>
  <section class="store-scene bg-teal-1 rounded-borders" data-testid="store-scene" aria-labelledby="scene-title">
    <div class="scene-copy q-pa-md">
      <div class="row items-center q-gutter-sm"><h2 id="scene-title" class="text-h6 text-weight-bold q-ma-none">{{ state.location ? state.location.name : 'Место для первого ларька' }}</h2><q-badge role="generic" color="teal-9" data-testid="scene-level">{{ !state.location ? 'Точка ещё не открыта' : descriptor.name }}</q-badge></div>
      <p v-if="state.location" class="text-caption q-mt-xs q-mb-xs scene-description">{{ descriptor.description }}</p><p class="text-body2 q-mt-xs q-mb-none" data-testid="scene-status">{{ status }}</p>
      <div v-if="!state.location" class="q-mt-md"><slot name="opening" /></div>
    </div>
    <svg class="scene-art" viewBox="0 0 480 210" role="img" :aria-label="!state.location ? 'Пустое место для ларька' : sceneLevel === 'store' ? 'Магазин и покупатели' : 'Ларёк и покупатели'">
      <rect x="0" y="170" width="480" height="40" rx="8" fill="#d6e8d4"/><circle cx="420" cy="37" r="24" fill="#f3d999"/><path d="M38 169V83l18-18 17 18v86" fill="#b7d4be"/><circle cx="55" cy="60" r="25" fill="#a5c9ab"/>
      <template v-if="state.location"><rect :x="sceneLevel === 'store' ? 110 : 150" y="64" :width="sceneLevel === 'store' ? 240 : 160" height="108" rx="8" fill="#fffaf0" stroke="#2c6144" stroke-width="4"/><path :d="sceneLevel === 'store' ? 'M100 65h260l-14-27H114z' : 'M140 65h180l-13-27H153z'" fill="#d99070" stroke="#a65d47" stroke-width="3"/><rect :x="windowX" y="90" :width="windowWidth" height="55" rx="3" fill="#cfe6df" stroke="#4b8064" stroke-width="3"/><path :d="`M${windowX + windowWidth / 2} 91v53M${windowX} 118h${windowWidth}`" stroke="#8ab7a2" stroke-width="2"/><rect :x="sceneLevel === 'store' ? 281 : 264" y="96" width="35" height="76" rx="3" fill="#5b8c6b"/><circle :cx="sceneLevel === 'store' ? 309 : 292" cy="135" r="2" fill="#fff"/><rect :x="sceneLevel === 'store' ? 145 : 178" y="50" width="105" height="12" rx="6" fill="#fff2db"/><circle cx="384" cy="119" r="11" fill="#daaa89"/><path d="M369 168v-30q15-15 30 0v30" fill="#a65d47"/><circle cx="89" cy="126" r="10" fill="#c99a7c"/><path d="M76 168v-26q13-12 26 0v26" fill="#527a9a"/></template>
      <template v-else><path d="M146 170h190" stroke="#84a98c" stroke-width="4" stroke-dasharray="8 7"/><path d="M190 170v-60h100v60M181 110h118" fill="none" stroke="#9dbca3" stroke-width="4" stroke-dasharray="8 7"/><circle cx="220" cy="87" r="13" fill="#d4e5d2"/><path d="M220 80v14m-7-7h14" stroke="#5d8a69" stroke-width="3"/></template>
    </svg>
  </section>
</template>
<style scoped>
/* Exception: state-driven store illustration and its HUD scene composition. */
.store-scene{position:relative;min-height:0;min-width:0;display:flex;flex-direction:column;overflow:hidden}
.scene-copy{position:relative;z-index:1;flex-shrink:0}
.scene-art{display:block;width:100%;height:100%;min-height:0;flex:1;object-fit:contain}
@media(min-width:900px){.scene-copy{position:absolute;top:8px;left:8px;max-width:45%}.scene-art{padding:40px 32px 0}}
@media(max-height:500px){.scene-copy{position:absolute;top:0;left:0;padding:8px;max-width:43%}.scene-copy h2{font-size:15px}.scene-description{display:none}.scene-copy p{font-size:11px;line-height:1.2}.scene-art{padding-left:24%}.scene-copy:has(.opening-card){max-width:55%}}
</style>
