<script setup lang="ts">
import DialogHeader from './dialog-header.vue'
import { computed, nextTick, ref, watch } from 'vue'
import { type QBanner, type QBtn } from 'quasar'

const props = defineProps<{ modelValue:boolean; resuming:boolean; resetting:boolean; error:string; resetVersion:number }>()
const emit = defineEmits<{ resume:[]; reset:[]; hidden:[] }>()
const confirming = ref(false), confirmationHidden = ref(true)
const resetLauncher = ref<QBtn|null>(null)
const errorSummary = ref<QBanner|null>(null)
const pending = computed(() => props.resuming || props.resetting)

function showConfirmation():void {
  if (pending.value) return
  confirmationHidden.value = false
  confirming.value = true
}
async function restoreResetFocus():Promise<void> {
  if (!props.modelValue || confirming.value || !confirmationHidden.value || pending.value) return
  await nextTick()
  if (!props.modelValue || confirming.value || pending.value) return
  const target = resetLauncher.value?.$el as HTMLElement | undefined
  target?.scrollIntoView({block:'nearest',inline:'nearest'})
  target?.focus({preventScroll:true})
}
function confirmationDidHide():void {
  confirmationHidden.value = true
  void restoreResetFocus()
}
watch(() => props.resetVersion, () => { confirming.value = false })
watch(pending, value => { if (!value) void restoreResetFocus() })
watch(() => props.error, async value => {
  if (!value || !props.modelValue) return
  await nextTick()
  const target = errorSummary.value?.$el as HTMLElement | undefined
  target?.scrollIntoView({block:'nearest',inline:'nearest'})
  target?.focus({preventScroll:true})
})
</script>

<template>
  <q-dialog :model-value="modelValue" :persistent="pending" aria-labelledby="menu-title" @update:model-value="value => { if (!value && !pending) emit('resume') }" @hide="emit('hidden')">
    <q-card class="game-menu column no-wrap">
      <DialogHeader title-id="menu-title" autofocus :disabled="pending" :close-popup="false" @close="emit('resume')">Меню</DialogHeader>
      <q-card-section class="col scroll column q-gutter-md">
        <q-banner v-if="error && !confirming" ref="errorSummary" role="alert" tabindex="-1" class="bg-red-1 text-negative">{{ error }}</q-banner>
        <q-btn label="Продолжить игру" icon="sym_r_play_arrow" color="primary" no-caps padding="12px 16px" :loading="resuming" :disable="pending" @click="emit('resume')" />
        <q-btn ref="resetLauncher" label="Начать сначала" icon="sym_r_restart_alt" outline color="primary" no-caps padding="12px 16px" :disable="pending" aria-haspopup="dialog" @click="showConfirmation" />
      </q-card-section>
    </q-card>
  </q-dialog>
  <q-dialog v-model="confirming" :persistent="resetting" aria-labelledby="reset-game-title" aria-describedby="reset-game-warning" @hide="confirmationDidHide">
    <q-card class="game-menu column no-wrap" :aria-busy="resetting">
      <DialogHeader title-id="reset-game-title" autofocus :disabled="resetting">Начать игру сначала?</DialogHeader>
      <q-card-section class="col scroll">
        <p id="reset-game-warning" class="q-mt-none">Весь прогресс и вся история игры будут потеряны. Начать новую игру с нуля?</p>
        <q-banner v-if="error" ref="errorSummary" role="alert" tabindex="-1" class="bg-red-1 text-negative">{{ error }}</q-banner>
      </q-card-section>
      <q-card-actions align="right" class="col-auto q-pa-md q-pt-none">
        <q-btn flat label="Отмена" color="primary" no-caps padding="12px 16px" :disable="resetting" v-close-popup />
        <q-btn label="Начать сначала" color="negative" no-caps padding="12px 16px" :loading="resetting" :disable="resetting" @click="emit('reset')" />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<style scoped>
/* Exception: bounded dialog composition keeps the menu and reset actions reachable. */
.game-menu{width:400px;max-width:calc(100vw - 48px)!important;max-height:calc(100dvh - 48px)!important;min-height:0}
.game-menu>.scroll{min-height:0;overscroll-behavior:contain}
</style>
