<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useQuasar, type QTable, type QTableColumn } from 'quasar'
import type { GameState } from '../game-core/game-state'
import { demoConfig, type GameConfig } from '../game-core/game-config'
import { formatMoney } from '../game-core/ledger'

const props=withDefaults(defineProps<{state:GameState;config?:GameConfig}>(),{config:()=>demoConfig})
const $q=useQuasar(),table=ref<QTable|null>(null)
const rows=computed(()=>[...props.state.entries].reverse())
const money=(value:number)=>`${value>0?'+':''}${formatMoney(value)} ${props.config.retail?.currency??'KRD'}`
const columns:QTableColumn[]=[
  {name:'day',label:'День',field:'day',align:'left'},
  {name:'kind',label:'Операция',field:'kind',align:'left'},
  {name:'cash',label:'Деньги',field:'cashDelta',format:money,align:'left'},
  {name:'stock',label:'Товар',field:'stockDelta',format:value=>value>0?`+${value}`:String(value),align:'left'},
  {name:'detail',label:'Детали',field:'detail',align:'left',classes:'evidence-cell'},
]
// Match the bounded QTable journal viewport; no custom controls or table markup.
const tableStyle=computed(()=>({maxHeight:`${Math.max(160,Math.min(520,$q.screen.height*.5))}px`,overscrollBehavior:'contain' as const}))
async function labelTable():Promise<void>{
  await nextTick();
  // Quasar 2.36 forwards ARIA to the wrapper, not its native table (T030).
  (table.value?.$el as HTMLElement|undefined)?.querySelector('table')?.setAttribute('aria-labelledby','trade-ledger-title')
}
watch([table,()=>rows.value.length],()=>{void labelTable()},{flush:'post'})
</script>
<template>
  <section class="q-pa-md"><h2 id="trade-ledger-title" class="text-h6 q-mt-none">Журнал операций</h2>
    <q-table ref="table" flat bordered virtual-scroll :table-style="tableStyle" :rows="rows" :columns="columns" row-key="id" :pagination="{rowsPerPage:0}" :rows-per-page-options="[0]" hide-pagination separator="cell" wrap-cells aria-labelledby="trade-ledger-title" no-data-label="Операций пока нет." />
  </section>
</template>
