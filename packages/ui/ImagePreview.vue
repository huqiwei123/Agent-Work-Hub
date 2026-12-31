<script setup lang="ts">
import { Download } from 'lucide-vue-next'
import { exportAs, fail } from '../sdk/desk'
import { canvasBlob, inlineImage, pictureFile } from '../sdk/images'
import PhotoViewer, { type PreviewImage } from './PhotoViewer.vue'

const { items, start } = defineProps<{ items: PreviewImage[]; start: number }>()
defineEmits<{ close: [] }>()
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
async function download(photo: HTMLImageElement, { src, name }: PreviewImage) {
  try {
    const file = src.startsWith('data:image/svg+xml;') ? await svgAsPng(photo)
      : pictureFile(src.startsWith('data:') ? src : await inlineImage(src))
    await exportAs((name || '图片').slice(0, 60) + '.' + file.type.split('/')[1], new Uint8Array(await file.arrayBuffer()))
  } catch (e) { fail(e) }
}
</script>

<template>
  <PhotoViewer :items :start @close="$emit('close')">
    <template #extra="{ image, item }">
      <button type="button" title="保存图片" @click="download(image, item)"><Download /></button>
    </template>
  </PhotoViewer>
</template>
