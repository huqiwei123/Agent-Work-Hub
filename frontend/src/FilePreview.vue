<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref } from 'vue'
import { ChevronLeft, ChevronRight, Maximize, Minus, Plus, RotateCw } from 'lucide-vue-next'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import type { FileLayout } from '../../packages/shared/agent'

const WorkbookPreview = defineAsyncComponent(() => import('./WorkbookPreview.vue'))
const props = defineProps<{ layout: FileLayout; name: string }>()
const { layout } = props
const viewport = ref<HTMLElement>()
const canvas = ref<HTMLCanvasElement>()
const page = ref(1)
const pages = ref(0)
const loading = ref(true)
const failed = ref(false)
const width = ref(0)
const height = ref(0)
const available = ref({ width: 0, height: 0 })
const rotation = ref(0)
const zoom = ref<number>()
const sideways = computed(() => rotation.value % 180 !== 0)
const w = computed(() => sideways.value ? height.value : width.value)
const h = computed(() => sideways.value ? width.value : height.value)
const fitPage = layout.format === 'image' || layout.format === 'pptx'
const scale = computed(() => {
  if (zoom.value) return zoom.value
  if (!w.value || layout.format === 'xlsx') return 1
  const fit = Math.max(1, available.value.width - 32) / w.value
  return fitPage ? Math.min(fit, Math.max(1, available.value.height - 32) / h.value, 4) : Math.min(fit, 1.5)
})
const resize = new ResizeObserver(([entry]) => { available.value = entry.contentRect })
let draw: (index: number) => void | Promise<void>
let dispose: (() => void) | undefined
let closed = false

function dimensions(x: number, y: number) {
  width.value = Math.ceil(x)
  height.value = Math.ceil(y)
  loading.value = false
}

async function display(number: number) {
  loading.value = true
  page.value = number
  viewport.value?.scrollTo(0, 0)
  try {
    await draw(number - 1)
  } catch {
    failed.value = true
  }
}

onMounted(async () => {
  resize.observe(viewport.value!)
  if (layout.format !== 'pdf') return
  try {
    const { getDocument } = await import('unpdf/pdfjs')
    if (closed) return
    const task = getDocument({ data: layout.bytes.slice(), useSystemFonts: true, useWasm: false })
    dispose = () => task.destroy()
    const pdf = await task.promise
    pages.value = pdf.numPages
    draw = async index => {
      const sheet = await pdf.getPage(index + 1)
      if (closed) return
      const size = sheet.getViewport({ scale: 96 / 72 })
      // Bound the backing canvas independently of the user's zoom.
      const density = Math.min(3, Math.sqrt(12_000_000 / (size.width * size.height)))
      const view = sheet.getViewport({ scale: 96 / 72 * density })
      const target = canvas.value!
      target.width = Math.ceil(view.width)
      target.height = Math.ceil(view.height)
      await sheet.render({ canvas: target, viewport: view }).promise
      sheet.cleanup()
      dimensions(size.width, size.height)
    }
    await display(1)
  } catch {
    failed.value = true
  }
})

// Keep document styles in a scriptless frame. Only embedded media may load.
const frameHTML = `<!doctype html><meta http-equiv="Content-Security-Policy"
  content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <style>body { margin: 0; overflow: hidden } section.docx { width: 794px; min-height: 1123px; padding: 72px }</style><body>`

async function office(event: Event) {
  const doc = (event.target as HTMLIFrameElement).contentDocument!
  doc.addEventListener('click', e => e.preventDefault())
  doc.addEventListener('auxclick', e => e.preventDefault())
  try {
    if (layout.format === 'docx') {
      const { renderAsync } = await import('docx-preview')
      if (closed) return
      await renderAsync(layout.bytes, doc.body, undefined, {
        inWrapper: false, renderAltChunks: false, useBase64URL: true, ignoreFonts: true, ignoreLastRenderedPageBreak: false,
      })
      const sections = [...doc.querySelectorAll<HTMLElement>('section.docx')]
      pages.value = sections.length
      draw = index => {
        sections.forEach((section, i) => { section.style.display = index === i ? 'flex' : 'none' })
        const section = sections[index]
        dimensions(section.offsetWidth, section.offsetHeight)
      }
    } else if (layout.format === 'pptx') {
      const { extractPPTX, parsePPTX, renderSlideToElement } = await import('pptx-viewer')
      if (closed) return
      const archive = await extractPPTX(layout.bytes)
      archive.getBlobUrl = (path, mime) => {
        const bytes = archive.getBytes(path)
        if (!bytes || !mime.startsWith('image/')) return null
        return 'data:' + mime + ';base64,' + (bytes as Uint8Array & { toBase64(): string }).toBase64()
      }
      const slides = await parsePPTX(archive)
      for (const font of slides.fonts.values()) URL.revokeObjectURL(font.url)
      archive.cleanup()
      pages.value = slides.slides.length
      draw = index => {
        renderSlideToElement(slides, index, doc.body, slides.slideSize)
        dimensions(slides.slideSize.width, slides.slideSize.height)
      }
    }
    if (!closed) await display(1)
  } catch {
    failed.value = true
  }
}

onUnmounted(() => {
  closed = true
  resize.disconnect()
  dispose?.()
})
</script>

<template>
  <div class="viewer">
    <div v-if="!failed" class="r controls">
      <GlassTrack v-if="pages > 1" actions aria-label="翻页">
        <button title="上一页" :disabled="loading || page === 1" @click="display(page - 1)"><ChevronLeft :size="16" /></button>
        <span>{{ page }} / {{ pages }}</span>
        <button title="下一页" :disabled="loading || page === pages" @click="display(page + 1)"><ChevronRight :size="16" /></button>
      </GlassTrack>
      <span class="sp"></span>
      <GlassTrack actions aria-label="预览缩放">
        <button title="缩小" :disabled="scale <= 0.1" @click="zoom = Math.max(0.1, scale / 1.25)"><Minus :size="15" /></button>
        <button title="实际大小" @click="zoom = 1">{{ Math.round(scale * 100) }}%</button>
        <button title="放大" :disabled="scale >= 5" @click="zoom = Math.min(5, scale * 1.25)"><Plus :size="15" /></button>
        <button v-if="layout.format !== 'xlsx'" :title="fitPage ? '适合窗口' : '适合宽度'" @click="zoom = undefined">
          <Maximize :size="15" />
        </button>
        <button v-if="layout.format === 'image'" title="顺时针旋转" @click="rotation += 90"><RotateCw :size="15" /></button>
      </GlassTrack>
    </div>
    <div v-if="failed" class="status" role="alert">无法显示文件，请检查文件格式或加密状态。</div>
    <div v-else ref="viewport" class="viewport">
      <div v-if="loading" class="status">正在打开文件…</div>
      <WorkbookPreview v-if="layout.format === 'xlsx'" :bytes="layout.bytes" :scale="scale"
        @ready="loading = false" @error="failed = true" />
      <div v-else class="paper" :class="{ image: layout.format === 'image' }"
        :style="{ width: w * scale + 'px', height: h * scale + 'px', visibility: loading ? 'hidden' : 'visible' }">
        <img v-if="layout.format === 'image'" :alt="name" :src="layout.image"
          :style="{ width: width * scale + 'px', transform: 'translate(-50%, -50%) rotate(' + rotation + 'deg)' }"
          @load="dimensions(($event.target as HTMLImageElement).naturalWidth, ($event.target as HTMLImageElement).naturalHeight)"
          @error="failed = true" />
        <canvas v-else-if="layout.format === 'pdf'" ref="canvas" :aria-label="'PDF 第 ' + page + ' 页'"></canvas>
        <iframe v-else :title="'排版预览 · ' + name" sandbox="allow-same-origin" :srcdoc="frameHTML" @load="office"
          :style="{ width: width + 'px', height: height + 'px', transform: 'scale(' + scale + ')' }"></iframe>
      </div>
    </div>
  </div>
</template>

<style scoped>
.viewer, .viewport {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.controls {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  flex-wrap: wrap;
  margin-bottom: 8px;
}
.controls span {
  padding: 0 6px;
}
.viewport {
  position: relative;
  overflow: auto;
  background: color-mix(in srgb, var(--muted) 12%, var(--paper));
}
.status {
  margin: auto;
  color: var(--muted);
}
.viewport > .status {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
}
.paper {
  flex: none;
  position: relative;
  margin: 16px auto;
  overflow: hidden;
  background: white;
  box-shadow: 0 2px 10px #16233a22, 0 0 0 1px #16233a0d;
}
.image {
  margin: auto;
  background: transparent;
  box-shadow: none;
}
img {
  position: absolute;
  top: 50%;
  left: 50%;
  max-width: none;
}
iframe {
  border: none;
  transform-origin: top left;
}
canvas {
  width: 100%;
  height: 100%;
}
</style>
