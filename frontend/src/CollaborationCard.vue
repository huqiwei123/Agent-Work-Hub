<script setup lang="ts">
import { computed } from 'vue'
import type { ToolState } from '../../packages/shared/chatActivity'
import { toolsForApp } from '../../packages/shared/planActions'
import { executeProposal, type CollaborationPreview } from './collaborationActions'
import { noteMarkdown } from '../../apps/notebook/noteMarkdown'
import ChatText from './ChatText.vue'
import { useHub } from './store'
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
    await executeProposal(p)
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
          <div v-if="p.namedAppend?.createIfMissing">追加到笔记末尾，找不到同名笔记时新建</div>
          <div v-else-if="action.tool === 'notebook_edit'">{{ action.args.operation === 'insertAfter' ? '在「' + action.args.original + '」后插入' : '追加到笔记末尾' }}</div>
          <ChatText class="body scroll" summary notebook :text="noteMarkdown(String(action.args.title), String(action.args.body))" />
        </template>
        <template v-else>
          <strong>{{ tool && typeof tool !== 'string' ? tool.description : action.tool }}</strong>
          <div v-for="(value, key) in action.args" :key="key">{{ key }}　{{ value }}</div>
        </template>
        <div class="r">
          <button class="btn" :disabled="p.busy" @click="cancel">取消</button>
          <button class="btn primary" :disabled="p.busy" @click="confirm">{{ p.id === 'notebook' ? action.tool === 'notebook_edit' ? '确认写入' : '确认新建笔记' : '确认执行' }}</button>
        </div>
      </div>
    </template>
    <div v-else-if="action.name === 'plan_find_tasks'" class="chatcard preview">
      <b>查询任务</b>
      <div>{{ action.args.date || '全部日期' }} · {{ action.args.keyword || '全部标题' }}</div>
      <div class="r">
        <button class="btn" :disabled="p.busy" @click="cancel">取消</button>
        <button class="btn primary" :disabled="p.busy" @click="confirm">确认查询</button>
      </div>
    </div>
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
