<script lang="ts">
import MarkdownIt from 'markdown-it'
const md = new MarkdownIt({ html: false, linkify: true, breaks: true })
md.disable('image')
md.validateLink = value => /^https?:\/\//i.test(value)
</script>

<script setup lang="ts">
import { ref } from 'vue'
import { Check, ChevronRight, Copy, FilePenLine, Terminal, Wrench } from 'lucide-vue-next'
import type { Item } from '../../packages/shared/codex'

defineProps<{ item: Item; time?: string; last?: boolean }>()
const copied = ref(false)
function copyText(text: string) {
  const el = document.createElement('textarea')
  el.style.cssText = 'position:fixed;opacity:0;pointer-events:none'
  el.value = text
  const focus = document.activeElement
  document.body.append(el)
  el.select()
  const success = document.execCommand('copy')
  el.remove()
  if (focus instanceof HTMLElement) focus.focus({ preventScroll: true })
  if (success) {
    copied.value = true
    setTimeout(() => copied.value = false, 1400)
  }
}
</script>

<template>
  <article v-if="item.kind === 'user' || item.kind === 'reply'" :class="item.kind">
    <div v-if="item.images?.length" class="pictures">
      <img v-for="(url, i) in item.images" :key="i" :src="url" alt="附加图片">
    </div>
    <div v-if="item.kind === 'user' && item.text" class="bubble">{{ item.text }}</div>
    <div v-if="item.kind === 'reply' && item.text" class="prose">
      <div v-html="md.render(item.text)" /><time v-if="time">{{ time }}</time>
    </div>
    <button v-if="item.text && (last || item.kind === 'user')" class="copy" :title="copied ? '已复制' : '复制'" @click="copyText(item.text)">
      <Check v-if="copied" /><Copy v-else />
    </button>
  </article>
  <details v-else class="activity">
    <summary :title="item.text">
      <Terminal v-if="item.kind === 'command'" />
      <FilePenLine v-else-if="item.kind === 'file'" /><Wrench v-else />
      <span>{{ item.kind === 'file' ? '修改 ' : '' }}{{ item.text }}</span>
      <small v-if="item.status === 'failed'">失败</small><ChevronRight v-if="item.detail" />
    </summary>
    <pre>{{ item.detail || item.text }}</pre>
  </details>
</template>
