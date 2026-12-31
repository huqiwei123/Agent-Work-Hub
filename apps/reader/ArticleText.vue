<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { Highlighter, LoaderCircle, NotebookPen, RefreshCw, Sparkles } from 'lucide-vue-next'
import { runs, type Block, type Highlight } from '../../packages/sdk/article'
import { openLink } from '../../packages/sdk/desk'
import ImagePreview from '../../packages/ui/ImagePreview.vue'
import type { PreviewImage } from '../../packages/ui/PhotoViewer.vue'

const { blocks, highlights, article } = defineProps<{ blocks: Block[]; highlights?: Highlight[]; article: string }>()
const origin = computed(() => article?.startsWith('https://') && URL.canParse(article) ? new URL(article).origin : '')
const failedVideos = ref(new Set<string>())
const failures = ref<Record<string, string>>({})
function videoSource(url: string) {
  return 'awh://app/reader-video?' + new URLSearchParams({ url, article: origin.value })
}
function pauseVideos(except?: EventTarget | null) {
  for (const video of element.value?.querySelectorAll('video') || []) if (video !== except) video.pause()
}
onUnmounted(window.awh.listen(({ type, payload }) => {
  if (type === 'app-visibility' && !payload) pauseVideos()
}))
const emit = defineEmits<{ highlight: [items: Highlight[], write: boolean]; select: [text: string]; ask: [] }>()
const element = ref<HTMLElement>()
const selection = ref<Highlight[]>([])
const preview = ref<{ items: PreviewImage[]; start: number }>()
// A missing URL has not been requested. An existing entry is pending (undefined), failed (null) or a data URL.
const images = ref<Record<string, string | null | undefined>>({})
const loading = new Map<string, Promise<void>>()
const paragraphs = computed(() => blocks.map((b, i) => ({
  ...b, parts: runs(b, highlights?.filter(h => h.index === i) || []),
  site: b.src ? new URL(b.src).hostname : '',
})))
watch([element, () => blocks], ([el], _, cleanup) => {
  if (!el) return
  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting || !target.isConnected) continue
      observer.unobserve(target)
      const src = target.getAttribute('data-src')!
      if (!(src in images.value)) load(src)
    }
  }, { root: el.closest('.scroll'), rootMargin: '400px 0px' })
  for (const photo of el.querySelectorAll('[data-src]')) observer.observe(photo)
  cleanup(() => observer.disconnect())
}, { flush: 'post' })
const queue: (() => void)[] = []
let running = 0
async function fetchPicture(src: string) {
  if (running >= 4) await new Promise<void>(resolve => queue.push(resolve))
  running++
  try {
    if (!element.value) return
    images.value[src] = await window.awh.builtin('picture', { url: src, article: origin.value })
  } catch (error) {
    const message = String(error)
    failures.value[src] = message.match(/网站返回 \d{3}|网站响应超过 5 MB|不支持此图片类型|连接已取消或超时/)?.[0] || '图片加载失败'
    images.value[src] = null
  } finally {
    running--
    queue.shift()?.()
  }
}
function load(src: string) {
  const pending = loading.get(src)
  if (pending) return pending
  images.value[src] = undefined
  delete failures.value[src]
  const request = fetchPicture(src).finally(() => loading.delete(src))
  loading.set(src, request)
  return request
}
async function readingContent() {
  const source = blocks
  const photos = [...new Set(source.flatMap(b => b.src ? [b.src] : []))]
  const pictures: string[] = []
  let next = 0, size = 0
  async function prepare() {
    while (next < photos.length && element.value && blocks === source) {
      const i = next++, src = photos[i]
      if (!(src in images.value)) load(src)
      await loading.get(src)
      const data = images.value[src]
      if (!data) continue
      const image = new Image()
      image.src = data
      try { await image.decode() } catch { continue }
      const scale = Math.min(1, 1600 / Math.max(image.width, image.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      const url = canvas.toDataURL('image/jpeg', .88)
      if (size + url.length > 24 * 1024 ** 2) continue
      size += url.length
      pictures[i] = url
    }
  }
  await Promise.all([prepare(), prepare(), prepare()])
  const imagesInOrder: string[] = []
  const numbers = new Map<string, number>()
  pictures.forEach((data, index) => numbers.set(photos[index], imagesInOrder.push(data)))
  const body = source.map(b => {
    if (b.video) return '[视频未提供]'
    if (!b.src) return b.text
    const number = numbers.get(b.src)
    return (number ? '[配图 ' + number + ']' : '[配图未提供]') + b.text
  }).join('\n\n')
  return { body, images: imagesInOrder }
}
defineExpose({ readingContent })
function sizePhoto(event: Event) {
  const img = event.target as HTMLImageElement
  const prefix = 'data:image/svg+xml;base64,'
  img.classList.remove('glyph')
  if (!img.src.startsWith(prefix)) return
  // A viewBox-only icon gets a default browser size unrelated to its drawing.
  const header = atob(img.src.slice(prefix.length, prefix.length + 1024))
  const box = header.match(/\bviewBox\s*=\s*["']([^"']+)["']/)?.[1].trim().split(/[\s,]+/).map(Number)
  if (Math.max(img.naturalWidth, img.naturalHeight) <= 64 || (box?.length === 4 && Math.max(box[2], box[3]) <= 64))
    img.classList.add('glyph')
}
function show(src: string, index: number) {
  const image = images.value[src]
  if (image) {
    const items = blocks.flatMap((block, i) => {
      const url = block.src
      if (!url || block.video) return []
      return [{
        src: images.value[url] || '', name: block.text || '文章配图', position: i,
        async load() {
          if (!images.value[url]) await load(url)
          const data = images.value[url]
          if (!data) throw Error('图片加载失败')
          return data
        },
      }]
    })
    preview.value = { items, start: items.findIndex(p => p.position === index) }
  }
  else if (image === null) load(src)
}
function select() {
  const s = window.getSelection()
  selection.value = []
  if (!s || s.isCollapsed || !s.rangeCount || !element.value?.contains(s.anchorNode) || !element.value.contains(s.focusNode)) return
  const r = s.getRangeAt(0)
  const marks: Highlight[] = []
  for (const p of element.value.querySelectorAll<HTMLElement>('[data-index]')) {
    if (!r.intersectsNode(p)) continue
    const index = Number(p.dataset.index)
    const text = blocks[index].text
    function offset(el: Node, end: number, fallback: number) {
      if (!p.contains(el)) return fallback
      const range = document.createRange()
      range.selectNodeContents(p)
      range.setEnd(el, end)
      return range.toString().length
    }
    const start = offset(r.startContainer, r.startOffset, 0)
    const value = text.slice(start, offset(r.endContainer, r.endOffset, text.length))
    if (value.trim()) marks.push({ index, start, text: value })
  }
  selection.value = marks
}
watch(selection, rows => emit('select', rows.map(row => row.text).join('\n')))
watch(() => blocks, () => { selection.value = []; preview.value = undefined })
function save(write: boolean) {
  emit('highlight', selection.value, write)
  window.getSelection()?.removeAllRanges()
}
onMounted(() => document.addEventListener('selectionchange', select))
onUnmounted(() => document.removeEventListener('selectionchange', select))
</script>

<template>
  <div ref="element" class="article-text">
    <template v-for="(block, index) of paragraphs" :key="index">
      <div v-if="block.video" :key="block.video" class="clip" :data-src="block.poster || undefined">
        <video v-if="!failedVideos.has(block.video)" controls playsinline preload="none"
          :src="videoSource(block.video)" :poster="block.poster ? images[block.poster] || undefined : undefined"
          aria-label="文章视频" @play="pauseVideos($event.target)" @error="failedVideos.add(block.video)" />
        <div v-else class="line wrap">
          视频暂时无法播放
          <button class="action" @click="failedVideos.delete(block.video)"><RefreshCw />重试</button>
          <button v-if="article" class="action" @click="openLink(article)">打开原文</button>
        </div>
      </div>
      <button v-else-if="block.src" class="photo" :data-src="block.src" :title="block.site"
        :disabled="images[block.src] === undefined" @click="show(block.src, index)">
        <img v-if="images[block.src]" :src="images[block.src]!" :alt="block.text" @load="sizePhoto" @error="images[block.src] = null" />
        <span v-else-if="images[block.src] === null" class="line"><RefreshCw />{{ failures[block.src] || '图片加载失败' }}，点击重试</span>
        <span v-else class="line"><LoaderCircle class="spin" aria-label="图片加载中" /></span>
        <small v-if="block.text">{{ block.text }}</small>
      </button>
      <p v-else :class="block.kind" :data-index="index">
        <template v-for="(part, n) in block.parts" :key="n">
          <a v-if="part.href" :href="part.href" :title="part.href" :class="{ marked: part.marked }" :data-start="part.start" @click.prevent="openLink(part.href)">{{ part.text }}</a>
          <span v-else :class="{ marked: part.marked }" :data-start="part.start">{{ part.text }}</span>
        </template>
      </p>
    </template>
    <p v-if="!blocks.length" class="subtle">订阅源没有提供正文。</p>
    <div v-if="selection.length" class="capture line" @mousedown.prevent>
      <button class="action" @click="save(false)"><Highlighter />划线摘录</button>
      <button class="action" @click="save(true)"><NotebookPen />写笔记</button>
      <button class="action solid" @click="emit('ask')"><Sparkles />问助手</button>
    </div>
    <ImagePreview v-if="preview" v-bind="preview" @close="preview = undefined" />
  </div>
</template>

<style scoped>
.article-text { line-height: 1.92; letter-spacing: .012em; user-select: text }
.clip { margin-bottom: 1em; background: var(--chrome); border-radius: 12px; overflow: hidden }
.clip video { display: block; width: 100%; max-height: 65vh; background: black }
.clip .line { padding: 16px; justify-content: center; font-size: 14px; gap: 10px }
p { margin: 0 0 1.05em }
.h { font-size: 1.18em; font-weight: 650; margin: 1.8em 0 .6em }
.li { margin-bottom: .45em; padding-left: 1.35em; position: relative }
.li::before { content: '•'; position: absolute; left: .3em; color: var(--blue) }
.quote { padding: 4px 18px; border-left: 3px solid var(--blue); color: var(--muted) }
.code { font: .84em/1.6 var(--mono); padding: 18px; border-radius: 10px; background: var(--chrome); white-space: pre-wrap }
.marked { background: light-dark(#ffefad, #8b641c99); border-radius: 2px; padding-block: 2px }
a { color: var(--blue); text-decoration-thickness: 1px; text-underline-offset: 4px }
.capture { position: fixed; bottom: 22px; right: min(38px, 4vw); max-width: 94vw; flex-wrap: wrap; box-shadow: 0 6px 24px #07162536 }
.photo { width: 100%; border-radius: 12px; background: var(--chrome); margin: 0 0 1em; color: var(--muted); overflow: hidden }
.photo img { width: 100%; max-height: 55vh; object-fit: contain; cursor: zoom-in }
.photo img[src^="data:image/svg+xml;"] { background: white }
.photo:has(.glyph[alt=""]) { width: 42px; padding: 7px; margin-right: 8px; background: white; vertical-align: middle; line-height: 1 }
.photo .glyph[alt=""] { height: 28px }
.photo .line { padding: 17px; font-size: 13px; justify-content: center }
.photo small { display: block; padding: 6px 16px 10px; overflow-wrap: anywhere }
</style>
