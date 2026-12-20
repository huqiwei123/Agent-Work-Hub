<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { X } from 'lucide-vue-next'

defineProps<{ title: string; width?: number; submit?: string; danger?: boolean; disabled?: boolean }>()
const emit = defineEmits<{ close: []; submit: [] }>()
const modal = ref<HTMLDialogElement>()
onMounted(() => {
  modal.value!.showModal()
  modal.value!.querySelector<HTMLElement>('[autofocus]')?.focus()
})
</script>

<template>
  <Teleport to="body">
    <dialog ref="modal" class="desk-dialog" :aria-label="title" :style="{ width: (width || 470) + 'px' }"
      @cancel.prevent="emit('close')">
      <form @submit.prevent="!disabled && emit('submit')">
        <div class="line dialog-title">
          <h2 class="grow cut">{{ title }}</h2>
          <slot name="head" />
          <button type="button" class="icon-btn" aria-label="关闭" @click="emit('close')"><X /></button>
        </div>
        <div class="dialog-body stack"><slot /></div>
        <div v-if="submit || $slots.footer" class="line dialog-actions">
          <slot name="footer" />
          <template v-if="submit">
            <span class="grow" />
            <button type="button" class="action" @click="emit('close')">取消</button>
            <button class="action solid" :class="{ destructive: danger }" :disabled="disabled">{{ submit }}</button>
          </template>
        </div>
      </form>
    </dialog>
  </Teleport>
</template>
