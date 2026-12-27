<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { NotebookOutline } from '../../packages/shared/creative'
import I from '../../packages/ui/Icon.vue'
import { call, useHub } from './store'

const { outline } = defineProps<{ outline?: NotebookOutline }>()
const s = useHub()
const list = ref<HTMLElement>()
const base = computed(() => outline?.headings.reduce((min, h) => Math.min(min, h.level), 6) ?? 1)
watch(() => outline?.active, () => {
  list.value?.querySelector('[aria-current="location"]')?.scrollIntoView({ block: 'nearest' })
}, { flush: 'post' })

function jump(index: number) {
  void call('tell', 'notebook', 'notebook-jump', { noteId: outline?.noteId, index }).catch(s.fail)
}
</script>

<template>
  <p v-if="!outline" class="hint">打开一篇笔记查看大纲</p>
  <nav v-else ref="list" aria-label="文章大纲">
    <button class="top" title="返回文档顶部" @click="jump(-1)">
      <span>{{ outline.title }}</span><I name="arrow" :size="15" />
    </button>
    <p v-if="!outline.headings.length" class="hint">在正文中输入 / 添加标题，即可生成大纲。</p>
    <button v-for="(heading, i) in outline.headings" :key="i" class="heading"
      :style="{ paddingLeft: 9 + (heading.level - base) * 14 + 'px' }"
      :aria-current="outline.active === i ? 'location' : undefined" @click="jump(i)">
      <small>H{{ heading.level }}</small>
      <span>{{ heading.text }}</span>
    </button>
  </nav>
</template>

<style scoped>
button {
  display: flex;
  align-items: baseline;
  gap: 9px;
  width: 100%;
  padding: 7px 9px;
  border-radius: 8px;
  font-size: 13px;
  line-height: 1.55;
  text-align: left;
  overflow-wrap: anywhere;
}
.top { align-items: center; justify-content: space-between; margin-bottom: 8px; font-size: 15px; font-weight: 600 }
.top svg, small { color: var(--muted) }
small { flex: none; font-size: 11px; font-weight: 600 }
.heading { color: var(--secondary); margin-bottom: 2px }
button:hover { color: var(--blue); background: color-mix(in srgb, var(--blue) 6%, transparent) }
.heading[aria-current] { color: var(--blue); background: color-mix(in srgb, var(--blue) 12%, transparent) }
.heading[aria-current] small { color: inherit }
.hint { color: var(--muted); padding: 18px 10px; text-align: center; font-size: 13px; line-height: 1.7 }
</style>
