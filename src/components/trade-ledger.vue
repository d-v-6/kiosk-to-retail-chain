<script setup lang="ts">
import type { GameState } from '../game-core/game-state'
defineProps<{ state: GameState }>()
</script>
<template><section class="panel ledger"><h2>Журнал операций</h2><p v-if="!state.entries.length">Операций пока нет.</p><div v-else class="table-wrap"><table><thead><tr><th>День</th><th>Операция</th><th>Деньги</th><th>Товар</th><th>Детали</th></tr></thead><tbody><tr v-for="entry in [...state.entries].reverse()" :key="entry.id"><td>{{ entry.day }}</td><td>{{ entry.kind }}</td><td>{{ entry.cashDelta > 0 ? '+' : '' }}{{ entry.cashDelta }}</td><td>{{ entry.stockDelta > 0 ? '+' : '' }}{{ entry.stockDelta }}</td><td>{{ entry.detail }}</td></tr></tbody></table></div></section></template>
