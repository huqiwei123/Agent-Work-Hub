<script setup lang="ts">
import { onUnmounted, ref } from 'vue'
import { attachmentImageLimit, contextLimit, type ChatAttachment } from '../../packages/shared/agent'
import I from '../../packages/ui/Icon.vue'
import ChatImageTag from './ChatImageTag.vue'
import { confirmReference, errorText } from './agent'
import { call } from './store'

const files = defineModel<ChatAttachment[]>({ required: true })
const emit = defineEmits<{ ready: [] }>()
const confirmation = ref<{ label: string; message: string; finish: (ok: boolean) => void }>()
const error = ref('')
const dragging = ref(false)
const busy = ref(false)
let closed = false
onUnmounted(() => {
  closed = true
  confirmation.value?.finish(false)
})

// Keep prompts inside the sidebar, outside the native app view.
function ask(label: string, message: string) {
  return new Promise<boolean>(resolve => {
    confirmation.value = { label, message, finish(ok) {
      confirmation.value = undefined
      resolve(ok)
    } }
  })
}

function drag(event: DragEvent) {
  if (!event.dataTransfer?.types.includes('Files')) return
  event.preventDefault()
  dragging.value = !busy.value && !confirmation.value
  event.dataTransfer.dropEffect = dragging.value ? 'copy' : 'none'
}
function dragleave(event: DragEvent) {
  if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) dragging.value = false
}
function drop(event: DragEvent) {
  dragging.value = false
  const dropped = Array.from(event.dataTransfer?.files ?? [])
  if (!dropped.length) return
  event.preventDefault()
  return attach(dropped)
}
function paste(event: ClipboardEvent) {
  if (event.defaultPrevented || !(event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement)
    || !event.target.closest('.compose') || event.target.readOnly) return
  const images = Array.from(event.clipboardData?.files ?? []).filter(file => file.type.startsWith('image/'))
  if (!images.length) return
  event.preventDefault()
  return attach(images)
}
async function attach(dropped: File[]) {
  if (busy.value || confirmation.value) return
  error.value = ''
  busy.value = true
  try {
    for (const file of dropped) {
      if (closed) return
      try {
        if (!await confirmReference(file.name, (label, message) => ask(label, file.name + ' · ' + message))) continue
        const data: ChatAttachment = await call('readChatFile', file)
        if (closed) return
        if (files.value.some(f => data.image ? f.image === data.image : f.name === data.name && f.text === data.text)) continue
        if (files.value.reduce((n, f) => n + f.image.length, data.image.length) > attachmentImageLimit)
          throw Error('图片总大小超出限制，请减少图片')
        if (files.value.reduce((n, f) => n + f.text.length, data.text.length) > contextLimit)
          throw Error('附件正文过长，请减少文件')
        files.value = [...files.value, data]
      } catch (e) {
        error.value = file.name + ' · ' + errorText(e)
      }
    }
    if (!closed) emit('ready')
  } finally {
    busy.value = false
  }
}
defineExpose({ busy, events: { dragenter: drag, dragover: drag, dragleave, drop, paste } })
</script>
<template>
  <div v-if="dragging" class="drop-hint">松开添加附件，仅本次发送</div>
  <div v-if="confirmation" class="attachment-note" role="alertdialog" :aria-label="confirmation.label">
    {{ confirmation.message }}
    <button type="button" class="blue" @click="confirmation.finish(true)">{{ confirmation.label }}</button>
    <button type="button" @click="confirmation.finish(false)">取消</button>
  </div>
  <div v-if="error" role="alert" class="attachment-note">
    {{ error }} <button type="button" class="blue" @click="error = ''">知道了</button>
  </div>
  <div class="chat-attachments scroll" aria-live="polite">
    <slot />
    <template v-for="(file, i) in files" :key="i">
      <ChatImageTag v-if="file.image" class="attachment" :file :files :disabled="!!confirmation"
        @remove="files = files.filter((_, index) => index !== i)" />
      <span v-else class="chat-reference attachment" :title="file.name">
        <I name="file" :size="16" />
        <span class="cut">{{ file.name }}</span>
        <button type="button" class="remove" title="移除附件" :aria-label="'移除附件 ' + file.name" :disabled="!!confirmation"
          @click="files = files.filter((_, index) => index !== i)"><I name="close" :size="14" /></button>
      </span>
    </template>
    <span v-if="files.length || busy" class="attachment-status">{{ busy ? '正在读取…' : '仅本次' }}</span>
  </div>
</template>
<style scoped>
.drop-hint {
  position: absolute;
  inset: 2px;
  z-index: 3;
  pointer-events: none;
  display: grid;
  place-items: center;
  border: 1px dashed var(--blue);
  border-radius: 12px;
  color: var(--blue);
  background: color-mix(in srgb, var(--paper) 94%, transparent);
}
.attachment-note {
  font-size: 13px;
  line-height: 1.7;
  overflow-wrap: anywhere;
}
.chat-attachments {
  display: flex;
  align-items: center;
  flex: none;
  flex-wrap: wrap;
  gap: 6px;
  max-height: 96px;
}
.chat-attachments:empty {
  display: none;
}
.attachment-status {
  color: var(--muted);
  font-size: 12px;
}
</style>
