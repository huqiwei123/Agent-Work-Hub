<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { Highlighter, LoaderCircle, RefreshCw } from 'lucide-vue-next'
import { runs, type Block, type Highlight } from '../../packages/sdk/article'
import { openLink } from '../../packages/sdk/desk'
import ImagePreview from '../../packages/ui/ImagePreview.vue'

const { blocks, highlights } = defineProps<{ blocks: Block[]; highlights?: Highlight[] }>()
const emit = defineEmits<{ highlight: [items: Highlight[]] }>()
const element = ref<HTMLElement>()
const selection = ref<Highlight[]>([])
const preview = ref<{ src: string; name: string }>()
// A missing URL has not been requested. An existing entry is pending (undefined), failed (null) or a data URL.
const images = ref<Record<string, string | null | undefined>>({})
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
  for (const photo of el.querySelectorAll('.photo')) observer.observe(photo)
  cleanup(() => observer.disconnect())
}, { flush: 'post' })
async function load(src: string) {
  images.value[src] = undefined
  try {
    images.value[src] = await window.awh.builtin('picture', src)
  } catch { images.value[src] = null }
}
function show(src: string, name: string) {
  const image = images.value[src]
  if (image) preview.value = { src: image, name }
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
function save() {
  emit('highlight', selection.value)
  window.getSelection()?.removeAllRanges()
}
onMounted(() => document.addEventListener('selectionchange', select))
onUnmounted(() => document.removeEventListener('selectionchange', select))
</script>

<template>
  <div ref="element" class="article-text">
    <template v-for="(block, index) of paragraphs" :key="index">
      <button v-if="block.src" class="photo" :data-src="block.src" :title="block.site"
        :disabled="images[block.src] === undefined" @click="show(block.src, block.text)">
        <img v-if="images[block.src]" :src="images[block.src]!" :alt="block.text" @error="images[block.src] = null" />
        <span v-else-if="images[block.src] === null" class="line"><RefreshCw />图片加载失败，点击重试</span>
        <span v-else class="line"><LoaderCircle class="spin" aria-label="图片加载中" /></span>
        <small v-if="block.text">{{ block.text }}</small>
      </button>
      <p v-else :class="block.kind" :data-index="index">
        <template v-for="(part, n) in block.parts" :key="n">
          <a v-if="part.href" :href="part.href" :title="part.href" :class="{ marked: part.marked }" @click.prevent="openLink(part.href)">{{ part.text }}</a>
          <span v-else :class="{ marked: part.marked }">{{ part.text }}</span>
        </template>
      </p>
    </template>
    <p v-if="!blocks.length" class="subtle">订阅源没有提供正文。</p>
    <button v-if="selection.length" class="action solid capture" @mousedown.prevent @click="save"><Highlighter />划线摘录</button>
    <ImagePreview v-if="preview" v-bind="preview" @close="preview = undefined" />
  </div>
</template>

<style scoped>
.article-text { line-height: 1.92; letter-spacing: .012em; user-select: text }
p { margin: 0 0 1.05em }
.h { font-size: 1.18em; font-weight: 650; margin: 1.8em 0 .6em }
.li { margin-bottom: .45em; padding-left: 1.35em; position: relative }
.li::before { content: '•'; position: absolute; left: .3em; color: var(--blue) }
.quote { padding: 4px 18px; border-left: 3px solid var(--blue); color: var(--muted) }
.code { font: .84em/1.6 var(--mono); padding: 18px; border-radius: 10px; background: var(--chrome); white-space: pre-wrap }
.marked { background: light-dark(#ffefad, #8b641c99); border-radius: 2px; padding-block: 2px }
a { color: var(--blue); text-decoration-thickness: 1px; text-underline-offset: 4px }
.capture { position: fixed; bottom: 22px; right: 38px; box-shadow: 0 6px 24px #07162536 }
.photo { width: 100%; border-radius: 12px; background: var(--chrome); margin: 0 0 1em; color: var(--muted); overflow: hidden }
.photo img { width: 100%; max-height: 55vh; object-fit: contain; cursor: zoom-in }
.photo .line { padding: 17px; font-size: 13px; justify-content: center }
.photo small { display: block; padding: 6px 16px 10px; overflow-wrap: anywhere }
</style>
