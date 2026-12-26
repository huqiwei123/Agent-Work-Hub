<script setup lang="ts">
import { computed, nextTick, onUnmounted, reactive, shallowReactive, shallowRef, watch } from 'vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import I from '../../packages/ui/Icon.vue'
import { useAgent } from './agent'
import { isFeed } from '../../packages/shared/feed'
import type { ReaderNotes } from '../../packages/shared/creative'
import type { Pomodoro } from '../../packages/shared/widgets'
import FeedSidebar from './FeedSidebar.vue'
import PlanBacklog from './PlanBacklog.vue'
import ReaderAnnotations from './ReaderAnnotations.vue'
import PomodoroConfig from './PomodoroConfig.vue'
import Assistant from './Assistant.vue'
import { icon, useHub } from './store'

const s = useHub()
const agent = useAgent()
const app = computed(() => s.activeApp)
const timers = shallowReactive<Record<string, Pomodoro>>({})
const notes = shallowRef<ReaderNotes>()
watch(() => s.tabs.includes('reader'), open => { if (!open) notes.value = undefined })
onUnmounted(window.desktop.listen(({ type, payload }) => {
  if (type === 'countdown' && payload.state.pomodoro) timers[payload.hash] = payload.state.pomodoro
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
  pomodoro: '配置',
  assistant: 'AI 助手',
}
type Tab = keyof typeof labels
const tabs = computed<Tab[]>(() => {
  const result: Tab[] = []
  if (isFeed(app.value)) result.push('profile')
  else if (s.active === 'plan' && app.value?.builtin) result.push('backlog')
  else if (s.active === 'reader' && app.value?.builtin) result.push('notes')
  else if (app.value && timers[app.value.hash]) result.push('pomodoro')
  if (app.value?.assistant) result.push('assistant')
  return result
})
defineExpose({ hasTabs: computed(() => tabs.value.length > 0) })
const selected = reactive<Record<string, Tab>>({})
const current = computed(() => tabs.value.includes(selected[s.active]) ? selected[s.active] : tabs.value[0])
const splitAgents = computed(() => {
  const ids = s.pair?.ids
  return ids?.every(id => s.find(id)?.assistant) ? ids : undefined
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
  <aside v-if="app && tabs.length" v-show="s.rightOpen" id="right-sidebar" class="drawer" aria-label="右侧栏">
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
          <I v-if="tab === 'assistant'" name="spark" :size="16" />
          <I v-if="tab === 'notes'" name="edit" :size="16" />
          <I v-if="tab === 'pomodoro'" name="settings" :size="16" />
          <template v-if="tab === 'assistant' && agent.tools.some(t => typeof t !== 'string' && t.preview === 'mindmap')">{{ app.name }} 智能体</template>
          <template v-else>{{ tab === 'assistant' && app.builtin && app.id === 'reader' ? '阅读助手' : labels[tab] }}</template>
        </button>
      </GlassTrack>
    </div>
    <GlassTrack
      v-if="s.rightOpen && current === 'assistant' && splitAgents"
      class="split-agents segments"
      aria-label="选择分屏智能体"
    >
      <button
        v-for="id in splitAgents"
        :key="id"
        :aria-pressed="s.active === id"
        :title="s.find(id)?.name + '智能体'"
        @click="selectAgent(id)"
      >
        <img class="app-icon" :src="icon(id)" width="18" alt="" />
        <span class="cut">{{ s.find(id)?.name }}</span>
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
        <PomodoroConfig v-else-if="tab === 'pomodoro'" :key="app.hash" :id="app.id" :settings="timers[app.hash]" />
        <Assistant v-else-if="tab === 'assistant' && agent.loaded" :key="app.id" compact />
      </template>
    </div>
  </aside>
</template>

<style scoped>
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
