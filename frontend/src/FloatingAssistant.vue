<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue'
import { ArrowUp, ChevronDown, ChevronsDown, ChevronsLeft, ChevronsRight, ChevronUp, ChevronsUp, History, ListTree, Pin, Plus, Square } from 'lucide-vue-next'
import { chatInput } from '../../packages/shared/agent'
import { isFeed } from '../../packages/shared/feed'
import Assistant from './Assistant.vue'
import FeedSidebar from './FeedSidebar.vue'
import ChatHistory from './ChatHistory.vue'
import BranchButton from '../../packages/ui/BranchButton.vue'
import ModelPicker from './ModelPicker.vue'
import { useAgent } from './agent'
import { call, useHub } from './store'

const s = useHub()
const a = useAgent()
const feed = computed(() => isFeed(s.activeApp))
const questions = computed(() => feed.value ? s.feed.conversation.map(m => m.question) : a.selected.messages.map(m => m.ask))
const running = computed(() => feed.value ? s.feed.working : !!a.selected.running)
const inherited = computed(() => feed.value ? s.feed.inherited : a.selected.inherited?.length)
const correction = computed(() => running.value && (feed.value
  ? chatInput(s.feed.draft, s.feed.attachments)
  : a.selected.messages.at(-1)?.status === 'pending' && chatInput(a.selected.text, a.selected.attachments)))
const preview = computed(() => {
  const last = a.selected.messages.at(-1)
  const text = feed.value ? s.feed.conversation.at(-1)?.reply : last?.answer || last?.progress
  return (text?.trim() || questions.value.at(-1))?.slice(0, 200)
})
const sheet = ref('')
const folded = ref(false)
const pinned = ref(false)
const directory = ref(false)
const box = ref<HTMLElement>()
const child = window.open('about:blank', 'awh-assistant') as Window & typeof globalThis
const doc = child.document
// Reuse the host Vue tree and stores. Only the rendering surface lives above the native app.
for (const style of document.querySelectorAll('style,link[rel="stylesheet"]')) {
  doc.head.append(style.cloneNode(true))
}
watchEffect(() => {
  doc.documentElement.classList.toggle('night', s.dark)
  doc.documentElement.classList.toggle('still', s.appearance.reduce)
  doc.documentElement.style.setProperty('--blue', s.appearance.accent)
  doc.documentElement.dataset.density = s.appearance.density
})
function collapse() {
  sheet.value = ''
  directory.value = false
}
function outside() {
  directory.value = false
  if (!pinned.value) sheet.value = ''
}
function escape(e: KeyboardEvent) {
  if (e.isComposing || e.defaultPrevented || doc.querySelector('dialog[open]')) return
  if (directory.value) directory.value = false
  else if (sheet.value) collapse()
  else (doc.activeElement as HTMLElement)?.blur()
}
function thread() {
  return box.value?.querySelector<HTMLElement>('.thread,[role="log"]')
}
function jump(index: number) {
  directory.value = false
  const el = thread()
  if (!el) return
  const items = el.querySelectorAll<HTMLElement>(':scope > .message, :scope > section')
  if (index < 0) el.scrollTop = 0
  else if (index >= items.length) el.scrollTop = el.scrollHeight
  else el.scrollTop += items[index].getBoundingClientRect().top - el.getBoundingClientRect().top
}
function step(delta: number) {
  const el = thread()
  if (!el) return
  const y = el.getBoundingClientRect().top
  const rows = [...el.querySelectorAll<HTMLElement>(':scope > .message, :scope > section')]
  if (delta < 0) jump(rows.findLastIndex(row => row.getBoundingClientRect().top < y - 2))
  else {
    const index = rows.findIndex(row => row.getBoundingClientRect().top > y + 2)
    jump(index < 0 ? rows.length : index)
  }
}
function showThread() {
  sheet.value = questions.value.length ? 'chat' : ''
  nextTick(() => jump(questions.value.length))
}
async function selected() {
  await nextTick()
  box.value?.querySelector<HTMLElement>('.draft textarea, .draft input')?.focus()
  showThread()
}
function toggleBranch() {
  if (feed.value) s.feed.toggleBranch()
  else a.toggleBranch()
  void selected()
}
function history() {
  if (sheet.value === 'history') return collapse()
  sheet.value = 'history'
}
watch([() => s.active, () => a.selected.id], collapse)
watch(() => questions.value.length, (count, last) => {
  if (!folded.value && count > last && running.value) showThread()
  if (!count) collapse()
})
watch(sheet, () => {
  directory.value = false
  pinned.value = false
})

let x = 0
let y = 0
let placed = { x, y }
let moved = false
async function measure() {
  if (!box.value) return
  const height = Math.ceil(box.value.getBoundingClientRect().height)
  placed = await call('floatingAssistant', height, { x, y }, folded.value) ?? placed
}
function expand(event: MouseEvent) {
  if (event.detail && moved) return
  folded.value = false
}
function dock() {
  x = y = 0
  measure()
}
function drag(event: PointerEvent, adjustHeight = false) {
  if (event.button !== 0) return
  const handle = event.currentTarget as HTMLElement
  const start = placed, startHeight = thread()?.offsetHeight ?? 0
  moved = false
  handle.setPointerCapture(event.pointerId)
  handle.onpointermove = e => {
    const dx = e.screenX - event.screenX, dy = e.screenY - event.screenY
    if (!moved && Math.hypot(dx, dy) < 4) return
    moved = true
    if (adjustHeight) {
      box.value!.style.setProperty('--drawer', Math.max(120, Math.min(startHeight - dy, window.innerHeight - 210)) + 'px')
    } else {
      x = start.x + dx
      y = Math.min(0, start.y + dy)
    }
    measure()
  }
  handle.onlostpointercapture = () => {
    handle.onpointermove = null
    if (!folded.value && !adjustHeight && Math.abs(x) < 32 && y > -32) dock()
  }
}
const observer = new child.ResizeObserver(measure)
function resize() {
  const split = s.pair
  const pane = split ? document.querySelectorAll('.split-pane')[split.ids.indexOf(s.active)] : undefined
  const height = pane?.clientHeight ?? window.innerHeight - 58
  box.value!.style.setProperty('--room', Math.max(84, height - 120) + 'px')
  box.value!.style.setProperty('--default-height', Math.round(window.innerHeight / 3) + 'px')
  measure()
}
watch([() => s.pair?.ratio, () => s.active], resize, { flush: 'post' })
onMounted(() => {
  resize()
  // Include both the reference row and the padding reserved for pop-up panels.
  observer.observe(box.value!, { box: 'border-box' })
  doc.addEventListener('toggle', measure, true)
  child.addEventListener('blur', outside)
  window.addEventListener('resize', resize)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', resize)
  child.removeEventListener('blur', outside)
  doc.removeEventListener('toggle', measure, true)
  observer.disconnect()
  void call('floatingAssistant', 0)
  child.close()
})
</script>

<template>
  <Teleport :to="doc.body">
    <section ref="box" class="float-chat" :class="{ folded }" aria-label="悬浮对话框" :data-sheet="sheet"
      @keydown.esc="escape" @pointerdown.self="outside" @input.capture="nextTick(measure)"
      @focusin="($event.target as Element).closest('.draft') && sheet !== 'chat' && collapse()">
      <button v-if="folded" class="float-expand" title="展开悬浮对话框" aria-expanded="false"
        @pointerdown.prevent="drag($event)" @click="expand"><ChevronsRight :size="18" /></button>
      <button v-if="!sheet && preview" class="float-preview cut" title="展开对话" @click="showThread">{{ preview }}</button>
      <ChatHistory v-if="sheet === 'history' && !feed" reader open floating @choose="selected" />
      <div v-if="sheet === 'history' && feed" class="temporary scroll">
        <div class="r"><strong class="sp">本次 X 订阅对话</strong>
          <button title="新对话" :disabled="running" @click="s.feed.conversation = []; selected()"><Plus :size="16" /></button>
        </div>
        <p v-if="!questions.length" class="muted">暂无对话</p>
        <button v-for="(q, i) in questions" :key="i" class="cut" @click="sheet = 'chat'; nextTick(() => jump(i))">{{ q }}</button>
      </div>
      <component :is="feed ? FeedSidebar : Assistant" :key="s.active" floating
        v-bind="feed ? { tab: 'assistant' } : { compact: true }">
        <template #floating-tools="{ branchBusy }">
          <div class="float-start r">
            <button type="button" title="收起悬浮对话框" aria-expanded="true" @click="collapse(); folded = true"><ChevronsLeft :size="16" /></button>
            <button v-if="inherited == null" class="float-history" type="button" title="历史对话" :aria-expanded="sheet === 'history'" @click="history">
              <History :size="16" />
            </button>
            <BranchButton icon-only :inherited="inherited" :disabled="branchBusy" @click="toggleBranch" />
          </div>
          <div class="float-controls r">
            <ModelPicker compact floating v-model:sheet="sheet"
              :session="feed ? { connection: s.feed.model?.id || '', model: s.feed.model?.model || '', effort: s.feed.choice?.effort,
                fast: s.feed.choice ? s.feed.choice.fast : s.feed.model?.defaultFast,
                running: s.feed.working, messages: s.feed.conversation, inheritedCount: s.feed.inherited } : undefined"
              @choose="s.feed.choose" />
            <button v-if="running" type="button" :disabled="!feed && a.selected.running === 'saving'" title="停止生成" @click="feed ? s.feed.stop() : a.stop(a.selected)">
              <Square :size="13" fill="currentColor" />
            </button>
            <button v-if="correction" type="submit" title="立即发送补充或修正" aria-label="发送"><ArrowUp :size="16" /></button>
          </div>
        </template>
      </component>
      <button v-if="sheet === 'chat'" class="float-resize" title="调整对话高度" tabindex="-1"
        @pointerdown.prevent="drag($event, true)" @dblclick="box?.style.removeProperty('--drawer')" />
      <nav v-if="sheet === 'chat' && questions.length" class="turn-nav" aria-label="对话导航">
        <button class="float-pin" :title="pinned ? '取消固定对话' : '固定对话'" :aria-pressed="pinned" @click="pinned = !pinned">
          <Pin :size="16" :fill="pinned ? 'currentColor' : 'none'" />
        </button>
        <div class="turn-steps">
          <button title="回到顶部" @click="jump(-1)"><ChevronsUp /></button>
          <button title="上一条提问" @click="step(-1)"><ChevronUp /></button>
          <button title="对话目录" :aria-expanded="directory" @click="directory = !directory"><ListTree /></button>
          <button title="下一条提问" @click="step(1)"><ChevronDown /></button>
          <button title="跳到底部" @click="jump(questions.length)"><ChevronsDown /></button>
        </div>
        <div v-if="directory" class="directory scroll">
          <strong>对话目录</strong>
          <button v-for="(question, i) in questions" :key="i" class="cut" @click="jump(i)">{{ i + 1 }}. {{ question }}</button>
        </div>
      </nav>
      <button class="float-handle" title="移动悬浮框，双击复位" tabindex="-1" @pointerdown.prevent="drag($event)" @dblclick="dock" />
    </section>
  </Teleport>
</template>

<style src="./floatingAssistant.css"></style>
