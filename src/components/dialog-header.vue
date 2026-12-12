<script setup lang="ts">
withDefaults(defineProps<{ titleId:string; titleClass?:string; autofocus?:boolean; disabled?:boolean; closePopup?:boolean }>(), {
  titleClass:'',
  autofocus:false,
  disabled:false,
  closePopup:true,
})
const emit = defineEmits<{ close:[] }>()
</script>

<template>
  <q-card-section class="row items-center no-wrap q-py-sm col-auto">
    <h2 :id="titleId" tabindex="-1" :data-autofocus="autofocus || undefined" class="text-h6 q-ma-none col" :class="titleClass"><slot /></h2>
    <q-btn flat round size="lg" padding="none" color="grey-7" icon="sym_r_close" aria-label="Закрыть" :disable="disabled" v-close-popup="closePopup" @click="emit('close')" />
  </q-card-section>
  <q-separator />
</template>
