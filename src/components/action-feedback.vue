<script setup lang="ts">
import type { ActionFeedback } from './action-feedback'
defineProps<{id:string;feedback?:ActionFeedback | undefined;pending?:boolean}>()
</script>
<template><p v-if="pending || feedback" :id="id" class="feedback" :class="pending ? 'feedback-pending' : feedback?.type === 'error' ? 'feedback-error' : 'feedback-success'"><strong>{{ pending ? 'Выполняется…' : feedback?.type === 'error' ? 'Не выполнено. ' : 'Готово. ' }}</strong><template v-if="!pending">{{ feedback?.message }}</template></p></template>
