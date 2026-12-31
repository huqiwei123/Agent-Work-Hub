<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import type { Highlight } from '../../packages/sdk/article'
import type { ReaderNotes } from '../../packages/shared/creative'
import ArticleText from './ArticleText.vue'
import { ArrowLeft, BookOpenText, Bookmark, CalendarClock, CheckCheck, ChevronLeft, ChevronRight,
  Clipboard, ExternalLink, FileDown, Mail, Highlighter, Languages, Maximize, MessageSquarePlus, Minimize, Sparkles, Square } from 'lucide-vue-next'
import { confirmAction, copyText, exportAs, openLink, uid } from '../../packages/sdk/desk'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import { excerpt, excerptsMarkdown, ranges, type Annotation, type Reader, type Story } from './feeds'
import { isEnglish, translatedArticle, translationPlan } from './translation'

const { item, data, loading, translating } = defineProps<{ data: Reader; item: Story; prev: boolean; next: boolean; loading: boolean; translating: boolean }>()
const fullscreen = defineModel<boolean>('fullscreen', { required: true })
const emit = defineEmits<{ step: [number]; back: []; translate: [string[]]; stop: []; refreshMedia: [] }>()
const origin = computed(() => data.feeds.find(f => f.id === item.feed)?.name || '已取消订阅')
const body = ref<HTMLElement>()
const english = computed(() => isEnglish(item.title, item.blocks))
const plan = computed(() => translationPlan(item.title, item.blocks))
const original = ref(false)
const translation = computed(() => item.chinese
  ? translatedArticle(item.title, item.blocks, plan.value, item.chinese) : undefined)
const chinese = computed(() => !original.value && translation.value)
const article = computed(() => chinese.value || item)
const content = ref<InstanceType<typeof ArticleText>>()
const selection = ref('')
defineExpose({ selection, articleTitle: computed(() => article.value.title) })
const context = computed(() => ({
  id: item.id, title: article.value.title, version: crypto.randomUUID(),
  pictures: new Set(article.value.blocks.flatMap(b => b.src ? [b.src] : [])).size,
}))
watch(context, () => { selection.value = '' })
watch([context, selection, () => loading], ([current, text, pending]) => {
  window.awh.request('reader-context', pending ? null : { ...current, selection: text })
}, { immediate: true })
onUnmounted(() => window.awh.request('reader-context', null))
onUnmounted(window.awh.listen(async ({ type, payload }) => {
  if (type === 'reader-clear-selection') return window.getSelection()?.removeAllRanges()
  if (type !== 'reader-question') return
  const current = context.value
  const id = payload.id
  if (!content.value || current.version !== payload.version) return window.awh.request('reader-content', { id })
  try {
    const data = await content.value.readingContent()
    if (current !== context.value || !content.value) return window.awh.request('reader-content', { id })
    window.awh.request('reader-content', { id, data })
  } catch { window.awh.request('reader-content', { id }) }
}))
function ask() {
  fullscreen.value = false
  window.awh.request('assistant')
}
const editor = ref<{ mark?: Annotation; text: string }>()
const highlights = computed(() => item.highlights?.filter(h => !!h.translated === !!chinese.value).flatMap(ranges))
function location(h: Annotation) {
  const blocks = h.translated ? translation.value?.blocks : item.blocks
  return ranges(h).find(r => blocks?.[r.index]?.text.startsWith(r.text, r.start))
}
watch(() => item.id, () => {
  for (const h of item.highlights || []) h.id ??= uid()
}, { immediate: true })
const notes = computed<ReaderNotes>(() => ({
  articleId: item.id, title: article.value.title, note: item.note,
  entries: [...(item.highlights || [])]
    .sort((a, b) => a.index - b.index || a.start - b.start)
    .map(h => ({ id: h.id!, text: excerpt(h), note: h.note, translated: h.translated, located: !!location(h) })),
}))
watch(notes, value => window.awh.request('reader-notes', value), { immediate: true })
onUnmounted(() => window.awh.request('reader-notes', null))
function showNotes(id?: string) {
  fullscreen.value = false
  window.awh.request('reader-show-notes', { articleId: item.id, id })
}
function annotate(mark?: Annotation) {
  editor.value = { mark, text: mark ? mark.note || '' : item.note }
}
function storeMark(mark: Annotation) {
  if (!item.highlights?.some(h => h.id === mark.id)) item.highlights = [...(item.highlights || []), mark]
  if (!fullscreen.value) nextTick(() => showNotes(mark.id))
}
function highlight(rows: Highlight[], write: boolean) {
  const translated = !!chinese.value
  const existing = item.highlights?.find(h => {
    const parts = ranges(h)
    return !!h.translated === translated && parts.length === rows.length && parts.every((p, i) =>
      p.index === rows[i].index && p.start === rows[i].start && p.text === rows[i].text)
  })
  const [first, ...rest] = rows
  const mark = existing || { ...first, rest, translated, id: uid() }
  if (write) annotate(mark)
  else storeMark(mark)
}
function saveNote() {
  const { mark, text } = editor.value!
  if (mark) {
    mark.note = text.trim()
    storeMark(mark)
  } else item.note = text.trim()
  editor.value = undefined
}
onUnmounted(window.awh.listen(async ({ type, payload }) => {
  if (type !== 'reader-note' || payload.articleId !== item.id || document.querySelector('dialog:modal')) return
  const h = item.highlights?.find(h => h.id === payload.id)
  if (payload.action === 'edit' && (!payload.id || h)) return annotate(h)
  if (!h) return
  if (payload.action === 'delete') {
    if (await confirmAction('删除这条标注？', h.note ? '对应的笔记也会被删除。' : '') && item.id === payload.articleId)
      item.highlights = item.highlights?.filter(m => m.id !== h.id)
  } else if (payload.action === 'jump') {
    const part = location(h)
    if (!part) return
    original.value = !h.translated
    await nextTick()
    body.value?.querySelector(`[data-index="${part.index}"] [data-start="${part.start}"]`)?.scrollIntoView({ block: 'center' })
  }
}))

const reading = computed(() => Math.max(1, Math.ceil(item.blocks.reduce((sum, b) => sum + b.text.length, 0) / 460)))
const mark = ref(0)
let anchor: { block: Element; offset: number } | undefined
watch(() => item.id, () => {
  original.value = false
  anchor = undefined
  body.value?.scrollTo(0, 0)
  mark.value = 0
  editor.value = undefined
})
function percent() {
  const el = body.value!
  mark.value = el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight)
  const { top, left, width } = el.getBoundingClientRect()
  const block = document.elementFromPoint(left + width / 2, top + 12)?.closest('.article-text > p, .article-text > .photo, .article-text > .clip')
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
function download() {
  const text = ['# ' + item.title, [origin.value, item.author, new Date(item.time).toLocaleDateString()].filter(Boolean).join(' · '),
    item.url, ...item.blocks.map(b => b.kind === 'code' ? '```\n' + b.text + '\n```'
      : (b.kind === 'h' ? '## ' : b.kind === 'quote' ? '> ' : b.kind === 'li' ? '- ' : '') + b.text),
    item.highlights?.length && '## 划线摘录\n\n' + excerptsMarkdown(item),
    item.note && '## 我的批注\n\n' + item.note].filter(Boolean).join('\n\n')
  exportAs(item.title.slice(0, 70) + '.md', text)
}
</script>

<template>
  <section class="reading">
    <div class="reader-actions line wrap">
      <button class="icon-btn" aria-label="返回文章列表" @click="emit('back')"><ArrowLeft /></button>
      <GlassTrack actions class="toggle-set">
        <button aria-label="上一篇 (K)" class="icon-btn" :disabled="!prev" @click="emit('step', -1)"><ChevronLeft /></button>
        <button aria-label="下一篇 (J)" class="icon-btn" :disabled="!next" @click="emit('step', 1)"><ChevronRight /></button>
      </GlassTrack>
      <span class="grow" />
      <button class="icon-btn accent" data-assistant-entry aria-label="阅读助手" @mousedown.prevent @click="ask"><Sparkles /></button>
      <button class="icon-btn" :aria-label="item.read ? '标为未读' : '标为已读'" @click="item.read = !item.read"><Mail v-if="item.read" /><CheckCheck v-else /></button>
      <button class="icon-btn" :aria-label="item.later ? '移出稍后阅读 (L)' : '稍后阅读 (L)'" :aria-pressed="item.later" @click="item.later = !item.later"><CalendarClock /></button>
      <button class="icon-btn" :aria-label="item.favorite ? '取消收藏 (S)' : '收藏 (S)'" :aria-pressed="item.favorite" @click="item.favorite = !item.favorite"><Bookmark :fill="item.favorite ? 'currentColor' : 'none'" /></button>
      <button class="icon-btn" aria-label="批注" :aria-pressed="!!item.note" @click="annotate()"><MessageSquarePlus /></button>
      <button class="icon-btn" :aria-label="item.url ? '复制原文链接' : '复制正文'" @click="copyText(item.url || item.blocks.map(b => b.text).join('\n'))"><Clipboard /></button>
      <button class="icon-btn" aria-label="导出 Markdown" :disabled="loading" @click="download"><FileDown /></button>
      <button v-if="item.url" class="icon-btn" aria-label="打开原文 (O)" @click="openLink(item.url)"><ExternalLink /></button>
      <button class="icon-btn" :aria-label="fullscreen ? '退出全屏' : '全屏阅读'" :aria-pressed="fullscreen" @click="fullscreen = !fullscreen">
        <Minimize v-if="fullscreen" /><Maximize v-else />
      </button>
      <div class="progress" :style="{ transform: 'scaleX(' + mark + ')' }" />
    </div>
    <div ref="body" class="scroll grow" @scroll.passive="percent">
      <article :class="{ serif: data.serif }" :style="{ fontSize: data.size + 'px' }">
        <div class="source line wrap"><span class="accent">{{ origin }}</span><span v-if="item.author">{{ item.author }}</span></div>
        <h1>{{ article.title }}</h1>
        <div class="line wrap byline">
          <time>{{ new Date(item.time).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }) }}</time>
          <span>·</span>
          <span v-if="loading" role="status">正在加载正文…</span>
          <span v-else class="line tight"><BookOpenText />{{ reading }} 分钟</span>
          <span class="grow" />
          <GlassTrack v-if="item.chinese" class="toggle-set" aria-label="阅读语言">
            <button :aria-pressed="!original" @click="original = false">中文</button>
            <button :aria-pressed="original" @click="original = true">英文</button>
          </GlassTrack>
          <button v-else-if="translating" class="line tight accent" @click="emit('stop')"><Square />停止翻译</button>
          <button v-else-if="english" class="line tight accent" :disabled="loading" title="将当前标题和正文发送至默认智能体连接"
            @click="original = false; emit('translate', plan.texts)"><Languages />翻译为中文</button>
        </div>
        <button v-if="item.note" class="annotation" @click="annotate()"><b>我的批注</b>{{ item.note }}</button>
        <button v-if="item.highlights?.length" class="line accent marks-count" @click="showNotes()">
          <Highlighter />{{ item.highlights.length }} 条标注
        </button>
        <ArticleText v-if="!loading || article.blocks.length" ref="content" :key="item.id" :blocks="article.blocks" :highlights="highlights" :article="item.url"
          @highlight="highlight" @select="selection = $event" @ask="ask" />
        <button v-if="item.full && !item.videoChecked && item.url.startsWith('https://')"
          class="action" :disabled="loading || translating" @click="emit('refreshMedia')">查找原文视频</button>
        <button v-if="item.url" class="action" @click="openLink(item.url)">阅读原文<ExternalLink /></button>
      </article>
    </div>
  </section>
  <DeskDialog v-if="editor" :title="editor.mark ? '标注笔记' : '我的批注'" submit="保存" @close="editor = undefined" @submit="saveNote">
    <div v-if="editor.mark" class="excerpt scroll">{{ excerpt(editor.mark) }}</div>
    <p v-else class="strong">{{ article.title }}</p>
    <textarea v-model="editor.text" rows="6" maxlength="12000" placeholder="记录阅读时的想法…" autofocus />
  </DeskDialog>
</template>

<style scoped>
.reading { display: flex; flex-direction: column; flex: 1; min-width: 0; background: var(--paper) }
.reader-actions { min-height: 56px; flex: none; padding: 9px 16px; gap: 4px; color: var(--muted); border-bottom: 1px solid var(--border); position: relative }
.reader-actions .toggle-set { background: none; padding: 0 }
.reader-actions .icon-btn { anchor-name: --action; anchor-scope: --action }
.reader-actions .icon-btn::after {
  content: attr(aria-label); position: fixed; position-anchor: --action;
  top: calc(anchor(bottom) + 7px); inset-inline: 6px; justify-self: anchor-center; width: max-content;
  z-index: 2; pointer-events: none; visibility: hidden; white-space: nowrap;
  padding: 5px 9px; border-radius: 7px; background: var(--ink); color: var(--paper);
  font-size: 12px; line-height: 1.5; font-weight: 500; box-shadow: var(--shadow);
}
.reader-actions .icon-btn:hover::after { visibility: visible; transition: visibility 0s .2s }
.reader-actions:not(:has(.icon-btn:hover)) .icon-btn:focus-visible::after { visibility: visible }
@media (max-width: 460px) {
  .reader-actions { padding-inline: 8px; gap: 2px }
  .reader-actions .icon-btn { width: 30px }
}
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
.excerpt { max-height: 25vh; white-space: pre-wrap; padding: 6px 12px; border-left: 3px solid var(--blue); font-size: 13px; overflow-wrap: anywhere; background: var(--tint) }
</style>
