<script setup lang="ts">
const props = defineProps<{ left: number; right: number; top: number; bottom: number; treeLeft: number }>()
function hillPath() {
  const start = Math.floor(props.left / 400) * 400
  const end = Math.ceil(props.right / 400) * 400
  let path = `M${start} 279`
  for (let x = start; x < end; x += 400) path += `q200 ${Math.abs(x / 400) % 2 ? 20 : -20} 400 0`
  return `${path}V${Math.max(360, props.bottom + 1)}H${start}Z`
}
</script>
<template>
  <!-- Original editable background. Shared ground line: y=300. -->
  <g data-scene-layer="background">
    <rect :x="left - 1" :y="top - 1" :width="right - left + 2" :height="bottom - top + 2" fill="#E9F3EC" />
    <circle :cx="Math.min(554, right - 35)" :cy="Math.max(69, top + 35)" r="23" fill="#F0CE80" />
    <path :d="hillPath()" fill="#D9E5CA" />
    <rect :x="left - 1" y="300" :width="right - left + 2" :height="Math.max(1, bottom - 299)" fill="#CBDCB8" />
    <g :transform="`translate(${Math.max(0, treeLeft + 45 - 70)} 0)`">
    <path d="M70 300v-106m0 52-24-36m24 23 25-26" fill="none" stroke="#6F8464" stroke-width="8" stroke-linecap="round" />
    <path d="M34 211c-16-16-10-39 6-48-2-26 16-43 37-38 20-6 39 11 38 31 22 9 25 36 10 51-9 12-29 12-40 7-14 10-38 11-51-3Z" fill="#8DAE88" />
    </g>
    <path d="M26 303h87m400 0h96" stroke="#A8C09A" stroke-width="3" stroke-linecap="round" />
    <path d="m126 314 5-9 4 9m373 12 4-8 4 8" fill="none" stroke="#9CB58B" stroke-width="2" stroke-linecap="round" />
  </g>
</template>
