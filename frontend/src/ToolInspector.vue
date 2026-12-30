<script setup lang="ts">
import { computed, ref } from 'vue'
import { Copy, FileJson, ShieldCheck } from 'lucide-vue-next'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import type { AppInfo } from '../../packages/shared/model'
import { scopes, type ToolRow } from './assistantTools'
import { descriptions, taskFields } from './toolGuides'
import { parameters } from './toolParameters'
import { useHub } from './store'
import ToolExample from './ToolExample.vue'
import JsonCode from './JsonCode.vue'

const props = defineProps<{ app: AppInfo; tool: ToolRow }>()
const s = useHub()
const tab = ref(0)
const raw = computed(() => JSON.stringify(props.tool.definition, null, 2))
const fields = computed(() => parameters(props.tool.definition.parameters).map(({ name, required, field }) => {
  const id = props.tool.name
  const key = name.split('.').at(-1)!
  const conditional = props.app.builtin && (id === 'notebook_edit' && key === 'original' ||
    id === 'routine_create_habit' && ['intervalDays', 'days', 'quota', 'unit'].includes(key))
  const description = (props.app.builtin && descriptions[id]?.[key]) || field.description ||
    (props.app.id === 'plan' && taskFields[key])
  const info = [description, field.enum && '可选值为 ' + field.enum.join('、') + '。']
  if (!description) {
    if (field.minLength) info.push('最少 ' + field.minLength + ' 个字符。')
    if (field.maxLength) info.push('最多 ' + field.maxLength + ' 个字符。')
    if (field.minItems) info.push('至少 ' + field.minItems + ' 项。')
  }
  return { name, type: field.type, requirement: required ? '必填' : conditional ? '条件必填' : '选填', text: info.filter(Boolean).join(' ') || '—' }
}))
const status = computed(() => !props.tool.effective ? '已停用' : props.tool.approval ? '需用户审批' :
  props.tool.name === 'plan_cancel_task' ? '按最终操作复核' : props.tool.name === 'plan_find_tasks' ? '直接查询' : '自动执行')
async function copy() {
  try {
    await navigator.clipboard.writeText(raw.value)
    s.toast('已复制工具定义')
  } catch { s.toast('请选中文字手动复制') }
}
</script>

<template>
  <section class="inspector">
    <div class="r title">
      <h3>{{ tool.label }}</h3><code v-if="tool.label !== tool.name">{{ tool.name }}</code>
      <span class="sp" /><b class="state"><ShieldCheck :size="15" /> {{ status }}</b>
    </div>
    <p>{{ tool.guide?.[0] ?? tool.definition.description }}</p>
    <GlassTrack class="view-tabs" aria-label="工具详情">
      <button v-for="(title, n) in ['输入参数 ' + fields.length, '调用示例', '执行规则', '原始定义']" :key="title"
        type="button" :aria-pressed="tab === n" @click="tab = n">{{ title }}</button>
    </GlassTrack>
    <div :key="tab" class="details" :class="{ scroll: tab !== 3, preview: tab === 1, source: tab === 3 }">
      <template v-if="tab === 0">
        <table v-if="fields.length">
          <thead><tr><th>参数</th><th>类型</th><th>要求</th><th>说明</th></tr></thead>
          <tbody>
            <tr v-for="item in fields" :key="item.name">
              <td><code>{{ item.name }}</code></td><td>{{ item.type }}</td>
              <td :class="{ blue: item.requirement === '必填', conditional: item.requirement === '条件必填' }">{{ item.requirement }}</td>
              <td>{{ item.text }}</td>
            </tr>
          </tbody>
        </table>
        <p v-else>无需参数</p>
      </template>
      <template v-else-if="tab === 1">
        <ToolExample v-if="tool.guide" :guide="tool.guide" />
        <p v-else>在应用侧栏输入 /{{ tool.name }} 并补充操作内容。此应用未提供调用示例。</p>
      </template>
      <dl v-else-if="tab === 2">
        <dt>所属应用</dt><dd>{{ app.name }} · {{ app.id }} · v{{ app.version }}</dd>
        <dt>实际范围</dt><dd>{{ scopes[tool.effective] }}</dd>
        <dt>执行方式</dt><dd>{{ status }}{{ tool.name === 'plan_cancel_task' ? '。同时检查删除或撤销完成的审批，任一开启即需确认。' : '' }}</dd>
        <dt>执行前提</dt><dd>来源和目标应用有效，权限、版本和参数校验通过。{{ tool.guide?.[4] ?? tool.definition.description }}</dd>
        <dt>关闭审批的影响</dt><dd>{{ tool.guide?.[5] || '将直接交由应用处理，可能更改数据。' }}</dd>
      </dl>
      <template v-else>
        <div class="r source-bar">
          <FileJson :size="16" /><strong>JSON</strong>
          <span>{{ raw.split('\n').length }} 行</span>
          <span class="sp" />
          <button class="r" type="button" @click="copy"><Copy :size="14" />复制定义</button>
        </div>
        <JsonCode :text="raw" numbered />
      </template>
    </div>
  </section>
</template>

<style scoped>
.inspector { display: flex; flex-direction: column; overflow-wrap: anywhere; user-select: text; line-height: 1.65; font-size: 14px }
.details { min-height: 64px }
.title { gap: 10px; flex-wrap: wrap }
h3 { font-size: 18px; margin: 0 }
code { font-size: 12.5px }
.title code, p, dt, thead, td:nth-child(2), td:nth-child(3):not(.blue, .conditional) { color: var(--secondary) }
.state { font-size: 13px; color: light-dark(#08765e, #71dfbb) }
p { margin: 6px 0 10px }
.view-tabs { width: fit-content; max-width: 100%; padding: 3px; border-radius: 11px; background: color-mix(in srgb, var(--muted) 12%, transparent); box-shadow: inset 0 1px 4px #20365a20 }
.view-tabs button { padding: 7px clamp(6px, 1vw, 17px); font-size: 13px; color: var(--secondary) }
.view-tabs button[aria-pressed=true] { color: var(--blue); font-weight: 600 }
table { width: 100%; text-align: left; border-collapse: collapse; font-size: 13px; margin-top: 6px }
th, td { padding: clamp(4px, .58vh, 8px) 5px; vertical-align: top }
th { font-size: 12px; font-weight: 400 }
td { border-top: 1px solid var(--border); padding-block: min(.95vh, 12px) }
td:first-child { width: 22%; font-weight: 600 }
td:nth-child(2), td:nth-child(3) { white-space: nowrap; width: 13%; font-size: 12px }
.conditional { color: light-dark(#904600, #ffbf70) }
dl { display: grid; grid-template-columns: 105px 1fr; gap: 14px }
dd { margin: 0 }
.preview { flex: 1; container-type: size }
.source {
  flex: 1; display: flex; flex-direction: column; overflow: clip; margin-top: clamp(8px, 1.6vh, 18px);
  background: light-dark(#fbfcffe6, #101a2bbf); border: 1px solid var(--border); border-radius: 12px;
}
.source-bar {
  flex: none; gap: 8px; height: clamp(34px, 4vh, 44px); padding: 0 15px;
  background: color-mix(in srgb, var(--muted) 9%, transparent); border-bottom: 1px solid var(--border);
  font-size: 12px; color: var(--secondary); user-select: none;
}
.source-bar strong { font: 600 12px ui-monospace, monospace; letter-spacing: .04em }
.source-bar button { gap: 6px; padding: 4px 6px; margin-right: -6px; border-radius: 6px; color: light-dark(#2757b4, #adc9ff) }
.source-bar button:hover { background: var(--tint) }
@media (max-height: 900px) {
  .inspector { line-height: 1.5 }
  .view-tabs button { padding-block: 5px }
  p { margin: 4px 0 7px }
  th, td { padding-block: 4px }
}
</style>
