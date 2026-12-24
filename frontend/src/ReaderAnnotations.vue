<script setup lang="ts">
import type { ReaderNotes } from '../../packages/shared/creative'
import { call, useHub } from './store'

const { notes } = defineProps<{ notes?: ReaderNotes }>()
const s = useHub()
function send(action: 'jump' | 'edit' | 'delete', id?: string) {
  void call('tell', 'reader', 'reader-note', { articleId: notes?.articleId, action, id }).catch(s.fail)
}
</script>

<template>
  <p v-if="!notes" class="hint">打开一篇文章查看标注</p>
  <section v-else class="annotations">
    <h3>{{ notes.title }}</h3>
    <div v-if="notes.note" class="entry">
      <div class="r">
        <strong class="sp">整篇批注</strong>
        <button @click="send('edit')">编辑批注</button>
      </div>
      <p>{{ notes.note }}</p>
    </div>
    <p v-if="!notes.entries.length" class="hint">选中正文后，点击「划线摘录」或「写笔记」</p>
    <div v-for="(mark, i) in notes.entries" :id="'reader-note-' + mark.id" :key="mark.id" class="entry">
      <div class="r">
        <strong class="sp">标注 {{ i + 1 }}{{ mark.translated ? ' · 译文' : '' }}</strong>
        <button @click="send('edit', mark.id)">{{ mark.note ? '编辑笔记' : '写笔记' }}</button>
        <button class="remove" aria-label="删除标注" @click="send('delete', mark.id)">删除</button>
      </div>
      <button class="quote" :disabled="!mark.located" :title="mark.located ? '定位到正文' : '当前正文中未找到这段文字'"
        @click="send('jump', mark.id)">{{ mark.text }}</button>
      <p v-if="mark.note">{{ mark.note }}</p>
    </div>
  </section>
</template>

<style scoped>
.annotations { padding: 4px 6px 12px; overflow-wrap: anywhere }
h3 { font-size: 15px; line-height: 1.6; margin: 0 0 8px }
.entry { padding: 13px 0 17px; border-bottom: 1px solid var(--border); scroll-margin-block: 8px }
.entry:last-child { border-bottom: 0 }
.r { font-size: 12px; color: var(--secondary); gap: 12px }
.r button { padding: 4px 0; color: var(--blue) }
.r .remove { color: var(--muted) }
.r .remove:hover { color: light-dark(#b92b30, #ffa3a3) }
.r button:hover { text-decoration: underline }
.quote, p { margin: 9px 0 0; white-space: pre-wrap; text-align: left; line-height: 1.7; user-select: text }
.quote {
  display: block; width: 100%; padding: 8px 12px; font-size: 13px; color: var(--secondary);
  border-left: 3px solid light-dark(#dea82d, #e8b955); border-radius: 0 7px 7px 0;
  background: light-dark(#e7ac1914, #f0b52a12); overflow-wrap: anywhere;
}
.quote:enabled:hover { background: light-dark(#e7ac1926, #f0b52a24) }
.quote:disabled { opacity: 1; cursor: text }
.hint { color: var(--muted); text-align: center; font-size: 13px; padding: 28px 8px }
</style>
