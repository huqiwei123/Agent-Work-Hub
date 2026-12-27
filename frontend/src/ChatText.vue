<script lang="ts">
import MarkdownIt from 'markdown-it'
import hljs from 'highlight.js/lib/common'

const md = new MarkdownIt({ html: false, breaks: true }).disable(['image', 'link', 'autolink'])
md.renderer.rules.fence = (tokens, i) => {
  const { content, info } = tokens[i]
  const lang = info.trim().split(/\s/)[0]
  const code = lang && hljs.getLanguage(lang) && content.length < 50000
    ? hljs.highlight(content, { language: lang, ignoreIllegals: true }).value
    : md.utils.escapeHtml(content)
  const label = md.utils.escapeHtml(lang || '复制')
  return '<div class="code-wrap"><button type="button" aria-label="复制代码" title="复制代码">' + label +
    '</button><pre' + (lang ? '' : ' class="wrap"') + '><code>' + code + '</code></pre></div>'
}
md.renderer.rules.table_open = () => '<div class="table-wrap"><table>'
md.renderer.rules.table_close = () => '</table></div>'
</script>

<script setup lang="ts">
import { computed } from 'vue'
import { useHub } from './store'

const props = defineProps<{ text: string; plain?: boolean; summary?: boolean }>()
const s = useHub()
const html = computed(() => props.plain ? '' : md.render(props.text))
async function copyCode(event: MouseEvent) {
  const button = (event.target as HTMLElement).closest('.code-wrap button')
  const code = button?.nextElementSibling?.textContent
  if (code === undefined || code === null) return
  await navigator.clipboard.writeText(code)
  s.toast('已复制')
}
</script>

<template>
  <div v-if="plain" class="answer" role="status">{{ text }}</div>
  <div v-else class="markdown" :class="{ answer: !summary }" @click="copyCode" v-html="html" />
</template>

<style scoped>
.markdown { white-space: normal }
.markdown :deep(p) { margin: 0 0 8px }
.markdown :deep(:is(ul, ol)) { padding-inline-start: 20px; margin: 8px 0 }
.markdown :deep(:is(h1, h2, h3, h4, h5, h6)) { line-height: 1.3; margin: 1em 0 .5em; font-size: 1.05em }
.markdown :deep(h1) { font-size: 1.6em }
.markdown :deep(h2) { font-size: 1.4em }
.markdown :deep(h3) { font-size: 1.2em }
.markdown :deep(blockquote) {
  margin: 8px 0;
  padding-inline-start: 14px;
  border-inline-start: 3px solid light-dark(#39787b, #8fbcbb);
  color: var(--secondary);
}
.markdown :deep(hr) { border: none; border-top: 1px solid var(--border); margin: 16px 0 }
.markdown :deep(.table-wrap) { overflow-x: auto; margin: 8px 0 }
.markdown :deep(table) { width: 100%; border-collapse: collapse }
.markdown :deep(:is(th, td)) { padding: 6px 10px; border: 1px solid var(--border); text-align: start; overflow-wrap: normal }
.markdown :deep(th) { font-weight: 600; background: var(--bar) }
.markdown :deep(tr:hover) { background: var(--menu-hover) }
.markdown :deep(code) { font-size: 13px }
.markdown :deep(:not(pre) > code) { background: var(--bar); padding: 1px 4px; border-radius: 4px }
.markdown :deep(.code-wrap) { position: relative; margin: 8px 0 }
.markdown :deep(pre) {
  background: light-dark(#00000014, #0003);
  padding: 8px 12px;
  border-radius: 6px;
  overflow-x: auto;
  margin: 0;
}
.markdown :deep(pre.wrap) { white-space: pre-wrap }
.markdown :deep(.code-wrap button) {
  position: absolute;
  top: 6px;
  right: 6px;
  max-width: 45%;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--muted);
  background: var(--paper);
  border-radius: 4px;
  padding: 2px 8px;
  font-size: 12px;
}
.markdown :deep(.code-wrap button:hover) { color: var(--blue) }
.markdown :deep(.hljs-keyword), .markdown :deep(.hljs-name) { color: light-dark(#82478d, #b48ead) }
.markdown :deep(.hljs-string) { color: light-dark(#497032, #a3be8c) }
.markdown :deep(.hljs-number), .markdown :deep(.hljs-literal) { color: light-dark(#a1512d, #d08770) }
.markdown :deep(.hljs-comment) { color: var(--muted) }
.markdown :deep(.hljs-title), .markdown :deep(.hljs-attr) { color: light-dark(#236484, #88c0d0) }
.markdown :deep(> :first-child) { margin-top: 0 }
.markdown :deep(:last-child) { margin-bottom: 0 }
</style>
