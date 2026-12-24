<script setup lang="ts">
import { ref, watch } from 'vue'
import { Scan, ZoomIn, ZoomOut } from 'lucide-vue-next'
import { imageZoom } from './imageZoom'

const props = defineProps<{ photo?: HTMLImageElement }>()
const zoom = ref(1)
let viewer: ReturnType<typeof imageZoom> | undefined
watch(() => props.photo, (photo, _, cleanup) => {
  zoom.value = 1
  if (!photo) return
  viewer = imageZoom(photo, value => zoom.value = value)
  cleanup(viewer.dispose)
}, { immediate: true })
</script>

<template>
  <button type="button" class="icon-btn" title="缩小" :disabled="zoom <= 1" @click="viewer?.adjust(zoom / 1.4)"><ZoomOut /></button>
  <button type="button" class="icon-btn" title="适合窗口" @click="viewer?.adjust(1)"><Scan /></button>
  <button type="button" class="icon-btn" title="放大" :disabled="zoom >= 8" @click="viewer?.adjust(zoom * 1.4)"><ZoomIn /></button>
</template>
