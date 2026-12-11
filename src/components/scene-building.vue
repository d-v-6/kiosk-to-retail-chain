<script setup lang="ts">
import type { LocationPalette } from '../game-core/game-state'
withDefaults(defineProps<{ level: 'kiosk' | 'store'; palette?:LocationPalette }>(), { palette:() => ({wall:'#FFF5E5',roof:'#C97858',accent:'#6E9380'}) })
</script>
<template>
  <!-- Exception: original SVG elevations use the saved location palette; geometry stays fixed. -->
  <g :data-building="level" stroke="#294D43" stroke-linejoin="round" stroke-linecap="round">
    <template v-if="level === 'kiosk'">
      <ellipse cx="320" cy="302" rx="125" ry="9" fill="#ABC39B" stroke="none" />
      <path d="M210 172h220v128H210z" :fill="palette.wall" stroke-width="3" />
      <path d="M211.5 172h217v14h-217z" fill="#E8DCC6" stroke="none" />
      <path d="m201 173 17-28h204l17 28Z" :fill="palette.roof" stroke-width="3" />
      <path d="M230 201h122v61H230z" fill="#BDDAD2" stroke-width="3" />
      <path d="M237 208h39v46h-39z" fill="#DCECE2" stroke="none" />
      <path d="M291 202v59" fill="none" stroke-width="2" />
      <path d="M224 261h134v9H224z" fill="#D8AE7E" stroke-width="3" />
      <path d="M370 199h40v101h-40z" :fill="palette.accent" stroke-width="3" />
      <path d="M378 208h24v46h-24z" fill="#C7DFD6" stroke="none" />
      <path d="M400 268v7" fill="none" stroke="#FFF5E5" stroke-width="3" />
      <path d="M276 148h88v23h-88z" fill="#FFF5E5" stroke-width="2" />
      <path d="M296 160h48" stroke="#507566" stroke-width="4" />
    </template>
    <template v-else>
      <ellipse cx="320" cy="302" rx="178" ry="10" fill="#ABC39B" stroke="none" />
      <path d="M155 151h330v149H155z" :fill="palette.wall" stroke-width="3" />
      <path d="M156.5 151h327v17h-327z" fill="#E8DCC6" stroke="none" />
      <path d="m145 152 14-29h322l14 29Z" :fill="palette.roof" stroke-width="3" />
      <path d="M174 193h103v89H174zm119 0h103v89H293z" fill="#BDDAD2" stroke-width="3" />
      <path d="M182 201h34v72h-34zm119 0h34v72h-34z" fill="#DCECE2" stroke="none" />
      <path d="M226 194v87m119-87v87" fill="none" stroke-width="2" />
      <path d="M414 187h51v113h-51z" :fill="palette.accent" stroke-width="3" />
      <path d="M422 196h35v67h-35z" fill="#C7DFD6" stroke="none" />
      <path d="M454 275v8" stroke="#FFF5E5" stroke-width="3" />
      <path d="M249 128h142v21H249z" fill="#FFF5E5" stroke-width="2" />
      <path d="M286 139h68" stroke="#507566" stroke-width="4" />
    </template>
  </g>
</template>
