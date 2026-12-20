<script setup lang="ts">
import { computed, ref } from 'vue'
import { diffChars, diffLines, diffWordsWithSpace } from 'diff'
import MarkdownIt from 'markdown-it'
import { ArrowLeftRight, Copy, Download, Eraser, Wand2 } from 'lucide-vue-next'
import { copyText, exportAs } from '../../packages/sdk/desk'
import GlassTrack from '../../packages/ui/GlassTrack.vue'

const { markdown } = defineProps<{ markdown: boolean }>()
const input = defineModel<string>({ required: true })
const second = defineModel<string>('second', { required: true })
const mode = ref(0)
const trim = ref(false)
const md = new MarkdownIt({ html: false, linkify: false, typographer: true }).disable(['image','link','autolink'])
const html = computed(() => input.value.length > 300000 ? '' : md.render(input.value))
const changes = computed(() => {
  const left = trim.value ? input.value.split('\n').map(s => s.trim()).join('\n') : input.value
  const right = trim.value ? second.value.split('\n').map(s => s.trim()).join('\n') : second.value
  if (left.length + right.length > 600000) return
  const opts = { timeout: 250, maxEditLength: 4000 }
  return mode.value === 0 ? diffLines(left, right, opts) : mode.value === 1 ? diffWordsWithSpace(left, right, opts) : diffChars(left, right, opts)
})
const total = (type: 'added' | 'removed') => changes.value?.filter(i => i[type]).reduce((n,i) => n + i.count, 0) || 0
function sample() {
  if (markdown) input.value = '# AWH 工作台\n\n把灵感变成**可执行的计划**。\n\n- 记录灵感\n- 拆解目标\n- 按时交付\n\n> 小步也能走很远。'
  else {
    input.value = '项目规划\n灵感收集\n应用原型\n迭代 1'
    second.value = '项目规划\n灵感收集\n灵感白板\n实现与验证\n迭代 2'
  }
}
function swap() { const a = input.value; input.value = second.value; second.value = a }
</script>

<template>
  <div class="work-options line wrap">
    <GlassTrack class="toggle-set">
      <button v-for="(m,i) in (markdown ? ['预览', 'HTML'] : ['按行','按词','按字符'])" :key="m" :aria-pressed="mode === i" @click="mode = i">{{ m }}</button>
    </GlassTrack>
    <label v-if="!markdown" class="line"><input v-model="trim" type="checkbox" />忽略行首尾空格</label>
    <span class="grow" /><button class="action" @click="sample"><Wand2 />示例</button>
    <button v-if="!markdown" class="icon-btn" title="交换文本" @click="swap"><ArrowLeftRight /></button>
    <button title="清空" class="icon-btn" @click="input = second = ''"><Eraser /></button>
  </div>
  <div class="panes">
    <section class="tile code-pane">
      <div class="pane-title line"><b>{{ markdown ? 'Markdown' : '原文' }}</b></div>
      <textarea v-model="input" aria-label="原文" placeholder="输入原文…" spellcheck="false" />
    </section>
    <section v-if="!markdown" class="tile code-pane">
      <div class="pane-title line"><b>修改后</b></div>
      <textarea v-model="second" aria-label="修改后" placeholder="输入修改后的文本…" spellcheck="false" />
    </section>
    <section v-else class="tile code-pane">
      <div class="pane-title line">
        <b class="grow">{{ mode ? 'HTML' : '实时预览' }}</b>
        <button class="icon-btn" title="导出 Markdown" @click="exportAs('文档.md', input)"><Download /></button>
        <button class="action" @click="copyText(html)"><Copy />复制 HTML</button>
      </div>
      <p v-if="input.length > 300000" class="tool-error warn">预览最多支持 30 万字符</p>
      <textarea v-else-if="mode" :value="html" readonly aria-label="HTML 输出" />
      <div v-else class="md scroll" v-html="html" />
    </section>
  </div>
  <section v-if="!markdown" class="tile code-pane comparison">
    <div class="pane-title line">
      <b>差异</b><span class="added">+{{ total('added') }}</span><span class="removed">−{{ total('removed') }}</span>
      <small v-if="input && changes?.length === 1 && !total('added') && !total('removed')">内容相同</small>
    </div>
    <p v-if="!changes" class="warn tool-error">差异过多，请分段比较。</p>
    <pre v-else class="scroll" :class="{ byline: !mode }"><span v-for="(d, i) in changes" :key="i" :class="{ added: d.added, removed: d.removed }">{{ d.value }}</span></pre>
  </section>
</template>

<style scoped>
.comparison { flex: 1; min-height: 210px }
.comparison pre { padding: 15px 18px; white-space: pre-wrap; overflow-wrap: anywhere; margin: 0; font: 13px/1.75 var(--mono) }
.byline span { display: block; padding: 0 10px; border-left: 3px solid transparent }
.added { background: #25c8991e; color: var(--positive); border-color: var(--positive) !important }
.removed { background: #ed4e611e; color: var(--danger); text-decoration: line-through; border-color: var(--danger) !important }
.pane-title span { padding: 1px 7px; border-radius: 5px; text-decoration: none }
.md { padding: 18px 22px; line-height: 1.9; overflow-wrap: anywhere; user-select: text }
.md :deep(:is(p, h1, h2, h3, pre, ul, ol, blockquote)) { margin: .5em 0 1em }
.md :deep(blockquote) { padding-left: 12px; border-left: 3px solid var(--blue); color: var(--muted) }
.md :deep(code) { background: var(--chrome); font: 13px/1.6 var(--mono); padding: 3px 6px; border-radius: 6px }
.md :deep(table) { border-collapse: collapse }
.md :deep(:is(td,th)) { border: 1px solid var(--border); padding: 4px 9px }
.md :deep(pre) { white-space: pre-wrap }
.md :deep(:is(ul, ol)) { padding-left: 22px }
</style>
