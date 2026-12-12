<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { SceneCelestialBody } from './scene-presentation'
import { CelestialMotion } from './scene-celestial-motion'

const props=withDefaults(defineProps<{light:SceneCelestialBody;absoluteMinute:number;cameraKey:string;scopeKey:string;paused?:boolean;immediate?:boolean}>(),{paused:false,immediate:false})
const rendered=ref({...props.light})
const reducedMotion=ref(false)
let motionQuery:MediaQueryList|undefined
const motion=new CelestialMotion(light=>{rendered.value=light},{now:()=>performance.now(),request:frame=>requestAnimationFrame(frame),cancel:id=>cancelAnimationFrame(id)})
function updateMotion(){reducedMotion.value=motionQuery?.matches??false}
onMounted(()=>{
  motionQuery=window.matchMedia('(prefers-reduced-motion: reduce)')
  updateMotion()
  motionQuery.addEventListener('change',updateMotion)
})
watch(()=>[props.light,props.absoluteMinute,props.cameraKey,props.scopeKey,props.paused,props.immediate,reducedMotion.value] as const,()=>{
  motion.setPaused(props.paused)
  motion.update(props.light,props.absoluteMinute,JSON.stringify([props.cameraKey,props.scopeKey]),props.immediate||reducedMotion.value)
},{immediate:true})
onBeforeUnmount(()=>{
  motion.dispose()
  motionQuery?.removeEventListener('change',updateMotion)
})
</script>
<template>
  <!-- Exception: decorative SVG interpolation is isolated from model/scene updates. -->
  <g data-testid="scene-celestial" :data-light-kind="rendered.kind" :transform="`translate(${rendered.x} ${rendered.y})`">
    <path v-if="rendered.kind === 'moon'" data-testid="scene-moon" d="M8-16a18 18 0 1 0 9 24A17 17 0 0 1 8-16Z" fill="currentColor" class="text-amber-2" />
    <circle v-else data-testid="scene-sun" r="18" fill="currentColor" class="text-amber-4" />
  </g>
</template>
