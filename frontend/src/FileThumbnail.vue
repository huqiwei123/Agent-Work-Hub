<script lang="ts">
// Keep full-size images and PDF pages out of memory once their thumbnails are drawn.
let pending = Promise.resolve()
</script>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import type { LibraryFile } from '../../packages/shared/agent'
import { sensitiveFile } from './agent'
import { call } from './store'

const props = defineProps<{ file: LibraryFile; type: string }>()
const canvas = ref<HTMLCanvasElement>()
const lines = ref<string[]>([])
const drawn = ref(false)
const ext = props.file.name.split('.').pop()!.toUpperCase()
const cells = ref<string[][]>([])
const observer = new IntersectionObserver(([entry]) => {
  if (!entry.isIntersecting) return
  observer.disconnect()
  pending = pending.then(draw).catch(() => {
    // A file without a readable preview keeps its format icon.
  })
}, { rootMargin: '120px' })

onMounted(() => {
  if (!props.file.folder && !sensitiveFile.test(props.file.name)) observer.observe(canvas.value!.parentElement!)
})
onUnmounted(() => observer.disconnect())

async function draw() {
  const target = canvas.value
  const { file, type } = props
  if (!target || file.size > 8 * 1024 ** 2) return
  if (type !== '图片' && type !== 'PDF') {
    if (file.size > 2 * 1024 ** 2 || !/^(TXT|MD|MARKDOWN|CSV|TSV|DOCX|XLSX|PPTX)$/.test(ext)) return
    const data = await call('previewFile', file.id)
    const text: string = data.text.trim().slice(0, 350)
    if (!text) return
    if (ext === 'CSV') {
      const { default: csv } = await import('papaparse')
      cells.value = csv.parse<string[]>(text, { preview: 6 }).data
    } else if (type === '表格') {
      const rows = ext === 'XLSX' ? text.split('\n\n')[0].split('\n').slice(1) : text.split('\n')
      cells.value = rows.slice(0, 6).map(row => row.split('\t'))
    } else lines.value = text.replace(/^#+\s*/, '').split(/\n+/).slice(0, 8)
    return
  }
  const data = await call('viewFile', file.id)
  if (data.format === 'image') {
    const img = new Image()
    img.src = data.image
    await img.decode()
    const scale = Math.min(1, 640 / Math.max(img.width, img.height))
    target.width = Math.max(1, img.width * scale)
    target.height = Math.max(1, img.height * scale)
    target.getContext('2d')!.drawImage(img, 0, 0, target.width, target.height)
  } else if (data.format === 'pdf') {
    const { getDocument } = await import('unpdf/pdfjs')
    const task = getDocument({ data: data.bytes, useSystemFonts: true, useWasm: false })
    try {
      const page = await (await task.promise).getPage(1)
      const { width, height } = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: 640 / Math.max(width, height) })
      target.width = viewport.width
      target.height = viewport.height
      await page.render({ canvas: target, viewport }).promise
    } finally {
      await task.destroy()
    }
  } else return
  drawn.value = true
}
</script>

<template>
  <span class="thumbnail" aria-hidden="true">
    <canvas v-show="drawn" ref="canvas" :class="{ pdf: type === 'PDF' }"></canvas>
    <span v-if="cells.length" class="paper sheet">
      <span v-for="(row, i) in cells" :key="i" class="r">
        <span v-for="(cell, j) in row.slice(0, 4)" :key="j" class="cut sp">{{ cell }}</span>
      </span>
    </span>
    <span v-else-if="lines.length" class="paper">
      <b>{{ lines[0] }}</b>{{ lines.slice(1).join('\n') }}
    </span>
    <span v-else-if="!drawn" class="format">
      <slot /><b>{{ file.name.includes('.') && ext.length <= 8 ? ext : type }}</b>
    </span>
  </span>
</template>

<style scoped>
.thumbnail {
  display: grid;
  place-items: center;
  height: var(--thumbnail-height, 146px);
  overflow: hidden;
  border-radius: 9px;
  background: color-mix(in srgb, var(--file-color) 9%, var(--bar));
}
.format { display: grid; justify-items: center; gap: 6px; color: var(--file-color); font-size: 12px }
canvas { display: block; width: 100%; height: var(--thumbnail-height, 146px); object-fit: cover }
.paper, .pdf {
  width: 74%;
  height: 166px;
  margin-top: 18px;
  border-radius: 4px;
  box-shadow: 0 3px 14px #253b5e1a;
  background: white;
  color: #4e5b70;
  object-position: top;
}
.paper {
  min-width: 0;
  padding: 16px;
  font-size: 10px;
  white-space: pre-line;
  line-height: 1.7;
  overflow-wrap: anywhere;
}
.paper b { display: block; margin-bottom: 7px; font-size: 12px; color: #23314a }
.sheet { padding: 0; width: 80%; margin-top: 24px }
.sheet .r:first-child { background: var(--file-color); color: white; font-weight: 600 }
.sheet .cut { padding: 3px 5px; border: 1px solid #74899a22; height: 22px }
</style>
