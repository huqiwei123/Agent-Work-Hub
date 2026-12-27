<script setup lang="ts">
import { computed, ref } from 'vue'
import type { AppInfo } from '../../packages/shared/model'
import { toolDefinition, toolsForApp } from '../../packages/shared/planActions'
import I from '../../packages/ui/Icon.vue'
import AssistantBadge from './AssistantBadge.vue'
import ToolDetails from './ToolDetails.vue'

const props = defineProps<{ app: AppInfo }>()
const labels: Record<string, string> = {
  plan_find_tasks: '查询任务',
  plan_create_task: '新建任务',
  plan_create_tasks: '批量新建任务',
  plan_update_task: '修改任务',
  plan_schedule_today: '安排今日日程',
  plan_cancel_task: '取消日程',
  plan_delete_task: '删除任务',
  plan_complete_task: '标记完成',
  plan_reopen_task: '撤销完成',
  routine_create_habit: '新建习惯',
  notebook_create: '新建笔记',
  whiteboard_create: '创建白板',
  xmind_create: '新建思维导图',
}

const tools = computed(() => {
  const app = props.app
  const direct = toolsForApp(app)
  return toolsForApp(app, true).map(tool => {
    const definition = toolDefinition(tool)
    const { name } = definition
    const label = app.builtin && Object.hasOwn(labels, name) ? labels[name] : undefined
    return { name, label, definition, delegatedOnly: !direct.includes(tool) }
  })
})
const selected = ref('')
const current = computed(() => tools.value.find(tool => tool.name === selected.value))
</script>

<template>
  <details v-if="tools.length" class="app-tools">
    <summary class="setting">
      <span>智能体工具</span>
      <span class="flex">
        <AssistantBadge :app="app" />
        <span class="count">{{ tools.length }} 个</span>
        <I name="down" :size="16" />
      </span>
    </summary>
    <dl>
      <div v-for="tool in tools" :key="tool.name">
        <dt>
          <span class="identity">
            <strong v-if="tool.label">{{ tool.label }}</strong>
            <code>{{ tool.name }}</code>
            <span v-if="tool.delegatedOnly" class="scope">仅跨应用协作</span>
          </span>
          <button type="button" aria-haspopup="dialog" :title="'查看' + (tool.label || tool.name) + '详情'"
            @click="selected = tool.name">详情</button>
        </dt>
        <dd>{{ tool.definition.description }}</dd>
      </div>
    </dl>
  </details>
  <div v-else class="setting">
    <span>智能体工具</span>
    <span class="flex">
      <AssistantBadge v-if="app.assistant" :app="app" />
      <span class="count">{{ app.assistant ? '暂无工具' : '未接入智能体' }}</span>
    </span>
  </div>
  <ToolDetails v-if="current" :app="app" :tool="current.definition" :label="current.label"
    :delegated-only="current.delegatedOnly" @close="selected = ''" />
</template>

<style scoped>
summary { cursor: pointer; list-style: none }
summary:hover { color: var(--blue) }
details[open] summary > .flex > svg { transform: rotate(180deg) }
.count, .scope, strong + code { color: var(--secondary); font-size: 13px; font-weight: 400 }
.count, .setting > span:first-child { flex: none }
dl { margin: 0; font-size: 14px; user-select: text; overflow-wrap: anywhere }
dl > div { padding: 14px 0; border-bottom: 1px solid var(--border) }
dt { display: flex; align-items: baseline; justify-content: space-between; gap: 12px }
.identity { display: flex; flex-wrap: wrap; align-items: baseline; min-width: 0; gap: 4px 10px }
dt button { flex: none; margin: -5px 0; padding: 5px 8px; border-radius: 7px; color: var(--blue) }
dt button:hover { background: var(--tint) }
code { font-size: 13px; font-weight: 600 }
.scope { color: var(--blue) }
dd { margin: 5px 0 0; color: var(--secondary); line-height: 1.7; white-space: pre-wrap }
</style>
