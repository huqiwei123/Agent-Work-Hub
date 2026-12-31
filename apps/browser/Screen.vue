<script setup lang="ts">
import { useAssistantPage } from '../../packages/sdk/assistantPage'
import { useNavigation } from '../../packages/sdk/navigation'
import { ref, watch } from 'vue'
import { ArrowLeft, ArrowRight, ArrowRightCircle, Bookmark, Eraser, Globe, History, House, KeyRound, LockKeyhole, Plus, RefreshCw, Search, Sparkles, TriangleAlert, X } from 'lucide-vue-next'
import HistoryPage from './HistoryPage.vue'
import { destination, toolbarHeight, type BrowserCommand, type BrowserState } from '../../packages/shared/browser'
import { fail, notify } from '../../packages/sdk/desk'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import DeskStatus from '../../packages/ui/DeskStatus.vue'

const { awh } = window
const state = ref<BrowserState>({ tabs: [], active: 0, url: '', loading: false, back: false, forward: false, canBookmark: false, error: '' })
useAssistantPage(() => ({ view: '当前网页', title: state.value.tabs.find(t => t.id === state.value.active)?.title }))
const address = ref('')
const editing = ref(false)
const query = ref('')
const strip = ref<HTMLElement>()
window.addEventListener('keydown', event => {
  if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'h') {
    event.preventDefault()
    void run('history')
  }
})
watch(() => state.value.active, () => {
  strip.value?.querySelector('.tab:has([aria-selected=true])')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
}, { flush: 'post' })
awh.listen(({ type, payload }) => {
  if (type === 'browser-state') {
    if (state.value.active !== payload.active) {
      editing.value = false
      query.value = ''
    }
    state.value = payload
    if (!editing.value) address.value = payload.url
  }
})

useNavigation(() => state.value.back, () => state.value.forward, step => run(step < 0 ? 'back' : 'forward'),
  () => state.value.position)
async function run(command: BrowserCommand) {
  try {
    await awh.builtin('browse', command)
  } catch (e) { fail(e) }
}
function step(index: number) {
  const tabs = state.value.tabs
  const next = (index + tabs.length) % tabs.length
  strip.value?.querySelectorAll<HTMLButtonElement>('[role=tab]')[next].focus()
  void run({ select: tabs[next].id })
}
function visit(text: string) {
  const url = destination(text)
  if (!url) return notify('请输入 HTTP 或 HTTPS 网址', true)
  if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
  address.value = url
  query.value = ''
  void run({ url })
}
</script>

<template>
  <div class="chrome" :style="{ height: toolbarHeight + 'px' }">
    <nav ref="strip" class="line">
      <GlassTrack class="tabs" role="tablist" aria-label="网页标签">
        <div v-for="(tab, index) in state.tabs" :key="tab.id" class="tab line">
          <button class="line grow" role="tab" :aria-selected="tab.id === state.active" :title="tab.title"
            :tabindex="tab.id === state.active ? 0 : -1" @click="run({ select: tab.id })"
            @keydown.left.prevent="step(index - 1)" @keydown.right.prevent="step(index + 1)">
            <Globe /><span class="cut">{{ tab.title }}</span>
          </button>
          <button class="icon-btn small" :aria-label="'关闭标签页 ' + tab.title" @click="run({ close: tab.id })"><X /></button>
        </div>
      </GlassTrack>
      <button class="icon-btn" title="新建标签页" @click="run('new')"><Plus /></button>
    </nav>
    <header class="line">
      <GlassTrack actions class="toggle-set">
        <button class="icon-btn" title="后退" :disabled="!state.back" @click="run('back')"><ArrowLeft /></button>
        <button class="icon-btn" title="前进" :disabled="!state.forward" @click="run('forward')"><ArrowRight /></button>
      </GlassTrack>
      <button class="icon-btn" :title="state.loading ? '停止' : '刷新'" :disabled="!state.url"
        @click="run(state.loading ? 'stop' : 'reload')"><X v-if="state.loading" /><RefreshCw v-else /></button>
      <button class="icon-btn" title="主页" @click="run('home')"><House /></button>
      <form class="line grow bar" @submit.prevent="visit(address)">
        <Search v-if="!state.url || editing || state.loading" />
        <TriangleAlert v-else-if="state.error" class="warn" />
        <LockKeyhole v-else-if="state.url.startsWith('https:')" class="accent" />
        <span v-else class="line warn tight"><TriangleAlert />不安全</span>
        <input v-model="address" aria-label="地址栏" placeholder="搜索或输入网址" autocomplete="off" spellcheck="false"
          dir="ltr" @focus="editing = true; ($event.target as HTMLInputElement).select()"
          @blur="editing = false; address = state.url" @keydown.esc="($event.target as HTMLInputElement).blur()" />
        <button type="button" class="icon-btn small" title="收藏当前网页" :disabled="!state.canBookmark" @click="run('bookmark')"><Bookmark /></button>
      </form>
      <button class="icon-btn accent" data-assistant-entry title="浏览器助手" :disabled="!state.canBookmark" @click="run('assistant')"><Sparkles /></button>
      <button class="icon-btn" title="历史记录" aria-keyshortcuts="Control+H" :aria-pressed="!!state.history"
        @click="run('history')"><History /></button>
      <button class="icon-btn" title="打开密码箱" @click="awh.request('open-vault')"><KeyRound /></button>
      <button class="icon-btn" title="清除浏览数据" @click="run('clear')"><Eraser /></button>
    </header>
  </div>
  <HistoryPage v-if="state.history" :visits="state.history" @run="run" />
  <main v-else-if="!state.url" class="home">
    <div class="compass" aria-hidden="true"><i /></div>
    <h1>浏览器</h1>
    <form class="line bar" @submit.prevent="visit(query)">
      <Search />
      <input v-model="query" aria-label="搜索或输入网址" placeholder="输入网址，或使用必应搜索" autocomplete="off" />
      <button class="icon-btn" title="访问" :disabled="!query.trim()"><ArrowRightCircle /></button>
    </form>
  </main>
  <main v-else-if="state.error" class="blank-slate">
    <TriangleAlert /><h2>无法打开此网页</h2>
    <p>{{ state.error }}</p>
    <button class="action" @click="visit(state.url)">重试</button>
  </main>
  <DeskStatus />
</template>

<style>
:root[data-desk=browser] { --accent: #146acb; --bright: #7dc8ff }
#app { display: flex; flex-direction: column }
.chrome { flex: none; padding: 7px 14px 0; background: var(--chrome); border-bottom: 1px solid var(--border) }
nav.line { height: 38px; gap: 5px }
.tabs { --glass-radius: 10px; gap: 3px; padding: 3px; overflow-x: auto; scroll-padding-inline: 3px; scrollbar-width: none }
.tab.line { flex: 0 1 198px; width: 198px; min-width: 112px; padding: 0 4px 0 11px; gap: 3px;
  border-radius: 10px; font-size: 13px; color: var(--muted) }
.tab:has([aria-selected=true]) { color: var(--ink); font-weight: 550 }
.tab:hover { background: var(--hair) }
.tab [role=tab] { height: 32px; gap: 7px }
.tab [role=tab] .lucide { width: 15px; color: var(--blue) }
.tab .icon-btn.small { width: 23px; min-height: 23px }
.tab .small .lucide { width: 13px }
header.line { height: 52px; gap: 5px }
.bar {
  margin-inline: 6px; padding: 0 12px; height: 36px; border: 1px solid var(--border); background: var(--paper);
  border-radius: 12px; color: var(--muted); font-size: 12px; white-space: nowrap; box-shadow: var(--shadow);
}
.bar:focus-within { border-color: var(--blue); box-shadow: 0 0 0 3px var(--tint) }
/* Keep the rounding on .bar. Rounded corners clip the caret in a flush input. */
.bar input:not([type]) { padding: 0; border: none; border-radius: 0; background: transparent; box-shadow: none; flex: 1 }
.home {
  position: relative; display: grid; flex: 1; justify-items: center; align-content: center; padding-bottom: 10vh;
  background: radial-gradient(ellipse at 80% 95%, light-dark(#afe9fd66, #06557633), transparent 54%),
    radial-gradient(ellipse at 20% 0, light-dark(#cbd8ff77, #354ca636), transparent 60%), var(--ground);
}
.home h1 { margin: 20px 0 30px; letter-spacing: 2px; font-size: 26px }
.home .bar { width: min(82%, 570px); height: 56px; border-radius: 20px; padding: 0 13px 0 20px;
  gap: 14px; box-shadow: 0 10px 32px #17378712, 0 2px 5px #04499609; }
.home .bar:focus-within { box-shadow: 0 10px 40px var(--tint), 0 0 0 3px var(--tint) }
.home input:not([type]) { font-size: 16px }
.home .lucide { width: 21px; height: 21px }
.home button { color: var(--blue) }
.compass {
  display: grid; place-items: center; width: 96px; height: 96px; border-radius: 50%;
  background: linear-gradient(155deg, #65ecff, #158df4 46%, #2737ac);
  box-shadow: inset 0 2px 5px #fff9, inset 0 -5px 7px #12429966, 0 12px 36px #0079fa33;
}
.compass::before { content: ''; width: 83%; height: 83%; border-radius: 50%;
  background: repeating-conic-gradient(white 0 1.5deg, transparent 2deg 9deg); mask: radial-gradient(transparent 60%, black 61%) }
.compass i { position: absolute; height: 78px; width: 22px; transform: rotate(40deg);
  background: conic-gradient(#fff 45deg, #c1efff 45deg 180deg, white 180deg 205deg, #ff704f 205deg 360deg);
  clip-path: polygon(50% 0%, 100% 50%, 50% 100%, 0 50%) }
.desk-toast:popover-open { inset: 6px 0 auto auto; margin-right: 10px }
</style>
