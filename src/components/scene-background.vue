<script setup lang="ts">
defineProps<{ left: number; right: number; top: number }>()
</script>
<template>
  <!-- Original editable background. Shared ground line: y=300. -->
  <g data-scene-layer="background">
    <path d="M-1000-1000h2640v2360H-1000z" fill="#E9F3EC" />
    <circle :cx="Math.min(554, right - 35)" :cy="Math.max(69, top + 35)" r="23" fill="#F0CE80" />
    <path d="M-1000 279q200-20 400 0t400 0 400 0 400 0 400 0v81H-1000z" fill="#D9E5CA" />
    <path d="M-1000 300h2640v1060H-1000z" fill="#CBDCB8" />
    <g :transform="`translate(${Math.max(0, left + 45 - 70)} 0)`">
    <path d="M70 300v-92m0 38-18-20m18 7 19-17" fill="none" stroke="#6F8464" stroke-width="8" stroke-linecap="round" />
    <path d="M34 211c-16-16-10-39 6-48-2-26 16-43 37-38 20-6 39 11 38 31 22 9 25 36 10 51-9 12-29 12-40 7-14 10-38 11-51-3Z" fill="#8DAE88" />
    </g>
    <path d="M26 303h87m400 0h96" stroke="#A8C09A" stroke-width="3" stroke-linecap="round" />
    <path d="m126 314 5-9 4 9m373 12 4-8 4 8" fill="none" stroke="#9CB58B" stroke-width="2" stroke-linecap="round" />
  </g>
</template>
