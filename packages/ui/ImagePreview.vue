<script setup lang="ts">
import { ref } from 'vue'
import { Download, Scan, ZoomIn, ZoomOut } from 'lucide-vue-next'
import { exportAs, fail } from '../sdk/desk'
import { inlineImage, pictureFile } from '../sdk/images'
import DeskDialog from './DeskDialog.vue'

const { src, name } = defineProps<{ src: string; name: string }>()
defineEmits<{ close: [] }>()
const zoom = ref(1)
const center = ref({ x: 0, y: 0 })
const photo = ref<HTMLImageElement>()
let offset = { x: 0, y: 0 }
function adjust(value: number) {
  const next = Math.max(1, Math.min(8, value))
  center.value = { x: center.value.x * next / zoom.value, y: center.value.y * next / zoom.value }
  zoom.value = next
  constrain(center.value.x, center.value.y)
}
function constrain(x: number, y: number) {
  const bound = (n: number, size: number) => Math.sign(n) * Math.min(Math.abs(n), size * (zoom.value - 1) / 2)
  center.value = { x: bound(x, photo.value!.width), y: bound(y, photo.value!.height) }
}
function start(e: PointerEvent) {
  if (e.button !== 0) return
  offset = { x: e.clientX - center.value.x, y: e.clientY - center.value.y }
  photo.value!.setPointerCapture(e.pointerId)
}
function pan(e: PointerEvent) {
  if (photo.value!.hasPointerCapture(e.pointerId)) constrain(e.clientX - offset.x, e.clientY - offset.y)
}
async function download() {
  try {
    const file = pictureFile(src.startsWith('data:') ? src : await inlineImage(src))
    await exportAs((name || '图片').slice(0, 60) + '.' + file.type.split('/')[1], new Uint8Array(await file.arrayBuffer()))
  } catch (e) { fail(e) }
}
</script>

<template>
  <DeskDialog :title="name || '图片'" :width="1180" @close="$emit('close')">
    <template #head>
      <button type="button" class="icon-btn" title="缩小" :disabled="zoom <= 1" @click="adjust(zoom / 1.4)"><ZoomOut /></button>
      <button type="button" class="icon-btn" title="适合窗口" @click="adjust(1)"><Scan /></button>
      <button type="button" class="icon-btn" title="放大" :disabled="zoom >= 8" @click="adjust(zoom * 1.4)"><ZoomIn /></button>
      <button type="button" class="icon-btn" title="保存图片" @click="download"><Download /></button>
    </template>
    <div class="viewport" @wheel.prevent="adjust(zoom * Math.exp(-$event.deltaY * .003))">
      <img ref="photo" draggable="false" :src="src" :alt="name" @dblclick="adjust(zoom > 1 ? 1 : 2)"
        @pointerdown="start" @pointermove="pan"
        :style="{ transform: 'translate(' + center.x + 'px,' + center.y + 'px) scale(' + zoom + ')', cursor: zoom > 1 ? 'grab' : 'zoom-in' }" />
    </div>
  </DeskDialog>
</template>

<style scoped>
.viewport { height: calc(100vh - 130px); display: grid; place-items: center; overflow: hidden; border-radius: 12px; background: #0f152418 }
img { max-width: 100%; max-height: calc(100vh - 130px); min-width: 0; touch-action: none; user-select: none }
</style>
