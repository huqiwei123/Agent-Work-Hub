<script setup lang="ts">
import { computed } from 'vue'
import hljs from 'highlight.js/lib/common'

const props = defineProps<{ text: string; numbered?: boolean }>()
// JSON.stringify escapes embedded newlines, so every highlighted line is self-contained.
const lines = computed(() => hljs.highlight(props.text, { language: 'json' }).value.split('\n').map(html => ({
  html, indent: html.length - html.trimStart().length + 2,
})))
</script>

<template>
  <pre class="json-code" :class="{ numbered }" tabindex="0" :aria-label="numbered ? '工具定义 JSON' : '示例参数 JSON'"><code
    v-for="(line, i) in lines" :key="i" :data-line="i + 1" :style="{ '--indent': line.indent + 'ch' }" v-html="line.html"></code></pre>
</template>

<style scoped>
.json-code {
  margin: 0; padding: 10px 0; min-height: 0; overflow: auto; overscroll-behavior: contain;
  font: 12.5px/1.8 ui-monospace, 'SFMono-Regular', Consolas, monospace;
  white-space: pre-wrap; overflow-wrap: anywhere; tab-size: 2; user-select: text;
  color: var(--secondary);
}
.json-code:focus-visible { outline-offset: -2px }
code {
  --inset: 14px;
  position: relative; display: block; font: inherit;
  padding: 0 14px 0 calc(var(--inset) + var(--indent)); text-indent: calc(-1 * var(--indent));
}
code:hover { background: color-mix(in srgb, var(--blue) 7%, transparent) }
.numbered code { --inset: 62px }
.numbered code::before {
  content: attr(data-line); position: absolute; inset: 0 auto 0 0; width: 44px; padding-right: 11px;
  border-right: 1px solid var(--border); font-size: 11.5px; line-height: 22.5px;
  text-align: right; text-indent: 0; color: light-dark(#72809a, #8c9cba); user-select: none;
}
code :deep(.hljs-attr) { color: light-dark(#2757b4, #93bcff) }
code :deep(.hljs-string) { color: light-dark(#146653, #98d9bf) }
code :deep(.hljs-number), code :deep(.hljs-literal) { color: light-dark(#a04614, #ffc38e) }
@media (forced-colors: none) {
  .json-code { --awh-thumb: color-mix(in srgb, var(--awh-scroll-ink) 35%, transparent) }
  .json-code:hover { --awh-thumb: color-mix(in srgb, var(--awh-scroll-ink) 50%, transparent) }
}
</style>
