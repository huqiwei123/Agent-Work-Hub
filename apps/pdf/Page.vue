<script setup lang="ts">
import { onUnmounted, ref, shallowRef, watch } from 'vue'
import { TextLayer, type PDFDocumentProxy, type PageViewport, type RenderTask } from 'pdfjs-dist'
import { box, fromPdf, toPdf, type Box, type Mark } from './document'
import { crop, localBox, matches, regionText, type Excerpt } from './selection'
import type { Frame, Size } from './layout'

const props = defineProps<{
  pdf: PDFDocumentProxy; frame: Frame; rotation: number; region: boolean; query: string
  selection?: Excerpt; marks: Mark[]
}>()
const emit = defineEmits<{
  measure: [page: number, size: Size]; select: [excerpt: Excerpt]; clear: []
  scan: [page: number, empty: boolean]
}>()
const page = props.frame.page
const paper = ref<HTMLElement>()
const canvas = ref<HTMLCanvasElement>()
const layer = ref<HTMLElement>()
const viewport = shallowRef<PageViewport>()
const ready = ref(false)
const error = ref('')
const draft = ref<Box>()
let start: { x: number; y: number } | undefined
let drawId = 0
let render: RenderTask | undefined
let textLayer: TextLayer | undefined

async function draw() {
  if (!canvas.value) return
  const run = ++drawId
  render?.cancel()
  textLayer?.cancel()
  ready.value = false
  error.value = ''
  try {
    const sheet = await props.pdf.getPage(page)
    if (run !== drawId) return
    const { width, height } = sheet.getViewport({ scale: 1 })
    emit('measure', page, { width, height })
    const angle = (sheet.rotate + props.rotation) % 360
    const base = sheet.getViewport({ scale: 1, rotation: angle })
    const v = sheet.getViewport({ scale: props.frame.width / base.width, rotation: angle })
    viewport.value = v
    const density = Math.min(Math.max(1.6, devicePixelRatio), Math.sqrt(8e6 / (v.width * v.height)), 8192 / Math.max(v.width, v.height))
    const el = canvas.value
    el.width = Math.ceil(v.width * density)
    el.height = Math.ceil(v.height * density)
    const container = layer.value!
    container.replaceChildren()
    container.style.setProperty('--total-scale-factor', String(v.scale * v.userUnit))
    render = sheet.render({ canvas: el, viewport: v, transform: [density, 0, 0, density, 0, 0] })
    await render.promise
    if (run !== drawId) return
    textLayer = new TextLayer({ viewport: v, container, textContentSource: sheet.streamTextContent() })
    await textLayer.render()
    if (run !== drawId) return
    ready.value = true
    emit('scan', page, !container.textContent?.trim())
  } catch (e) {
    if (run === drawId) error.value = '此页无法显示 · ' + (e as Error).message
  }
}
watch([canvas, () => props.frame.width, () => props.frame.height, () => props.rotation], draw, { flush: 'post' })
watch([ready, () => props.query], ([active, query], _, cleanup) => {
  if (active && layer.value) cleanup(matches(layer.value, query.trim().toLowerCase()))
})
onUnmounted(() => {
  drawId++
  render?.cancel()
  textLayer?.cancel()
})

function extract(range: Range): Excerpt | undefined {
  const el = layer.value
  if (!el || !ready.value || !range.intersectsNode(el)) return
  const part = range.cloneRange()
  if (!el.contains(part.startContainer)) part.setStart(el, 0)
  if (!el.contains(part.endContainer)) part.setEnd(el, el.childNodes.length)
  const text = part.toString().trim()
  if (!text) return
  const bounds = paper.value!.getBoundingClientRect()
  const boxes = Array.from(part.getClientRects()).filter(r => r.width && r.height)
    .map(r => toPdf(viewport.value!, localBox(r, bounds)))
  if (boxes.length) return { page, text, boxes }
}
defineExpose({ extract })

function point(e: PointerEvent) {
  const r = paper.value!.getBoundingClientRect()
  return { x: Math.max(0, Math.min(r.width, e.clientX - r.x)), y: Math.max(0, Math.min(r.height, e.clientY - r.y)) }
}
function begin(e: PointerEvent) {
  if (!ready.value || e.button !== 0) return
  if (!props.region) {
    emit('clear')
    return
  }
  e.preventDefault()
  start = point(e)
  paper.value!.setPointerCapture(e.pointerId)
}
function move(e: PointerEvent) {
  if (!start) return
  const p = point(e)
  draft.value = box(start.x, start.y, p.x, p.y)
}
function end(e: PointerEvent) {
  if (!start) return
  move(e)
  const r = draft.value!
  draft.value = start = undefined
  if (r.width < 4 || r.height < 4) return
  emit('select', {
    page, boxes: [toPdf(viewport.value!, r)], image: crop(canvas.value!, r),
    text: regionText(layer.value!, paper.value!.getBoundingClientRect(), r),
  })
}
function style(r: Box, local = false) {
  const b = local ? r : fromPdf(viewport.value!, r)
  return { left: b.x + 'px', top: b.y + 'px', width: b.width + 'px', height: b.height + 'px' }
}
</script>
<template>
  <div ref="paper" class="paper" :class="{ region }" :data-page="page" :aria-label="'PDF 第 ' + page + ' 页'"
    :style="{ width: frame.width + 'px', height: frame.height + 'px' }"
    @pointerdown="begin" @pointermove="move" @pointerup="end" @pointercancel="start = draft = undefined">
    <canvas ref="canvas"></canvas>
    <div ref="layer" class="textLayer"></div>
    <template v-if="viewport && ready">
      <template v-for="(m, i) in marks" :key="i">
        <template v-if="m.page === page">
          <div v-for="(b,k) in m.boxes" :key="k" class="mark" :style="style(b)"></div>
        </template>
      </template>
      <div v-for="(b,i) in selection?.boxes" :key="i" class="selected" :class="{ area: selection?.image }" :style="style(b)"></div>
      <div v-if="draft" class="selected area" :style="style(draft, true)"></div>
    </template>
    <p v-else class="page-loading">{{ error || '正在渲染…' }}</p>
  </div>
</template>
