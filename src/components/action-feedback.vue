<script setup lang="ts">
import type { ActionFeedback } from './action-feedback'
defineProps<{id:string;feedback?:ActionFeedback | undefined;pending?:boolean}>()
</script>
<template><q-banner v-if="pending || feedback" :id="id" class="q-mt-md" :class="pending ? 'bg-grey-2 text-grey-9' : feedback?.type === 'error' ? 'bg-red-1 text-negative' : 'bg-teal-1 text-teal-10'"><strong>{{ pending ? 'Выполняется…' : feedback?.type === 'error' ? 'Не выполнено. ' : 'Готово. ' }}</strong><template v-if="!pending">{{ feedback?.message }}</template></q-banner></template>
