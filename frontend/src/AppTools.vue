<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { CalendarClock, FilePenLine, FilePlus2, Info, ShieldAlert, Trash2, Wrench } from 'lucide-vue-next'
import type { AppInfo } from '../../packages/shared/model'
import type { AssistantPolicy, ToolPolicy } from '../../packages/shared/assistantPolicy'
import { assistantName } from '../../packages/shared/collaboration'
import { scopes, toolRows, updateScope, type ToolRow } from './assistantTools'
import ToolDetails from './ToolDetails.vue'

const props = defineProps<{ app: AppInfo; policy: AssistantPolicy; selected?: string; editing?: boolean; busy?: boolean }>()
const emit = defineEmits<{ select: [name: string]; change: [value: AssistantPolicy] }>()
const tools = computed(() => toolRows(props.app, props.policy))
const details = ref<ToolRow>()
const warning = ref<HTMLDialogElement>()
const risk = ref<ToolRow>()
function change(row: ToolRow, patch: Partial<ToolPolicy>) {
  const next = { ...props.policy, tools: { ...props.policy.tools, [row.name]: { scope: row.scope, approval: row.approval, ...patch } } }
  emit('change', patch.scope === undefined ? next : updateScope(props.app, props.policy, JSON.parse(JSON.stringify(next))))
}
async function toggle(row: ToolRow) {
  if (!row.approval) return change(row, { approval: true })
  risk.value = row
  await nextTick()
  warning.value?.showModal()
}
function accept() {
  if (risk.value) change(risk.value, { approval: false })
  warning.value?.close()
}
function symbol(name: string) {
  if (name.includes('delete')) return Trash2
  if (name.includes('create')) return FilePlus2
  if (name.includes('edit') || name.includes('update')) return FilePenLine
  return name.startsWith('plan_') ? CalendarClock : Wrench
}
</script>

<template>
  <div class="policy-table" :class="{ editing }">
    <div class="columns headings"><span>应用工具 {{ tools.length }}</span><span>调用范围</span><span>用户审批</span></div>
    <dl class="scroll">
      <div v-for="row in tools" :key="row.name" :class="{ selected: row.name === selected }">
        <dt class="columns">
          <button type="button" class="identity" :aria-pressed="editing ? undefined : selected === row.name"
            :aria-label="editing ? row.label + '详情' : undefined" :title="editing ? row.definition.description : undefined"
            @click="editing ? details = row : emit('select', row.name)">
            <component :is="symbol(row.name)" :size="16" />
            <b v-if="row.label !== row.name">{{ row.label }}</b>
            <code>{{ row.name }}</code>
            <Info v-if="editing" :size="14" class="muted" />
          </button>
          <select v-if="editing" :aria-label="row.label + '调用范围'" :value="row.scope"
            @change="change(row, { scope: Number(($event.target as HTMLSelectElement).value) as ToolPolicy['scope'] })">
            <option v-for="(label, n) in scopes.slice(0, row.max + 1)" :key="n" :value="n">{{ label }}</option>
          </select>
          <button v-else class="scope" type="button" @click="emit('select', row.name)">{{ scopes[row.effective] }}</button>
          <button class="approval" type="button" role="switch" :aria-label="row.label + '用户审批'"
            :aria-checked="row.approval" :disabled="busy || !row.scope" @click="toggle(row)">
            {{ row.approval ? '开启' : '关闭' }}<i />
          </button>
        </dt>
      </div>
    </dl>
    <p v-if="policy.enabled && tools.some(row => row.name === 'plan_cancel_task' && row.effective < Math.min(row.scope, policy.invitations ? 2 : 1))">
      取消日程受「删除任务」和「撤销完成」的共同范围限制。
    </p>
    <ToolDetails v-if="details" :app="app" :tool="details.definition" :label="details.label === details.name ? undefined : details.label"
      :scope="scopes[details.effective]" @close="details = undefined" />
    <dialog ref="warning" class="risk" aria-labelledby="risk-title" @keydown.stop @close="risk = undefined">
      <template v-if="risk">
        <h2 id="risk-title"><ShieldAlert :size="22" />关闭「{{ risk.label }}」的用户审批？</h2>
        <p>{{ assistantName(app) }} · {{ app.name }} · {{ risk.name }}</p>
        <p>关闭后，{{ risk.scope === 2 ? '在本应用和允许的跨应用协作中' : '在本应用中' }}，通过校验的调用将直接执行，不再逐次询问。</p>
        <p>{{ risk.guide?.[5] || '此工具可能更改应用数据，请先核对工具定义及应用来源。' }}</p>
        <small>仅影响之后的新请求。正在等待审批的草稿不会自动执行。</small>
        <div class="actions">
          <button type="button" class="btn" autofocus @click="warning?.close()">保留审批</button>
          <button type="button" class="btn primary" @click="accept">确认关闭审批</button>
        </div>
      </template>
    </dialog>
  </div>
</template>

<style scoped>
.policy-table { font-size: 13px; container-type: inline-size }
.columns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(108px, 23%) 96px; align-items: center; padding: 0 12px; gap: 8px }
.headings { color: var(--secondary); font-size: 12px; padding-block: 14px 6px }
.headings span:last-child { text-align: right }
dl { margin: 0 }
.policy-table:not(.editing) { display: flex; flex-direction: column; min-height: 0 }
.policy-table:not(.editing) .headings { padding-block: 10px 5px }
.policy-table:not(.editing) dl { display: flex; flex-direction: column }
.policy-table:not(.editing) dl > div { flex: 0 1 46px; display: grid }
.policy-table:not(.editing) :is(.identity, .approval) { min-height: 25px; padding-block: 2px }
.policy-table:not(.editing) button:focus-visible { outline-offset: -2px; border-radius: 8px }
dl > div { border-radius: 11px; border: 1px solid transparent }
dl > div:hover { background: var(--tint) }
dl > .selected { color: light-dark(var(--blue), #adc9ff); background: var(--tint); border-color: color-mix(in srgb, var(--blue) 25%, transparent) }
.identity, .approval { display: flex; gap: 8px; align-items: center; min-height: 44px; min-width: 0; text-align: left }
.identity { flex-wrap: wrap; row-gap: 0; padding-block: 6px }
code { font-size: 12px; overflow-wrap: anywhere }
code, .scope, small { color: var(--secondary) }
.scope { height: 100%; text-align: left }
.approval { justify-content: flex-end; color: var(--ink, var(--secondary)) }
.approval i { width: 36px; padding: 3px; background: #97a4b8; border-radius: 20px; box-shadow: inset 0 1px 3px #10265838 }
.approval i::before { content: ''; display: block; background: white; width: 15px; height: 15px; border-radius: 50%; box-shadow: 0 1px 4px #13244540 }
.approval[aria-checked=true] i { background: var(--blue) }
.approval[aria-checked=true] i::before { transform: translateX(15px) }
.editing dl > div { border-bottom-color: var(--border); border-radius: 0 }
.editing select { width: 100%; min-width: 0; max-width: none; padding: 6px; font-size: 13px }
.risk { width: min(460px, 90vw); padding: 26px; overflow-wrap: anywhere; line-height: 1.7 }
.risk h2 { display: flex; align-items: center; gap: 8px; font-size: 18px; margin: 0 }
.risk p { margin: 12px 0; font-size: 14px }
.risk small { font-size: 13px }
.risk svg { color: #dc7519 }
.actions { display: flex; gap: 10px; justify-content: flex-end; margin-top: 24px }
.risk .primary { background: #c33836; border-color: transparent; color: white }
@container (max-width: 520px) {
  .columns { grid-template-columns: minmax(0, 1fr) 110px 82px; padding-inline: 4px; gap: 4px }
  .editing .identity code { flex-basis: 100% }
  .policy-table:not(.editing) .identity { gap: 5px }
}
</style>
