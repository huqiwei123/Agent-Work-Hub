<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ChatAttachment, Source } from '../../packages/shared/agent'
import I from '../../packages/ui/Icon.vue'
import { call } from './store'
import ChatImagePreview from './ChatImagePreview.vue'

const props = defineProps<{ file: ChatAttachment | Source; disabled?: boolean; files?: ChatAttachment[] }>()
const viewing = ref(false)
const pictures = computed(() => props.files?.filter(f => f.image) ?? [])
defineEmits<{ remove: [] }>()
const name = computed(() => 'name' in props.file ? props.file.name : props.file.path)
const tag = ref<HTMLElement>()
const preview = ref<HTMLElement>()
const src = ref('')
const failed = ref(false)

function hide() {
  preview.value?.hidePopover()
  src.value = ''
}
watch(() => props.file, hide)

async function show() {
  const panel = preview.value
  const anchor = tag.value
  if (!anchor || !panel || panel.matches(':popover-open')) return
  // Keep the preview outside the scrolling attachment strip and inside the host sidebar.
  const box = anchor.getBoundingClientRect()
  const side = anchor.closest('#right-sidebar')?.getBoundingClientRect()
  const left = (side?.left ?? 0) + 10
  const right = (side?.right ?? innerWidth) - 10
  const width = Math.min(320, right - left)
  const above = box.top >= innerHeight - box.bottom
  panel.style.maxWidth = width + 'px'
  panel.style.left = Math.max(left, Math.min(box.left, right - width)) + 'px'
  panel.style.top = above ? 'auto' : box.bottom + 8 + 'px'
  panel.style.bottom = above ? innerHeight - box.top + 8 + 'px' : 'auto'
  failed.value = false
  panel.showPopover()
  const file = props.file
  if ('name' in file) {
    src.value = file.image
    return
  }
  try {
    const data = file.id && await call('previewFile', file.id)
    if (props.file !== file || !panel.matches(':popover-open')) return
    if (data && data.version === file.version && data.image) src.value = data.image
    else failed.value = true
  } catch {
    if (props.file === file) failed.value = true
  }
}
</script>

<template>
  <span ref="tag" class="chat-reference image-tag" @mouseenter="show" @mouseleave="hide"
    @focusin="show" @focusout="hide" @keydown.esc.stop="hide">
    <slot><button type="button" title="预览图片" @click="hide(); viewing = true">图片</button></slot>
    <ChatImagePreview v-if="viewing" :attachments="pictures" :selected="pictures.findIndex(f => f === file)"
      @close="viewing = false" />
    <button type="button" class="remove" :disabled="disabled"
      :aria-label="('name' in file ? '移除附件 ' : '移除引用 ') + name" @click="$emit('remove')">
      <I name="close" :size="14" />
    </button>
    <span ref="preview" popover="manual" class="image-peek" role="tooltip">
      <span v-if="failed">图片不可用</span>
      <img v-else-if="src" :src :alt="name" draggable="false" @error="failed = true" />
      <span v-else>正在加载图片…</span>
    </span>
  </span>
</template>

<style scoped>
.image-tag { cursor: zoom-in; }
.image-peek {
  position: fixed;
  inset: auto;
  margin: 0;
  padding: 5px;
  box-sizing: border-box;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--paper);
  color: var(--ink);
  box-shadow: 0 6px 24px #0003;
  pointer-events: none;
}
.image-peek img {
  display: block;
  max-width: 100%;
  max-height: min(260px, 38vh);
  object-fit: contain;
  border-radius: 7px;
}
</style>
