<script setup lang="ts">
import { onBeforeUnmount, useId, watch } from 'vue'
import PhotoViewer from '../../packages/ui/PhotoViewer.vue'
import { useHub } from './store'

const props = defineProps<{ photo?: HTMLImageElement; attachments?: { image: string; name: string }[]; selected?: number }>()
const emit = defineEmits<{ close: [] }>()
const hub = useHub()
const id = useId()
// Use the rendered order within this conversation. Unloaded remote links remain opt-in.
const group = props.photo?.closest('.chat, .feedchat') ?? props.photo?.closest('.chat-output, .markdown')
const photos = Array.from(group?.querySelectorAll<HTMLImageElement>('.chat-picture .thumbnail img, img.nv-photo[role=button]') ?? [])
  .filter(p => /^data:image\/(?:png|jpeg|webp);base64,/.test(p.src))
const start = props.photo ? photos.indexOf(props.photo) : props.selected ?? -1
const items = props.attachments?.map(f => ({ src: f.image, name: f.name }))
  ?? photos.map((p, i) => ({ src: p.src, name: p.alt || '图片 ' + (i + 1) }))
if (start >= 0 && !hub.modal && !hub.diagramId) hub.diagramId = id
else emit('close')
watch(() => [hub.page, hub.modal, hub.active], () => emit('close'))
onBeforeUnmount(() => {
  if (hub.diagramId === id) hub.diagramId = ''
})
</script>

<template>
  <PhotoViewer v-if="hub.diagramId === id" :items :start @close="emit('close')" />
</template>
