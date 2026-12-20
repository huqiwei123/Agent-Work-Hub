<script setup lang="ts">
import { ref, watch } from 'vue'
import { CircleCheck, CircleAlert } from 'lucide-vue-next'
import { status, confirmation } from '../sdk/desk'
import DeskDialog from './DeskDialog.vue'
defineEmits<{ retry: [] }>()
const popup = ref<HTMLElement>()
watch(() => status.message, (message) => {
  if (message) popup.value?.showPopover()
  else popup.value?.hidePopover()
}, { flush: 'post' })
function answer(ok: boolean) {
  confirmation.value?.finish(ok)
  confirmation.value = undefined
}
</script>

<template>
  <div v-if="status.saveError" class="save-warning line" role="alert">
    无法保存 · {{ status.saveError }}<button class="action" @click="$emit('retry')">重试</button>
  </div>
  <div ref="popup" role="status" popover="manual" class="desk-toast">
    <CircleAlert v-if="status.error" /><CircleCheck v-else />{{ status.message }}
  </div>
  <DeskDialog v-if="confirmation" :title="confirmation.title" :submit="confirmation.action" :width="390"
    danger @close="answer(false)" @submit="answer(true)">
    <p v-if="confirmation.detail" class="subtle">{{ confirmation.detail }}</p>
  </DeskDialog>
</template>
