<script setup lang="ts">
withDefaults(defineProps<{ level:'kiosk'|'store'; purchased?:boolean }>(), { purchased:true })
</script>
<template>
  <!-- Exception: a decorative scene character has no Quasar equivalent. -->
  <g :transform="level === 'store' ? 'translate(58 0)' : undefined">
    <ellipse cx="337" cy="303" rx="22" ry="5" fill="#91AD86" />
    <path d="m329 277-2 23m18-23 3 23" stroke="#294D43" stroke-width="6" stroke-linecap="round" />
    <path d="M323 246q14-10 27 0l5 34h-37z" fill="#BA6953" stroke="#294D43" stroke-width="2.5" stroke-linejoin="round" />
    <circle cx="337" cy="231" r="11" fill="#D6A880" stroke="#294D43" stroke-width="2.5" />
    <path d="M327 227q1-12 12-9 8 1 9 11l-8-4-13 2Z" fill="#294D43" />
    <path :d="purchased ? 'm348 252 13 10' : 'm348 252 5 19'" fill="none" stroke="#294D43" stroke-width="5" stroke-linecap="round" />
    <template v-if="purchased"><path d="M357 262h17l3 22h-23z" fill="#EEC586" stroke="#294D43" stroke-width="2.5" stroke-linejoin="round" /><path d="M361 262v-4a5 5 0 0 1 10 0v4" fill="none" stroke="#294D43" stroke-width="2" /></template>
  </g>
</template>
