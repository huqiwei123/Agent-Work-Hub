<script setup lang="ts">
import { computed, onUnmounted, reactive, shallowReactive, watch } from 'vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import I from '../../packages/ui/Icon.vue'
import { useAgent } from './agent'
import { isFeed } from '../../packages/shared/feed'
import type { Pomodoro } from '../../packages/shared/widgets'
import FeedSidebar from './FeedSidebar.vue'
import PlanBacklog from './PlanBacklog.vue'
import PomodoroConfig from './PomodoroConfig.vue'
import Assistant from './Assistant.vue'
import { useHub } from './store'

const s = useHub()
const agent = useAgent()
const app = computed(() => s.activeApp)
const timers = shallowReactive<Record<string, Pomodoro>>({})
onUnmounted(window.desktop.listen(({ type, payload }) => {
  if (type === 'countdown' && payload.state.pomodoro) timers[payload.hash] = payload.state.pomodoro
}))
const labels = {
  profile: '博主资料',
  backlog: '待安排',
  pomodoro: '配置',
  assistant: 'AI 助手',
}
type Tab = keyof typeof labels
const tabs = computed<Tab[]>(() => {
  const result: Tab[] = []
  if (isFeed(app.value)) result.push('profile')
  else if (s.active === 'plan' && app.value?.builtin) result.push('backlog')
  else if (app.value && timers[app.value.hash]) result.push('pomodoro')
  if (app.value?.assistant) result.push('assistant')
  return result
})
defineExpose({ hasTabs: computed(() => tabs.value.length > 0) })
const selected = reactive<Record<string, Tab>>({})
const current = computed(() => tabs.value.includes(selected[s.active]) ? selected[s.active] : tabs.value[0])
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
          <I v-if="tab === 'pomodoro'" name="settings" :size="16" />
          {{ labels[tab] }}
        </button>
      </GlassTrack>
    </div>
    <div
      v-for="tab in tabs"
      v-show="current === tab"
      :id="'right-panel-' + tab"
      :key="tab"
      role="tabpanel"
      :aria-labelledby="'right-tab-' + tab"
      :class="tab === 'assistant' ? 'conversation' : 'content scroll'"
    >
      <template v-if="s.rightOpen && current === tab">
        <FeedSidebar v-if="isFeed(app)" :tab="tab" />
        <PlanBacklog v-else-if="tab === 'backlog'" />
        <PomodoroConfig v-else-if="tab === 'pomodoro'" :key="app.hash" :id="app.id" :settings="timers[app.hash]" />
        <Assistant v-else-if="tab === 'assistant' && agent.loaded" compact />
      </template>
    </div>
  </aside>
</template>

<style scoped>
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
