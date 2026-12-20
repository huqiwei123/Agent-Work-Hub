<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { extractArticle, locateHighlights, type Highlight } from '../../packages/sdk/article'
import ArticleText from './ArticleText.vue'
import { ArrowLeft, BookOpenText, Bookmark, CalendarClock, CheckCheck, ChevronLeft, ChevronRight,
  Clipboard, ExternalLink, FileDown, Mail, Highlighter, Maximize, MessageSquarePlus, Minimize, ScanText, X } from 'lucide-vue-next'
import { copyText, exportAs, fail, notify, openLink } from '../../packages/sdk/desk'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import type { Reader, Story } from './feeds'

const { item, data } = defineProps<{ data: Reader; item: Story; prev: boolean; next: boolean }>()
const fullscreen = defineModel<boolean>('fullscreen', { required: true })
const emit = defineEmits<{ step: [number]; back: [] }>()
const origin = computed(() => data.feeds.find(f => f.id === item.feed)?.name || '已取消订阅')
const body = ref<HTMLElement>()
const extracting = ref(false)
const note = ref<string>()
const marks = ref<Highlight[]>([])
function annotate() {
  marks.value = [...(item.highlights || [])]
  note.value = item.note
}
function highlight(rows: Highlight[]) {
  const all = [...(item.highlights || [])]
  for (const row of rows) if (!all.some(h => h.index === row.index && h.start === row.start && h.text === row.text)) all.push(row)
  item.highlights = all
}

const reading = computed(() => Math.max(1, Math.ceil(item.blocks.reduce((sum, b) => sum + b.text.length, 0) / 460)))
const mark = ref(0)
let anchor: { block: Element; offset: number } | undefined
watch(() => item.id, () => {
  anchor = undefined
  body.value?.scrollTo(0, 0)
  mark.value = 0
  note.value = undefined
})
function percent() {
  const el = body.value!
  mark.value = el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight)
  const { top, left, width } = el.getBoundingClientRect()
  const block = document.elementFromPoint(left + width / 2, top + 12)?.closest('.article-text > p, .article-text > .photo')
  anchor = el.scrollTop && block ? { block, offset: block.getBoundingClientRect().top - top } : undefined
}
// Keep the same paragraph in view while the window and the reading columns resize.
const resize = new ResizeObserver(() => {
  const el = body.value!
  if (anchor?.block.isConnected)
    el.scrollTop += anchor.block.getBoundingClientRect().top - el.getBoundingClientRect().top - anchor.offset
  percent()
})
onMounted(() => resize.observe(body.value!))
onUnmounted(() => resize.disconnect())
async function fullText() {
  const current = item
  extracting.value = true
  try {
    const raw = await window.awh.builtin('source', current.url)
    const doc = new DOMParser().parseFromString(raw.text, 'text/html')
    const blocks = extractArticle(doc, raw.url)
    if (!blocks.length) return notify('没有找到可阅读的正文', true)
    if (current.highlights?.length) current.highlights = locateHighlights(blocks, current.highlights)
    current.blocks = blocks
    current.full = true
    notify('全文已缓存')
  } catch (e) { fail(e) } finally { extracting.value = false }
}
function saveNote() {
  item.note = note.value?.trim() || ''
  item.highlights = marks.value
  note.value = undefined
}
function download() {
  const text = ['# ' + item.title, [origin.value, item.author, new Date(item.time).toLocaleDateString()].filter(Boolean).join(' · '),
    item.url, ...item.blocks.map(b => b.kind === 'code' ? '```\n' + b.text + '\n```'
      : (b.kind === 'h' ? '## ' : b.kind === 'quote' ? '> ' : b.kind === 'li' ? '- ' : '') + b.text),
    item.highlights?.length && '## 划线摘录\n\n' + item.highlights.map(h => '> ' + h.text).join('\n\n'),
    item.note && '## 我的批注\n\n' + item.note].filter(Boolean).join('\n\n')
  exportAs(item.title.slice(0, 70) + '.md', text)
}
</script>

<template>
  <section class="reading">
    <div class="reader-actions line wrap">
      <button class="icon-btn" title="返回文章列表" @click="emit('back')"><ArrowLeft /></button>
      <GlassTrack actions class="toggle-set">
        <button title="上一篇 (K)" class="icon-btn" :disabled="!prev" @click="emit('step', -1)"><ChevronLeft /></button>
        <button title="下一篇 (J)" class="icon-btn" :disabled="!next" @click="emit('step', 1)"><ChevronRight /></button>
      </GlassTrack>
      <span class="grow" />
      <button class="icon-btn" :title="item.read ? '标为未读' : '标为已读'" @click="item.read = !item.read"><Mail v-if="item.read" /><CheckCheck v-else /></button>
      <button class="icon-btn" title="稍后阅读 (L)" :aria-pressed="item.later" @click="item.later = !item.later"><CalendarClock /></button>
      <button class="icon-btn" title="收藏 (S)" :aria-pressed="item.favorite" @click="item.favorite = !item.favorite"><Bookmark :fill="item.favorite ? 'currentColor' : 'none'" /></button>
      <button class="icon-btn" title="批注" :aria-pressed="!!(item.note || item.highlights?.length)" @click="annotate"><MessageSquarePlus /></button>
      <button class="icon-btn" title="复制链接或正文" @click="copyText(item.url || item.blocks.map(b => b.text).join('\n'))"><Clipboard /></button>
      <button class="icon-btn" title="导出 Markdown" @click="download"><FileDown /></button>
      <button v-if="item.url" class="icon-btn" title="打开原文 (O)" @click="openLink(item.url)"><ExternalLink /></button>
      <button class="icon-btn" :title="fullscreen ? '退出全屏' : '全屏阅读'" :aria-pressed="fullscreen" @click="fullscreen = !fullscreen">
        <Minimize v-if="fullscreen" /><Maximize v-else />
      </button>
      <div class="progress" :style="{ transform: 'scaleX(' + mark + ')' }" />
    </div>
    <div ref="body" class="scroll grow" @scroll.passive="percent">
      <article :class="{ serif: data.serif }" :style="{ fontSize: data.size + 'px' }">
        <div class="source line wrap"><span class="accent">{{ origin }}</span><span v-if="item.author">{{ item.author }}</span></div>
        <h1>{{ item.title }}</h1>
        <div class="line wrap byline">
          <time>{{ new Date(item.time).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }) }}</time>
          <span>·</span><span class="line tight"><BookOpenText />{{ reading }} 分钟</span>
          <span class="grow" />
          <button v-if="item.url && !item.full" class="line tight accent" :disabled="extracting" @click="fullText">
            <ScanText />{{ extracting ? '提取中…' : '提取全文' }}
          </button>
        </div>
        <button v-if="item.note" class="annotation" @click="annotate"><b>我的批注</b>{{ item.note }}</button>
        <button v-if="item.highlights?.length" class="line accent marks-count" @click="annotate">
          <Highlighter />{{ item.highlights.length }} 处摘录
        </button>
        <ArticleText :key="item.id" :blocks="item.blocks" :highlights="item.highlights" @highlight="highlight" />
        <button v-if="item.url" class="action" @click="openLink(item.url)">阅读原文<ExternalLink /></button>
      </article>
    </div>
  </section>
  <DeskDialog v-if="note !== undefined" title="我的批注" submit="保存" @close="note = undefined" @submit="saveNote">
    <p class="strong">{{ item.title }}</p>
    <div v-for="(h,i) in marks" :key="i" class="excerpt line">
      <span class="grow">{{ h.text }}</span><button type="button" class="icon-btn small" title="移除划线" @click="marks.splice(i, 1)"><X /></button>
    </div>
    <textarea v-model="note" rows="6" maxlength="12000" placeholder="记录阅读时的想法…" autofocus />
  </DeskDialog>
</template>

<style scoped>
.reading { display: flex; flex-direction: column; flex: 1; min-width: 0; background: var(--paper) }
.reader-actions { min-height: 56px; flex: none; padding: 9px 16px; gap: 4px; color: var(--muted); border-bottom: 1px solid var(--border); position: relative }
.reader-actions .toggle-set { background: none; padding: 0 }
.progress { position: absolute; bottom: -1px; left: 0; right: 0; height: 2px; background: var(--blue); transform-origin: left }
article { max-width: 780px; margin: 0 auto; padding: clamp(22px, 3.6vw, 54px) clamp(22px, 4vw, 65px) 90px; overflow-wrap: anywhere }
.source { font-size: 13px; font-weight: 600; color: var(--muted) }
article h1 { font-size: 1.62em; line-height: 1.44; letter-spacing: -.03em; margin: 11px 0 16px }
.byline { font-size: 12px; color: var(--muted); margin-bottom: 26px }
.byline svg { width: 14px; height: 14px }
.serif :is(.article-text, h1) { font-family: Georgia, 'Songti SC', 'Source Han Serif SC', serif }
.annotation {
  display: block; width: 100%; text-align: left; white-space: pre-wrap; background: var(--tint);
  border-radius: 11px; padding: 15px 18px; margin-bottom: 26px; font-size: 14px;
}
.annotation b { display: block; margin-bottom: 6px; color: var(--blue) }
.marks-count { margin: 0 0 18px; font-size: 13px }
.excerpt { padding: 6px 12px; border-left: 3px solid var(--blue); font-size: 13px; overflow-wrap: anywhere; background: var(--tint) }
</style>
