<script setup lang="ts">
import { assistantEnabled } from '../../packages/shared/assistantPolicy'
import { computed, nextTick, onUnmounted, reactive, shallowReactive, shallowRef, watch } from 'vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import I from '../../packages/ui/Icon.vue'
import { useAgent } from './agent'
import { isFeed } from '../../packages/shared/feed'
import type { NotebookAnnotations, NotebookOutline, ReaderNotes } from '../../packages/shared/creative'
import type { Pomodoro } from '../../packages/shared/widgets'
import FeedSidebar from './FeedSidebar.vue'
import PlanBacklog from './PlanBacklog.vue'
import ReaderAnnotations from './ReaderAnnotations.vue'
import NoteOutline from './NoteOutline.vue'
import NoteAnnotations from './NoteAnnotations.vue'
import PomodoroConfig from './PomodoroConfig.vue'
import Assistant from './Assistant.vue'
import AssistantBadge from './AssistantBadge.vue'
import { useHub } from './store'

const s = useHub()
const agent = useAgent()
const app = computed(() => s.activeApp)
const timers = shallowReactive<Record<string, Pomodoro>>({})
const notes = shallowRef<ReaderNotes>()
const outline = shallowRef<NotebookOutline>()
const annotations = shallowRef<NotebookAnnotations>()
watch(() => s.tabs.includes('notebook'), open => {
  if (!open) {
    outline.value = undefined
    annotations.value = undefined
  }
})
watch(() => s.tabs.includes('reader'), open => { if (!open) notes.value = undefined })
onUnmounted(window.desktop.listen(({ type, payload }) => {
  if (type === 'countdown' && payload.state.pomodoro) timers[payload.hash] = payload.state.pomodoro
  if (type === 'action' && payload.id === 'notebook' && s.find('notebook')?.builtin) {
    if (payload.type === 'notebook-outline') outline.value = payload.data ?? undefined
    if (payload.type === 'notebook-annotations') annotations.value = payload.data ?? undefined
    if (payload.type === 'notebook-show-annotations' && s.active === 'notebook' && payload.data.noteId === annotations.value?.noteId) {
      selected.notebook = 'annotations'
      s.rightOpen = true
      nextTick(() => document.getElementById('annotation-' + payload.data.id)?.scrollIntoView({ block: 'nearest' }))
    }
  }
  if (type !== 'action' || payload.id !== 'reader' || !s.find('reader')?.builtin) return
  if (payload.type === 'reader-notes') notes.value = payload.data ?? undefined
  if (payload.type === 'reader-show-notes' && s.active === 'reader' && payload.data.articleId === notes.value?.articleId) {
    selected.reader = 'notes'
    s.rightOpen = true
    if (payload.data.id) nextTick(() => document.getElementById('reader-note-' + payload.data.id)?.scrollIntoView({ block: 'nearest' }))
  }
}))
const labels = {
  profile: '博主资料',
  backlog: '待安排',
  notes: '标注',
  outline: '大纲',
  annotations: '批注',
  pomodoro: '配置',
}
type Tab = keyof typeof labels | 'assistant'
const tabs = computed<Tab[]>(() => {
  const result: Tab[] = []
  if (isFeed(app.value)) result.push('profile')
  else if (s.active === 'plan' && app.value?.builtin) result.push('backlog')
  else if (s.active === 'reader' && app.value?.builtin) result.push('notes')
  else if (s.active === 'notebook' && app.value?.builtin) result.push('outline', 'annotations')
  else if (app.value && timers[app.value.hash]) result.push('pomodoro')
  if (assistantEnabled(app.value)) result.push('assistant')
  return result
})
defineExpose({ hasTabs: computed(() => tabs.value.length > 0), toggle })
const selected = reactive<Record<string, Tab>>({})
function toggle() {
  if (s.floatingAssistant) selected[s.active] = 'assistant'
  s.rightOpen = !s.rightOpen
}
const current = computed(() => tabs.value.includes(selected[s.active]) ? selected[s.active] : tabs.value[0])

const drawer = shallowRef<HTMLElement>()
const widthKey = computed(() => s.pair ? 'awh:splitSidebarWidth' : 'awh:rightSidebarWidth:' + s.active)
const preferred = shallowRef(0)
const actual = shallowRef(342)
const available = shallowRef(window.innerWidth)
const minimum = computed(() => {
  if (current.value !== 'assistant' || isFeed(app.value)) return 320
  // The regular composer also has a usage meter and a file button.
  return agent.reader ? 408 : 480
})
const maximum = computed(() => Math.max(minimum.value, Math.min(640, Math.floor(available.value / 2))))
watch(widthKey, key => {
  const oldOutline = !s.pair && s.active === 'notebook' ? localStorage.getItem('awh:outlineWidth') : null
  preferred.value = Number(localStorage.getItem(key) ?? oldOutline ?? localStorage.getItem('awh:rightSidebarWidth')) || 0
}, { immediate: true })
watch(drawer, (el, _, cleanup) => {
  if (!el) return
  const work = el.parentElement!
  const observer = new ResizeObserver(() => {
    available.value = work.clientWidth
    if (el.offsetWidth) actual.value = el.offsetWidth
  })
  observer.observe(work)
  observer.observe(el)
  cleanup(() => observer.disconnect())
})
function clampWidth(value: number) {
  return Math.min(maximum.value, Math.max(minimum.value, Math.round(value)))
}
function saveWidth(value?: number) {
  preferred.value = value === undefined ? 0 : clampWidth(value)
  // Persist an explicit reset so a legacy width can't take effect again.
  localStorage.setItem(widthKey.value, String(preferred.value))
}
function startResize(event: PointerEvent) {
  const handle = event.currentTarget as HTMLElement
  const original = preferred.value
  const start = drawer.value!.offsetWidth + event.clientX
  handle.setPointerCapture(event.pointerId)
  handle.onpointermove = e => { preferred.value = clampWidth(start - e.clientX) }
  handle.onlostpointercapture = () => {
    handle.onpointermove = null
    handle.onlostpointercapture = null
    if (preferred.value !== original) saveWidth(preferred.value)
  }
}

const splitAgents = computed(() => {
  if (!s.pair) return
  const [first, second] = s.pair.ids.map(id => s.find(id))
  if (first && second && assistantEnabled(first) && assistantEnabled(second)) return [first, second]
})
function selectAgent(id: string) {
  if (id === s.active) return
  s.navigate(id)
  selected[id] = 'assistant'
  s.rightOpen = true
}
watch(() => s.token, () => { if (app.value) selected[s.active] = 'assistant' })
watch(() => s.feed.panel, tab => {
  if (tab && isFeed(app.value)) {
    selected[s.active] = tab
    s.feed.panel = undefined
  }
})

function moveTab(event: KeyboardEvent) {
  const index = tabs.value.indexOf(current.value)
  const count = tabs.value.length
  const target = {
    ArrowLeft: (index + count - 1) % count,
    ArrowRight: (index + 1) % count,
    Home: 0,
    End: count - 1,
  }[event.key]
  if (target === undefined) return
  event.preventDefault()
  selected[s.active] = tabs.value[target]
  document.getElementById('right-tab-' + selected[s.active])?.focus()
}
</script>

<template>
  <aside
    v-if="app && tabs.length"
    v-show="s.rightOpen"
    ref="drawer"
    id="right-sidebar"
    class="drawer"
    aria-label="右侧栏"
    :style="{ width: preferred ? clampWidth(preferred) + 'px' : undefined, minWidth: minimum + 'px', maxWidth: maximum + 'px' }"
  >
    <div
      class="resize"
      role="separator"
      tabindex="0"
      aria-label="调整右侧栏宽度"
      aria-orientation="vertical"
      :aria-valuemin="minimum"
      :aria-valuemax="maximum"
      :aria-valuenow="actual"
      title="拖动调整宽度，双击恢复默认宽度"
      @pointerdown.left.prevent="startResize"
      @dblclick="saveWidth()"
      @keydown.left.prevent="saveWidth(actual + 16)"
      @keydown.right.prevent="saveWidth(actual - 16)"
      @keydown.home.prevent="saveWidth(minimum)"
      @keydown.end.prevent="saveWidth(maximum)"
    ></div>
    <div class="drawerhead r">
      <GlassTrack v-if="s.rightOpen" class="tools segments" role="tablist" aria-label="侧栏功能" @keydown="moveTab">
        <button
          v-for="tab in tabs"
          :id="'right-tab-' + tab"
          :key="tab"
          role="tab"
          :aria-selected="current === tab"
          :aria-controls="'right-panel-' + tab"
          :tabindex="current === tab ? 0 : -1"
          @click="selected[s.active] = tab"
        >
          <AssistantBadge v-if="tab === 'assistant'" :app="app" :size="18" />
          <template v-else>
            <I v-if="tab === 'notes' || tab === 'annotations'" name="edit" :size="16" />
            <I v-if="tab === 'outline'" name="list" :size="16" />
            <I v-if="tab === 'pomodoro'" name="settings" :size="16" />
            {{ labels[tab] }}
          </template>
        </button>
      </GlassTrack>
    </div>
    <GlassTrack
      v-if="s.rightOpen && current === 'assistant' && splitAgents"
      class="split-agents segments"
      aria-label="选择分屏智能体"
    >
      <button
        v-for="item in splitAgents"
        :key="item.id"
        :aria-pressed="s.active === item.id"
        @click="selectAgent(item.id)"
      >
        <AssistantBadge :app="item" :size="18" />
      </button>
    </GlassTrack>
    <div
      v-for="tab in tabs"
      v-show="current === tab"
      :id="'right-panel-' + tab"
      :key="tab === 'notes' ? 'notes-' + notes?.articleId : tab"
      role="tabpanel"
      :aria-labelledby="'right-tab-' + tab"
      :class="tab === 'assistant' ? 'conversation' : 'content scroll'"
    >
      <template v-if="s.rightOpen && current === tab">
        <FeedSidebar v-if="isFeed(app)" :tab="tab" />
        <PlanBacklog v-else-if="tab === 'backlog'" />
        <ReaderAnnotations v-else-if="tab === 'notes'" :notes="notes" />
        <NoteOutline v-else-if="tab === 'outline'" :key="outline?.noteId" :outline="outline" />
        <NoteAnnotations v-else-if="tab === 'annotations'" :key="annotations?.noteId" :annotations="annotations" />
        <PomodoroConfig v-else-if="tab === 'pomodoro'" :key="app.hash" :id="app.id" :settings="timers[app.hash]" />
        <Assistant v-else-if="tab === 'assistant' && agent.loaded" :key="app.id" compact />
      </template>
    </div>
  </aside>
</template>

<style scoped>
.drawer { position: relative }
.resize {
  position: absolute;
  inset: 0 auto 0 -1px;
  z-index: 1;
  width: 7px;
  cursor: col-resize;
  touch-action: none;
  user-select: none;
}
.resize:is(:hover, :active, :focus-visible) {
  box-shadow: inset 2px 0 var(--blue);
}
.tools:has(#right-tab-outline) { flex-wrap: nowrap }
.tools:has(#right-tab-outline) > button { padding-inline: 9px }
#right-panel-outline, #right-panel-annotations { flex: 1; min-height: 0 }
.split-agents {
  flex: none;
  margin: 10px 16px 0;
  padding: 3px;
  border-radius: 14px;
  background: color-mix(in srgb, var(--secondary) 9%, transparent);
}
.split-agents > button {
  display: flex;
  flex: 1 1 0;
  min-width: 0;
  align-items: center;
  justify-content: center;
  gap: 7px;
  font-size: 13px;
}
.tools > button {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  max-width: 100%;
  flex-shrink: 1;
  gap: 5px;
  color: var(--secondary);
  font-size: 13px;
}
.tools > button[aria-selected='true'] {
  color: var(--blue);
  font-weight: 600;
}
#right-panel-backlog {
  flex: 1;
  min-height: 0;
}
.conversation {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.content {
  padding: 12px;
}
</style>
