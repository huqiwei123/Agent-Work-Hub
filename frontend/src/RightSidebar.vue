<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import I from '../../packages/ui/Icon.vue'
import { isFeed } from '../../packages/shared/feed'
import FeedSidebar from './FeedSidebar.vue'
import Assistant from './Assistant.vue'
import { icon, useHub } from './store'

const s = useHub()
const app = computed(() => s.activeApp)
const labels = {
  profile: '博主资料',
  tasks: '今日待办',
  info: '应用信息',
  assistant: 'AI 助手',
}
type Tab = keyof typeof labels
const tabs = computed<Tab[]>(() => {
  if (isFeed(app.value)) return ['profile', 'info', 'assistant']
  if (s.active === 'plan' && app.value?.builtin) return ['tasks', 'info', 'assistant']
  return ['info', 'assistant']
})
const selected = ref<Tab>()
const assistantTarget = computed(() => {
  if (s.modal === 'assistant') return '#assistant-dialog'
  return app.value && !isFeed(app.value) ? '#right-panel-assistant' : '#assistant-cache'
})
const current = computed(() =>
  selected.value && tabs.value.includes(selected.value) ? selected.value : tabs.value[0]
)
watch(() => s.active, () => (selected.value = undefined))
watch(() => s.feed.panel, tab => {
  if (tab && isFeed(app.value)) {
    selected.value = tab
    s.feed.panel = undefined
  }
})
watch(() => s.token, () => (selected.value = 'assistant'))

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
  selected.value = tabs.value[target]
  document.getElementById('right-tab-' + selected.value)?.focus()
}
</script>

<template>
  <aside v-if="app" v-show="s.rightOpen" id="right-sidebar" class="drawer" aria-label="右侧栏">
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
          @click="selected = tab"
        >
          <I v-if="tab === 'assistant'" name="spark" :size="16" />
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
        <template v-else-if="tab === 'tasks'">
          <button class="item blue" @click="s.edit('plan')"><I name="plus" />新建待办</button>
          <button v-for="task in s.tasks" :key="task.id" class="item" @click="s.edit('plan', task)">
            <time class="muted">{{ task.time || '全天' }}{{ task.end ? '–' + task.end : '' }}</time>
            <span class="cut" :class="{ done: task.done }" :title="task.title">{{ task.title }}</span>
            <I v-if="task.done" name="check" class="blue" :size="16" />
          </button>
          <p v-if="!s.tasks.length" class="empty">今天暂无待办</p>
        </template>
        <div v-else-if="tab === 'info'" class="info">
          <img :src="icon(app.id)" alt="" width="44" />
          <h3>{{ app.name }}</h3>
          <div class="sm">{{ app.builtin ? '官方内置' : '本地应用' }} · v{{ app.version }}</div>
          <p v-if="app.description">{{ app.description }}</p>
          <button class="btn" @click="s.configureApp(app.id)"><I name="settings" :size="16" />应用配置</button>
        </div>
      </template>
    </div>
  </aside>
  <!-- Keep a single conversation alive across the app sidebar and the workspace dialog. -->
  <div v-if="!app || isFeed(app)" id="assistant-cache" hidden></div>
  <Teleport defer :to="assistantTarget">
    <Assistant :visible="s.modal === 'assistant' || (!!app && !isFeed(app) && s.rightOpen && current === 'assistant')" />
  </Teleport>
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
.conversation {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.content {
  padding: 12px;
}
.item {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 44px;
  border-radius: 10px;
  padding: 0 12px;
}
.item:hover {
  background: var(--tint);
}
.item .cut {
  flex: 1;
}
.item time {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.done {
  text-decoration: line-through;
  color: var(--muted);
}
.info {
  padding: 12px;
  overflow-wrap: anywhere;
}
.info h3 {
  margin: 12px 0 4px;
}
.info .btn {
  margin-top: 20px;
}
</style>
