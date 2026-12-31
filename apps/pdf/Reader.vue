<script setup lang="ts">
import { useAssistantPage } from '../../packages/sdk/assistantPage'
import { computed, nextTick, onMounted, onUnmounted, ref, shallowReactive, shallowRef, watch } from 'vue'
import {
  ArrowLeft, Bookmark, ChevronLeft, ChevronRight, Download, FolderOpen, Highlighter, Maximize,
  Minus, PanelLeft, Plus, Printer, RotateCw, Scan, Search, Sparkles, Trash2, X,
} from 'lucide-vue-next'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { fail, notify, uid } from '../../packages/sdk/desk'
import { annotated, fromPdf, fullText, pageText, type Progress } from './document'
import type { Excerpt } from './selection'
import { arrange, at, type Frame, type Size } from './layout'
import Page from './Page.vue'
import Thumbnail from './Thumbnail.vue'

const props = defineProps<{
  doc: { pdf: PDFDocumentProxy; bytes: Uint8Array; key: string; name: string }
  record: Progress
}>()
defineEmits<{ home: []; open: [] }>()
const { pdf, bytes, key, name } = props.doc
const record = props.record
const total = pdf.numPages
const text = pageText(pdf)
const page = computed(() => record.page)
const rotation = ref([90, 180, 270].includes(record.rotation ?? 0) ? record.rotation! : 0)
const zoom = ref<number | 'width'>(record.zoom === 'width' ||
  (typeof record.zoom === 'number' && record.zoom >= .25 && record.zoom <= 6) ? record.zoom : 1)
const panel = ref(record.panel ?? innerWidth > 850)
watch(zoom, value => { record.zoom = value })
watch(rotation, value => { record.rotation = value })
watch(panel, value => { record.panel = value })
const tab = ref('页面')
const rail = ref<HTMLElement>()
const scroller = ref<HTMLElement>()
const continuous = computed({
  get: () => record.continuous !== false,
  set: value => { record.continuous = value },
})
useAssistantPage(() => ({ view: '第 ' + page.value + ' / ' + total + ' 页', title: name, selection: selection.value?.text.slice(0, 300) }))
const rendered = ref<InstanceType<typeof Page>[]>([])
const space = ref({ width: 1, height: 1 })
const sizes = shallowReactive(new Map<number, Size>())
const scans = shallowReactive(new Map<number, boolean>())
const scan = computed(() => scans.get(page.value))
const top = ref(0)
const resize = new ResizeObserver(([entry]) => {
  const { width, height } = entry.contentRect
  if (width > 0 && height > 0) space.value = { width: Math.floor(width), height: Math.floor(height) }
})
const layout = computed(() => arrange(total, sizes, space.value, rotation.value, zoom.value))
const current = computed(() => layout.value.frames[page.value - 1])
const visible = computed(() => {
  if (space.value.width <= 1) return []
  if (!continuous.value) return [current.value]
  const { frames } = layout.value
  const start = at(frames, top.value)
  const end = at(frames, top.value + space.value.height)
  return frames.slice(Math.max(0, start - 1), end + 2)
})
const stack = computed(() => {
  const size = continuous.value ? layout.value : current.value
  return { width: size.width + 'px', height: size.height + 'px' }
})

function measure(n: number, size: Size) {
  const old = sizes.get(n)
  if (!old || old.width !== size.width || old.height !== size.height) sizes.set(n, size)
}
function position(y: number) {
  const el = scroller.value!
  el.scrollTop = y
  top.value = el.scrollTop
}
function scroll() {
  const el = scroller.value!
  top.value = el.scrollTop
  if (!continuous.value) return
  const index = at(layout.value.frames, top.value + space.value.height / 2)
  record.page = el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1 ? total : index + 1
}
// Narrow split panes can show several pages at once. Align short pages with the
// same viewport centre that scroll() uses to decide which page is current.
function pageStart(frame: Frame, height: number) {
  return frame.top + Math.min(0, frame.inset + (frame.height - height) / 2)
}
function savePosition() {
  const el = scroller.value
  if (!el || space.value.width <= 1) return
  const frame = current.value
  record.position = {
    page: page.value, offset: (el.scrollTop - (continuous.value ? pageStart(frame, space.value.height) : 0)) / frame.height,
    left: el.scrollLeft / el.scrollWidth,
  }
}
// Preserve the location within the page as dimensions arrive or the reader resizes.
watch([layout, continuous, space], ([next, multi], [prior, wasMulti, previousSpace]) => {
  if (space.value.width <= 1) return
  const prev = prior.frames[page.value - 1]
  const saved = record.position
  const initial = previousSpace.width <= 1
  const restoring = initial && saved && saved.page === page.value
  const offset = initial ? (restoring && Number.isFinite(saved.offset) ? saved.offset : 0)
    : (top.value - (wasMulti ? pageStart(prev, previousSpace.height) : 0)) / prev.height
  const frame = next.frames[page.value - 1]
  position((multi ? pageStart(frame, space.value.height) : 0) + (multi === wasMulti ? offset * frame.height : 0))
  if (restoring && Number.isFinite(saved.left)) scroller.value!.scrollLeft = saved.left * next.width
}, { flush: 'post' })
watch(page, () => {
  rail.value?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' })
}, { flush: 'post' })
const marked = computed(() => record.bookmarks.includes(page.value))
const query = ref('')
const searching = ref(false)
const result = ref<{ page: number; snippet: string }[]>([])
const searchField = ref<HTMLInputElement>()
const region = ref(false)
const only = ref(false)
const excerpts = shallowRef<Excerpt[]>([])
const selection = computed(() => {
  if (!excerpts.value.length) return
  const image = excerpts.value[0].image
  const text = excerpts.value.map(s => '第 ' + s.page + ' 页' + (s.image ? ' · 框选区域' : '') + '\n' + s.text).join('\n')
  return { image, text }
})
const version = ref(uid())
let closed = false

function context() {
  version.value = uid()
  const selected = selection.value
  window.awh.request('pdf-context', {
    id: key, version: version.value, title: name, pictures: selected?.image ? 1 : 0,
    selection: selected?.text ?? '',
    selectionOnly: !!selected && only.value,
  })
}
watch([selection, only], context)
onUnmounted(window.awh.listen(async ({ type, payload }) => {
  if (type === 'pdf-clear-selection') clear()
  if (type !== 'pdf-question') return
  const { id } = payload
  const valid = () => !closed && payload.version === version.value
  try {
    if (!valid()) throw Error()
    const selected = selection.value
    const body = only.value && selected ? '' : await fullText(total, text, valid)
    if (!valid()) throw Error()
    const images = selected?.image ? [selected.image] : []
    window.awh.request('pdf-content', { id, data: { body, images } })
  } catch {
    window.awh.request('pdf-content', { id })
  }
}))

function go(n: number) {
  if (!Number.isInteger(n) || n < 1 || n > total) return
  clear()
  record.page = n
  nextTick(() => {
    if (closed) return
    position(continuous.value ? pageStart(current.value, space.value.height) : 0)
    scroller.value!.scrollLeft = 0
  })
}
function jump(event: Event) {
  const el = event.target as HTMLInputElement
  go(Number(el.value))
  el.value = String(page.value)
}
function scale(factor: number) {
  zoom.value = Math.max(.25, Math.min(6, current.value.ratio * factor))
}
function fitPage() {
  zoom.value = 1
  nextTick(() => {
    if (!closed) position(continuous.value ? current.value.top : 0)
  })
}
function ask() {
  window.awh.request('assistant')
}
function bookmark() {
  record.bookmarks = marked.value ? record.bookmarks.filter(n => n !== page.value)
    : [...record.bookmarks, page.value].sort((a, b) => a - b)
}
function clear() {
  excerpts.value = []
  only.value = region.value = false
  window.getSelection()?.removeAllRanges()
}
function selectRegion(excerpt: Excerpt) {
  window.getSelection()?.removeAllRanges()
  excerpts.value = [excerpt]
  region.value = false
}
function selectedText() {
  if (region.value) return
  const sel = window.getSelection()
  if (!sel?.rangeCount || sel.isCollapsed) return
  const range = sel.getRangeAt(0)
  const parts = rendered.value.map(item => item.extract(range)).filter((s): s is Excerpt => !!s)
  if (parts.length) excerpts.value = parts.sort((a, b) => a.page - b.page)
}
function highlight() {
  if (!selection.value) return
  record.marks.unshift(...excerpts.value.map(s => ({
    page: s.page, boxes: s.boxes, quote: s.text.slice(0, 300), note: '',
  })))
  clear()
  tab.value = '批注'
  panel.value = true
}
let searchId = 0
watch(query, (value, _, cleanup) => {
  const run = ++searchId
  const term = value.trim().toLowerCase()
  result.value = []
  searching.value = !!term
  if (!term) return
  const timer = setTimeout(async () => {
    try {
      for (let i = 1; i <= total; i++) {
        const content = await text(i)
        if (closed || searchId !== run) return
        const pos = content.toLowerCase().indexOf(term)
        if (pos >= 0) result.value.push({ page: i, snippet: content.slice(Math.max(0, pos - 18), pos + term.length + 42) })
      }
    } catch (e) { if (!closed && searchId === run) fail(e) }
    finally { if (searchId === run) searching.value = false }
  }, 220)
  cleanup(() => clearTimeout(timer))
})
function find() {
  panel.value = true
  nextTick(() => searchField.value?.select())
}
function keydown(e: KeyboardEvent) {
  if (e.ctrlKey || e.metaKey) {
    if (e.key === 'f') { e.preventDefault(); find() }
    if (e.key === 's') { e.preventDefault(); void save() }
    if (e.key === 'p') { e.preventDefault(); void printAll() }
    return
  }
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
  if (e.key === 'Escape') clear()
  if (['ArrowLeft', 'PageUp', 'ArrowRight', 'PageDown'].includes(e.key)) {
    e.preventDefault()
    go(page.value + (['ArrowLeft', 'PageUp'].includes(e.key) ? -1 : 1))
  }
}
let lastTurn = 0
function wheel(e: WheelEvent) {
  const el = scroller.value!
  if (e.ctrlKey || e.metaKey) {
    e.preventDefault()
    scale(e.deltaY > 0 ? 1 / 1.1 : 1.1)
  } else if (!continuous.value && Math.abs(e.deltaY) > 8 && e.timeStamp - lastTurn > 360 &&
      (e.deltaY > 0 ? el.scrollTop + el.clientHeight >= el.scrollHeight - 1 : el.scrollTop === 0)) {
    lastTurn = e.timeStamp
    go(page.value + Math.sign(e.deltaY))
  }
}
const busy = ref(false)
async function save() {
  if (busy.value) return
  busy.value = true
  try {
    const title = name.replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '').slice(0, 95)
    const content = await annotated(bytes, record.marks).catch(e => {
      if (String(e).includes('encrypted')) throw Error('加密 PDF 不支持导出新增批注，批注已保留在工作空间。')
      throw e
    })
    if (!closed && await window.awh.exportFile((title || '文档') + (record.marks.length ? '-批注' : '-副本') + '.pdf', content))
      notify('已另存 PDF')
  } catch (e) { fail(e) }
  finally { busy.value = false }
}
const sheets = ref<HTMLElement>()
async function printAll() {
  if (busy.value) return
  busy.value = true
  const output = sheets.value!
  try {
    for (let i = 1; i <= total; i++) {
      const sheet = await pdf.getPage(i)
      if (closed) return
      const base = sheet.getViewport({ scale: 1 })
      const edge = Math.min(1900, Math.sqrt(180e6 / total))
      const v = sheet.getViewport({ scale: Math.min(2, edge / Math.max(base.width, base.height)) })
      const el = document.createElement('canvas')
      el.width = v.width
      el.height = v.height
      await sheet.render({ canvas: el, viewport: v }).promise
      const ctx = el.getContext('2d')!
      ctx.fillStyle = '#ffda2466'
      for (const mark of record.marks.filter(m => m.page === i)) for (const rect of mark.boxes) {
        const r = fromPdf(v, rect)
        ctx.fillRect(r.x, r.y, r.width, r.height)
      }
      const image = new Image()
      image.src = el.toDataURL('image/jpeg', .93)
      el.width = 0
      output.append(image)
    }
    await Promise.all(Array.from(output.querySelectorAll('img'), img => img.decode()))
    if (!closed) await window.awh.builtin('pdfPrint', null)
  } catch (e) { fail(e) }
  finally {
    output.replaceChildren()
    busy.value = false
  }
}
onMounted(() => {
  resize.observe(scroller.value!)
  window.addEventListener('keydown', keydown)
  context()
  rail.value?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' })
})
onUnmounted(() => {
  closed = true
  resize.disconnect()
  CSS.highlights.delete('found')
  window.removeEventListener('keydown', keydown)
})
</script>

<template>
  <header class="bar">
    <button title="返回 PDF 首页" class="tool" @click="$emit('home')"><ArrowLeft /></button>
    <button title="打开文件" class="tool" @click="$emit('open')"><FolderOpen /></button>
    <b class="doc-title" :title="name">{{ name }}</b>
    <button title="查找文字 (Ctrl+F)" class="tool" @click="find"><Search /></button>
    <button title="打印 (Ctrl+P)" class="tool" :disabled="busy" @click="printAll"><Printer /></button>
    <button title="另存为 (Ctrl+S)" class="tool" :disabled="busy" @click="save"><Download /></button>
    <button class="solid" data-assistant-entry title="PDF 阅读助手" @click="ask"><Sparkles />阅读助手</button>
  </header>
  <div class="bar tools">
    <button title="切换侧栏" class="tool" :aria-pressed="panel" @click="panel = !panel"><PanelLeft /></button>
    <GlassTrack aria-label="阅读模式" class="modes">
      <button :aria-pressed="continuous" @click="continuous = true">连续</button>
      <button :aria-pressed="!continuous" @click="continuous = false">单页</button>
    </GlassTrack>
    <GlassTrack actions class="turn" aria-label="翻页">
      <button title="上一页" :disabled="page === 1" @click="go(page - 1)"><ChevronLeft /></button>
      <button title="下一页" :disabled="page === total" @click="go(page + 1)"><ChevronRight /></button>
    </GlassTrack>
    <input aria-label="页码" :value="page" inputmode="numeric" @change="jump" @keydown.enter="($event.target as HTMLInputElement).blur()" />
    <span>/ {{ total }}</span>
    <i></i>
    <button title="缩小" class="tool" @click="scale(1/1.2)"><Minus /></button>
    <button title="适合整页 (100%)" class="percent" @click="fitPage">{{ Math.round(current.ratio * 100) }}%</button>
    <button title="放大" class="tool" @click="scale(1.2)"><Plus /></button>
    <button :title="zoom === 'width' ? '适合整页' : '适合宽度'" class="tool" @click="zoom === 'width' ? fitPage() : zoom = 'width'"><Maximize /></button>
    <button title="顺时针旋转" class="tool" @click="rotation = (rotation + 90) % 360"><RotateCw /></button>
    <i></i>
    <button :title="marked ? '移除书签' : '添加书签'" class="tool" :aria-pressed="marked" @click="bookmark"><Bookmark :fill="marked ? 'currentColor' : 'none'" /></button>
    <button title="框选区域" class="tool" :aria-pressed="region" @click="region = !region"><Scan />框选</button>
    <button title="高亮并批注" class="tool" :disabled="!selection" @click="highlight"><Highlighter />高亮</button>
  </div>
  <div class="workspace">
    <aside v-if="panel">
      <label class="search"><Search /><input ref="searchField" v-model="query" placeholder="搜索全文" maxlength="200"
        @keydown.esc="query = ''" @keydown.enter="result.length && go(result[0].page)" />
        <button v-if="query" title="清空搜索" @click="query = ''"><X /></button>
      </label>
      <GlassTrack v-if="!query" aria-label="文档导航">
        <button v-for="t in ['页面','书签','批注']" :key="t" :aria-pressed="tab === t" @click="tab = t">{{ t }}</button>
      </GlassTrack>
      <small v-else>{{ searching ? '搜索中…' : result.length + ' 页匹配' }}</small>
      <div ref="rail" class="rail">
        <template v-if="query">
          <button v-for="hit in result" :key="hit.page" class="hit" :aria-current="page === hit.page ? 'page' : undefined" @click="go(hit.page)">
            <b>第 {{ hit.page }} 页</b>{{ hit.snippet }}
          </button>
        </template>
        <template v-else-if="tab === '批注'">
          <p v-if="!record.marks.length" class="blank">选取内容后点击高亮</p>
          <article v-for="(mark, i) in record.marks" :key="i">
            <button title="移除高亮和批注" class="tool" @click="record.marks.splice(i, 1)"><Trash2 /></button>
            <button class="hit" @click="go(mark.page)"><b>第 {{ mark.page }} 页</b>{{ mark.quote || '框选区域' }}</button>
            <textarea v-model="mark.note" placeholder="添加批注" maxlength="2000" />
          </article>
        </template>
        <template v-else>
          <p v-if="tab === '书签' && !record.bookmarks.length" class="blank">暂无书签</p>
          <button v-for="n in tab === '书签' ? record.bookmarks : total" :key="n" class="thumbnail"
            :aria-current="page === n ? 'page' : undefined" @click="go(n)">
            <Thumbnail :pdf="pdf" :number="n" />
            <span><Bookmark v-if="record.bookmarks.includes(n)" />{{ n }}</span>
          </button>
        </template>
      </div>
    </aside>
    <div class="stage">
      <div ref="scroller" class="scroller" @wheel="wheel" @scroll="scroll" @scrollend="savePosition" @mouseup="selectedText" @keyup="selectedText">
        <div class="stack" :style="stack">
          <Page v-for="frame in visible" :key="frame.page" ref="rendered" :frame="frame" :pdf="pdf"
            :style="{top: (continuous ? frame.top : 0) + frame.inset + 'px'}"
            :rotation="rotation" :region="region" :query="query" :marks="record.marks"
            :selection="excerpts.find(s => s.page === frame.page)"
            @measure="measure" @select="selectRegion" @clear="clear" @scan="(n, empty) => scans.set(n, empty)" />
        </div>
      </div>
      <p v-if="busy" class="float">正在准备文档…</p>
      <div v-else-if="selection" class="float">
        <img v-if="selection.image" :src="selection.image" alt="选区" />
        <span v-else>已选 {{ excerpts.reduce((n, s) => n + s.text.length, 0) }} 字</span>
        <label><input type="checkbox" v-model="only" /> 仅选区</label>
        <button class="tool" @click="ask"><Sparkles />问助手</button>
        <button class="tool" title="清除选区" @click="clear"><X /></button>
      </div>
      <p v-else-if="region || scan" class="float">{{ region ? '拖动框选文字或图表' : '此页没有文字层，可框选后提问' }}</p>
    </div>
  </div>
  <div ref="sheets" class="print-pages"></div>
</template>
