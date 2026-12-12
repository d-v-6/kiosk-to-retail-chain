<script setup lang="ts">
import { computed } from 'vue'
import type { DayPhase } from '../game-core/game-config'
import type { SceneCelestialBody } from './scene-presentation'
import SceneCelestial from './scene-celestial.vue'
const props = withDefaults(defineProps<{ left:number; right:number; top:number; bottom:number; light:SceneCelestialBody; absoluteMinute:number; cameraKey:string; scopeKey:string; paused?:boolean; immediate?:boolean; lightingFilter?:string|undefined; phase?:DayPhase }>(), { phase:'day',paused:false,immediate:false })
const palettes = {
  morning:{sky:'text-amber-1',hill:'text-light-green-2',ground:'text-light-green-3',tree:'text-green-5',trunk:'text-green-8',detail:'text-light-green-5'},
  day:{sky:'text-green-1',hill:'text-light-green-2',ground:'text-light-green-3',tree:'text-green-4',trunk:'text-green-8',detail:'text-light-green-5'},
  evening:{sky:'text-deep-orange-2',hill:'text-deep-orange-3',ground:'text-brown-3',tree:'text-brown-5',trunk:'text-brown-8',detail:'text-brown-5'},
  night:{sky:'text-blue-grey-10',hill:'text-blue-grey-8',ground:'text-blue-grey-9',tree:'text-blue-grey-7',trunk:'text-blue-grey-7',detail:'text-blue-grey-7'},
}
const palette = computed(() => palettes[props.phase])
function hillPath() {
  const start = Math.floor(props.left / 400) * 400
  const end = Math.ceil(props.right / 400) * 400
  let path = `M${start} 279`
  for (let x = start; x < end; x += 400) path += `q200 ${Math.abs(x / 400) % 2 ? 20 : -20} 400 0`
  return `${path}V${Math.max(360, props.bottom + 1)}H${start}Z`
}
</script>
<template>
  <!-- Exception: original SVG scenery; Quasar color utilities vary lighting, never geometry. -->
  <g data-scene-layer="background" :data-palette="phase">
    <rect :x="left - 1" :y="top - 1" :width="right - left + 2" :height="bottom - top + 2" fill="currentColor" :class="palette.sky" :filter="lightingFilter" />
    <scene-celestial :light="light" :absolute-minute="absoluteMinute" :camera-key="cameraKey" :scope-key="scopeKey" :paused="paused" :immediate="immediate" />
    <g data-scene-layer="landscape" :filter="lightingFilter">
    <path :d="hillPath()" fill="currentColor" :class="palette.hill" />
    <rect data-testid="scene-ground" :x="left - 1" y="300" :width="right - left + 2" :height="Math.max(1, bottom - 299)" fill="currentColor" :class="palette.ground" />
    <g data-testid="scene-tree">
      <path d="M70 300v-106m0 52-24-36m24 23 25-26" fill="none" stroke="currentColor" :class="palette.trunk" stroke-width="8" stroke-linecap="round" />
      <path d="M34 211c-16-16-10-39 6-48-2-26 16-43 37-38 20-6 39 11 38 31 22 9 25 36 10 51-9 12-29 12-40 7-14 10-38 11-51-3Z" fill="currentColor" :class="palette.tree" />
    </g>
    <path d="M26 303h87m400 0h96" stroke="currentColor" :class="palette.detail" stroke-width="3" stroke-linecap="round" />
    <path d="m126 314 5-9 4 9m373 12 4-8 4 8" fill="none" stroke="currentColor" :class="palette.detail" stroke-width="2" stroke-linecap="round" />
    </g>
  </g>
</template>
