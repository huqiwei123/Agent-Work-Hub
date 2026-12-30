<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'

const props = defineProps<{ pdf: PDFDocumentProxy; number: number }>()
const canvas = ref<HTMLCanvasElement>()
let task: RenderTask | undefined
let visible = false
const observer = new IntersectionObserver(async ([entry]) => {
  visible = entry.isIntersecting
  const el = canvas.value
  if (!el) return
  if (!visible) {
    task?.cancel()
    el.width = 0
    return
  }
  try {
    const page = await props.pdf.getPage(props.number)
    if (!visible || !canvas.value) return
    const size = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: Math.min(220 / size.width, 278 / size.height) })
    el.width = viewport.width
    el.height = viewport.height
    task = page.render({ canvas: el, viewport })
    await task.promise
  } catch {
    // The page number remains a usable navigation target if a thumbnail cannot render.
  }
})
onMounted(() => observer.observe(canvas.value!))
onUnmounted(() => {
  observer.disconnect()
  task?.cancel()
})
</script>
<template><canvas ref="canvas" class="thumb" aria-hidden="true" /></template>
