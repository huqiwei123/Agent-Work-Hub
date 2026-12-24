<script setup lang="ts">
import { ref } from 'vue'
import { Download } from 'lucide-vue-next'
import { exportAs, fail } from '../sdk/desk'
import { canvasBlob, inlineImage, pictureFile } from '../sdk/images'
import DeskDialog from './DeskDialog.vue'
import ZoomControls from './ZoomControls.vue'

const { src, name } = defineProps<{ src: string; name: string }>()
defineEmits<{ close: [] }>()
const photo = ref<HTMLImageElement>()
// Save only the rendered pixels of a remote SVG, never the original document.
async function svgAsPng(image: HTMLImageElement) {
  await image.decode()
  const canvas = document.createElement('canvas')
  const scale = Math.min(2560, Math.max(image.width, image.height, image.naturalWidth, image.naturalHeight)) /
    Math.max(image.naturalWidth, image.naturalHeight)
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvasBlob(canvas)
}
async function download() {
  try {
    const file = src.startsWith('data:image/svg+xml;') ? await svgAsPng(photo.value!)
      : pictureFile(src.startsWith('data:') ? src : await inlineImage(src))
    await exportAs((name || '图片').slice(0, 60) + '.' + file.type.split('/')[1], new Uint8Array(await file.arrayBuffer()))
  } catch (e) { fail(e) }
}
</script>

<template>
  <DeskDialog :title="name || '图片'" :width="1180" preview @close="$emit('close')">
    <template #head>
      <ZoomControls :photo />
      <button type="button" class="icon-btn" title="保存图片" @click="download"><Download /></button>
    </template>
    <div class="viewport">
      <img ref="photo" draggable="false" :src="src" :alt="name" />
    </div>
  </DeskDialog>
</template>

<style scoped>
.viewport { height: calc(100vh - 130px); display: grid; place-items: center; border-radius: 12px; background: #0f152418 }
img { max-width: 100%; max-height: calc(100vh - 130px); min-width: 0; user-select: none }
img[src^="data:image/svg+xml;"] { min-width: min(240px, 100%); object-fit: contain; background: white }
</style>
