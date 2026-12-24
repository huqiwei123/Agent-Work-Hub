<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import { X } from 'lucide-vue-next'

const props = defineProps<{ title: string; width?: number; submit?: string; danger?: boolean; disabled?: boolean; draft?: unknown; preview?: boolean }>()
const emit = defineEmits<{ close: []; submit: [] }>()
const modal = ref<HTMLDialogElement>()
const form = ref<HTMLFormElement>()
const confirming = ref(false)
const initial = JSON.stringify(props.draft)
const dismissOnBackdrop = document.documentElement.dataset.desk === 'ideas'
function close() {
  if (initial !== JSON.stringify(props.draft)) confirming.value = true
  else emit('close')
}
async function save() {
  confirming.value = false
  await nextTick()
  form.value?.requestSubmit()
}
onMounted(() => {
  modal.value!.showModal()
  modal.value!.querySelector<HTMLElement>('[autofocus]')?.focus()
})
</script>

<template>
  <Teleport to="body">
    <dialog ref="modal" class="desk-dialog" :aria-label="title" :style="{ width: (width || 470) + 'px' }"
      :data-awh-preview="preview || undefined" :closedby="preview || dismissOnBackdrop ? 'any' : undefined" @cancel.prevent="close">
      <form ref="form" @submit.prevent="!disabled && emit('submit')">
        <div class="line dialog-title">
          <h2 class="grow cut">{{ title }}</h2>
          <slot name="head" />
          <button type="button" class="icon-btn" aria-label="关闭" @click="close"><X /></button>
        </div>
        <div class="dialog-body stack"><slot /></div>
        <div v-if="submit || $slots.footer" class="line dialog-actions">
          <slot name="footer" />
          <template v-if="submit">
            <span class="grow" />
            <button type="button" class="action" @click="close">取消</button>
            <button class="action solid" :class="{ destructive: danger }" :disabled="disabled">{{ submit }}</button>
          </template>
        </div>
      </form>
    </dialog>
  </Teleport>
  <DeskDialog v-if="confirming" title="尚未保存" :width="410" @close="confirming = false">
    <p>{{ disabled ? '当前内容还不能保存。可以继续编辑，或放弃这次更改。' : '关闭前要保存这次更改吗？' }}</p>
    <template #footer>
      <button type="button" class="warn" @click="emit('close')">不保存</button>
      <span class="grow" />
      <button type="button" class="action" autofocus @click="confirming = false">继续编辑</button>
      <button type="button" class="action solid" :disabled="disabled" @click="save">保存</button>
    </template>
  </DeskDialog>
</template>
