<script setup lang="ts">
import type { ActionFeedback } from './action-feedback'
defineProps<{id:string;feedback?:ActionFeedback | undefined;pending?:boolean}>()
</script>
<template><q-banner v-if="pending || feedback?.type === 'error'" :id="id" class="q-mt-md" :class="pending ? 'bg-grey-2 text-grey-9' : 'bg-red-1 text-negative'" :role="pending ? 'status' : 'alert'"><strong>{{ pending ? 'Выполняется…' : 'Не выполнено. ' }}</strong><template v-if="!pending">{{ feedback?.message }}</template></q-banner></template>
