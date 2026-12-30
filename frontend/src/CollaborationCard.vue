<script lang="ts">
import type { CollaborationDraft } from '../../packages/shared/collaboration'
import type { Item } from '../../packages/shared/model'
import { findTasks, proposeChange, toolsForApp, type TaskChange } from '../../packages/shared/planActions'

export type CollaborationPreview = CollaborationDraft & {
  change?: TaskChange
  schedule?: { hash: string; day: string; before: Item[]; draft: Item[] }
  busy?: boolean
  result?: string
}
</script>

<script setup lang="ts">
import { computed } from 'vue'
import type { ToolState } from '../../packages/shared/chatActivity'
import { schedule } from '../../packages/shared/schedule'
import { habitArgs, habitFromArgs } from '../../packages/shared/routineDraft'
import { boardFromArgs } from '../../apps/whiteboard/draft'
import { noteMarkdown } from '../../apps/notebook/noteMarkdown'
import ChatText from './ChatText.vue'
import { call, useHub } from './store'
import { errorText } from './agent'
import AssistantBadge from './AssistantBadge.vue'
import BoardProposal from './BoardProposal.vue'
import MapProposal from './MapProposal.vue'
import RoutineProposal from './RoutineProposal.vue'
import TaskProposal from './TaskProposal.vue'

const props = defineProps<{ proposal: CollaborationPreview }>()
const emit = defineEmits<{ state: [value: ToolState] }>()
const s = useHub()
const p = props.proposal
const app = computed(() => s.find(p.id))
const action = p.action
const tool = 'tool' in action && app.value ? toolsForApp(app.value, true)
  .find(t => typeof t !== 'string' && t.name === action.tool) : undefined
function prepare() {
  if (p.result || p.change || p.schedule) return
  if (!app.value?.enabled || app.value.hash !== p.hash) throw Error('目标应用已变化，请重新提问。')
  if ('tool' in action) {
    if (!tool) throw Error('目标应用工具已不可用。')
    if (p.id === 'whiteboard') boardFromArgs(action.args)
    if (p.id === 'routine') action.args = habitArgs(habitFromArgs(action.args))
  } else if (action.name === 'plan_find_tasks') p.result = findTasks(s.items.plan, action.args).text
  else if (action.name === 'plan_schedule_today') {
    const draft = schedule(s.tasks, s.today, new Date(), s.habits)
    if (!draft.length) p.result = '今天没有可安排的任务或空闲时间。'
    else p.schedule = { hash: p.hash, day: s.today, before: JSON.parse(JSON.stringify(s.items.plan)), draft }
  } else p.change = proposeChange(s.items.plan, action, p.hash)
}
if (!p.result) {
  try {
    prepare()
    if (p.result) emit('state', 'done')
  } catch (e) {
    p.result = errorText(e)
    emit('state', 'failed')
  }
}
function cancel() {
  if (p.busy) return
  p.result = '已取消，未执行操作。'
  emit('state', 'cancelled')
}
async function confirm() {
  if (p.busy || p.result) return
  p.busy = true
  emit('state', 'running')
  try {
    const data = JSON.parse(JSON.stringify(p.change ?? p.schedule ?? action))
    const result = await call('confirmCollaboration', s.active, p.ticket, data)
    if (p.change || p.schedule) {
      s.items.plan = result
      p.result = '已更新工作规划。'
    } else p.result = result
    emit('state', 'done')
  } catch (e) {
    p.result = errorText(e)
    emit('state', 'failed')
  } finally {
    p.busy = false
  }
}
</script>

<template>
  <section class="collaboration">
    <AssistantBadge v-if="app" :app="app" />
    <div v-if="p.result" class="result">{{ p.result }}</div>
    <TaskProposal v-else-if="p.change" :change="p.change" :busy="!!p.busy" @cancel="cancel" @confirm="confirm" />
    <template v-else-if="'tool' in action">
      <BoardProposal v-if="p.id === 'whiteboard'" :args="action.args" :busy="!!p.busy" @cancel="cancel" @confirm="confirm" />
      <RoutineProposal v-else-if="p.id === 'routine'" v-model:args="action.args" :busy="!!p.busy" @cancel="cancel" @confirm="confirm" />
      <MapProposal v-else-if="tool && typeof tool !== 'string' && tool.preview === 'mindmap'"
        v-model:args="action.args" :busy="!!p.busy" @cancel="cancel" @confirm="confirm" />
      <div v-else class="chatcard preview">
        <template v-if="p.id === 'notebook'">
          <strong>{{ action.args.title }}</strong>
          <ChatText class="body scroll" summary notebook :text="noteMarkdown(String(action.args.title), String(action.args.body))" />
        </template>
        <template v-else>
          <strong>{{ tool && typeof tool !== 'string' ? tool.description : action.tool }}</strong>
          <div v-for="(value, key) in action.args" :key="key">{{ key }}　{{ value }}</div>
        </template>
        <div class="r">
          <button class="btn" :disabled="p.busy" @click="cancel">取消</button>
          <button class="btn primary" :disabled="p.busy" @click="confirm">{{ p.id === 'notebook' ? '确认新建笔记' : '确认执行' }}</button>
        </div>
      </div>
    </template>
    <div v-else-if="p.schedule" class="chatcard preview">
      <div v-for="item in p.schedule.draft" :key="item.id">{{ item.time }}　{{ item.title }}</div>
      <div class="r">
        <button class="btn" :disabled="p.busy" @click="cancel">取消</button>
        <button class="btn primary" :disabled="p.busy" @click="confirm">确认排程</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.collaboration { margin-top: 14px; font-size: 14px; overflow-wrap: anywhere }
.preview { padding: 12px; display: grid; gap: 10px }
.preview .r { justify-content: end; gap: 8px }
.preview button { width: auto; margin: 0 }
.result { white-space: pre-wrap; line-height: 1.65 }
.body { max-height: 260px; line-height: 1.65 }
</style>
