<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { AtSign, ChevronDown, MessageCircle, Search, Settings2, TextQuote } from 'lucide-vue-next'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { assistantName } from '../../packages/shared/collaboration'
import { defaultPolicy } from '../../packages/shared/planActions'
import type { AssistantPolicy } from '../../packages/shared/assistantPolicy'
import { errorText } from './agent'
import { appSource, icon, useHub } from './store'
import { toolRows } from './assistantTools'
import AssistantBadge from './AssistantBadge.vue'
import AppTools from './AppTools.vue'
import ToolInspector from './ToolInspector.vue'
import AssistantPrompt from './AssistantPrompt.vue'
import AssistantSettings from './AssistantSettings.vue'

const s = useHub()
const query = ref('')
const filter = ref(0)
const selected = ref('')
const tool = ref('')
const editor = ref<'prompt' | 'settings'>()
const busy = ref(false)
const error = ref('')
const profile = ref(false)
const list = ref<HTMLElement>()
const all = computed(() => s.loaded.filter(app => app.assistant).map(app => ({
  app, name: assistantName(app), tools: toolRows(app), policy: app.policy ?? defaultPolicy(app),
})).sort((a, b) => Number(!!b.tools.length) - Number(!!a.tools.length)))
const withTools = computed(() => all.value.filter(row => row.tools.length).length)
const search = computed(() => query.value.trim().toLowerCase())
const matches = (text: string) => text.toLowerCase().includes(search.value)
const visible = computed(() => all.value.filter(row =>
  (!filter.value || (filter.value === 1) === !!row.tools.length) &&
  (matches([row.name, row.app.name, row.app.id].join(' ')) || row.tools.some(t => matches(t.name + ' ' + t.label)))))
const current = computed(() => visible.value.find(r => r.app.id === selected.value) ?? visible.value[0])
const active = computed(() => {
  const tools = current.value?.tools ?? []
  return tools.find(row => row.name === tool.value) ?? tools.find(row => matches(row.name + ' ' + row.label)) ?? tools[0]
})
const model = computed(() => {
  const preset = current.value?.policy.model
  if (!preset) return '跟随全局'
  const provider = s.connections.find(c => c.id === preset.connection)
  return provider ? provider.name + ' · ' + (preset.model || '自动选择') : '连接失效，请重新选择'
})
const context: Record<string, string> = {
  notebook: '当前笔记、选区或指定范围的相关笔记', reader: '当前文章和选区',
  pdf: '当前 PDF、页码或选区', browser: '当前网页和本轮引用', 'x-feed': '当前视图及经确认的推文内容',
  plan: '日历视图和选中日期', routine: '当前栏目、日期或选中的习惯',
  whiteboard: '当前白板名称、所选元素数量和类型', xmind: '当前工作表和选中主题',
}
const examples: Record<string, string> = {
  reader: '用三条要点概括这篇文章，并标出作者的主要依据。',
  pdf: '列出这份报告的主要结论，注明对应页码。',
  browser: '对比网页中两种方案的区别，列出各自的适用条件。',
  'x-feed': '总结这组推文的共识和分歧，把观点和事实分开。',
}
watch([search, filter], () => {
  selected.value = ''
  tool.value = ''
})
watch(() => current.value?.app.id, () => {
  profile.value = false
  tool.value = ''
})
watch([() => active.value?.name, profile], async () => {
  await nextTick()
  list.value?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' })
})
async function save(policy: AssistantPolicy) {
  if (busy.value || !current.value) return
  busy.value = true
  error.value = ''
  try {
    await s.saveAssistant(current.value.app, policy)
    editor.value = undefined
    s.toast('已保存智能体设置')
  } catch (e) {
    if (editor.value) error.value = errorText(e)
    else s.fail(e)
  }
  finally { busy.value = false }
}
</script>

<template>
  <section class="manager" aria-label="智能体管理">
    <div class="r toolbar">
      <h1>智能体管理</h1><span class="sp" />
      <label class="r"><Search :size="16" /><input v-model="query" type="search" placeholder="搜索助手、应用或工具" aria-label="搜索助手、应用或工具" /></label>
    </div>
    <div class="columns">
      <div class="directory panel">
        <GlassTrack class="filters" aria-label="筛选助手">
          <button v-for="(label, n) in ['全部 ' + all.length, '有工具 ' + withTools, '仅问答 ' + (all.length - withTools)]"
            :key="n" :aria-pressed="filter === n" @click="filter = n">{{ label }}</button>
        </GlassTrack>
        <GlassTrack class="assistants scroll" aria-label="应用助手">
          <button v-for="row in visible" :key="row.app.id" :aria-pressed="row.app.id === current?.app.id"
            class="r" :disabled="busy" @click="selected = row.app.id">
            <AssistantBadge :app="row.app" :size="37" icon-only />
            <span class="sp">
              <b class="cut">{{ row.name }}</b>
              <small class="cut">{{ row.app.name }}{{ row.app.builtin ? '' : ' · ' + row.app.id }}</small>
            </span>
            <span class="tool-count">{{ !row.policy.enabled ? '已停用' : row.tools.length ? row.tools.length + ' 个工具' : '仅问答' }}</span>
          </button>
        </GlassTrack>
      </div>
      <div v-if="current" class="content">
        <div class="panel summary" :key="current.app.id">
          <div class="r identity">
            <AssistantBadge :app="current.app" :size="48" icon-only />
            <div class="sp">
              <div class="r heading"><h2>{{ current.name }}</h2>
                <small :class="{ on: current.policy.enabled }">● {{ current.policy.enabled ? '已启用' : '已停用' }}</small>
              </div>
              <div class="r meta">
                <img :src="icon(current.app.id)" width="17" alt="" /> {{ current.app.name }} <span>· {{ appSource(current.app) }}</span>
                <button class="blue" :aria-expanded="profile" @click="profile = !profile">助手资料 <ChevronDown :size="13" /></button>
              </div>
            </div>
            <button class="btn" :disabled="busy" @click="error = ''; editor = 'prompt'"><TextQuote :size="17" />系统提示词</button>
            <button class="btn primary" :disabled="busy" aria-haspopup="dialog" @click="error = ''; editor = 'settings'"><Settings2 :size="17" />配置</button>
          </div>
          <dl v-if="profile">
            <dt>新对话模型</dt><dd>{{ model }}</dd>
            <dt>应用内资料</dt><dd>{{ current.app.builtin && context[current.app.id] || '仅本轮提供的内容' }}</dd>
            <dt>系统提示词</dt><dd>{{ current.policy.prompt ? '自定义' : '应用默认' }}{{ current.app.promptChanged ? ' · 默认文本已更新' : '' }}</dd>
            <dt>协作邀请</dt><dd>{{ current.policy.enabled && current.policy.invitations ? '允许其他应用 @ 此助手' : '暂不接受邀请' }}</dd>
          </dl>
          <div v-if="active" ref="list" class="tool-list">
            <AppTools :key="current.app.hash" :app="current.app" :policy="current.policy" :selected="active.name"
              :busy="busy" @change="save" @select="tool = $event" />
          </div>
          <p v-else>仅问答 · 未声明应用工具，无需设置工具审批。</p>
        </div>
        <ToolInspector v-if="active" :key="active.name" class="panel" :app="current.app" :tool="active" />
        <div v-else class="panel examples">
          <h3>问答示例</h3>
          <h4><MessageCircle :size="17" /> 在{{ current.app.name }}中提问</h4>
          <p>{{ current.app.builtin && examples[current.app.id] || '根据我提供的材料归纳三个要点。' }}</p>
          <h4><AtSign :size="17" /> 跨应用协作</h4>
          <p v-if="current.policy.enabled && current.policy.invitations">@{{ current.name }} 根据前面整理的内容，列出仍需核实的细节。</p>
          <p v-else>当前不接受其他应用的邀请。</p>
          <small>受邀助手可参考自己应用的可见页面、标题和选区。笔记助手还会参考当前笔记的部分段落和列表项。</small>
        </div>
        <AssistantPrompt v-if="editor === 'prompt'" :error="error" :app="current.app" :prompt="current.policy.prompt" :busy="busy"
          @save="save({ ...current.policy, prompt: $event })" @close="editor = undefined" />
        <AssistantSettings v-if="editor === 'settings'" :app="current.app" :policy="current.policy" :busy="busy" :error="error"
          @save="save" @close="editor = undefined" />
      </div>
      <div v-else class="panel empty">没有匹配的助手 <button class="blue" @click="query = ''; filter = 0">显示全部</button></div>
    </div>
  </section>
</template>

<style scoped>
.manager {
  --secondary: light-dark(#495977, #c1cee1);
  --paper: light-dark(#fff, #202b40);
  --tint: color-mix(in srgb, var(--blue) 10%, transparent);
  --border: light-dark(#42567c29, #bccae830);
  flex: 1; min-width: 0; min-height: 0; container-type: inline-size; display: flex; flex-direction: column; gap: clamp(12px, 2vh, 20px);
  padding: clamp(14px, 2.5vh, 32px) clamp(16px, 3vw, 60px);
}
h1, h2, h3 { margin: 0; line-height: 1.35 }
h1 { font-size: 27px }
h2 { font-size: 22px; overflow-wrap: anywhere }
label, .panel {
  border: 1px solid light-dark(#ffffffd9, #d1ddff31);
  background: color-mix(in srgb, var(--paper) 82%, transparent); backdrop-filter: blur(20px) saturate(135%);
  box-shadow: inset 0 1px 0 #ffffff2e, 0 4px 18px #14274d0a, 0 0 0 1px var(--border);
}
label { width: min(46%, 310px); padding: 7px 12px; border-radius: 11px; gap: 9px; color: var(--secondary) }
label input { border: 0; background: none; min-width: 0; color: inherit; line-height: 22px; flex: 1; padding: 0 2px; outline: 0; font-size: 13px }
label:focus-within { border-color: var(--blue) }
.columns { display: grid; grid-template-rows: minmax(0, 1fr); grid-template-columns: clamp(232px, 28%, 320px) minmax(0, 1fr); gap: 20px; min-height: 0; flex: 1 }
.panel { border-radius: 19px; padding: clamp(12px, 2vh, 24px) clamp(16px, 2.2cqw, 26px); min-height: 0 }
.directory { padding: 12px; display: flex; flex-direction: column; gap: 10px }
.filters { flex: none; padding: 3px; background: color-mix(in srgb, var(--muted) 13%, transparent); border-radius: 12px; box-shadow: inset 0 1px 4px #20365a21 }
.filters button { flex: 1; text-align: center; padding: 7px 0; font-size: 13px; color: var(--secondary); white-space: nowrap }
.assistants { flex: 1; min-height: 0; flex-direction: column; align-items: stretch; padding: 2px; margin: -2px }
.assistants button { text-align: left; flex: 1 0 50px; max-height: clamp(68px, 9vh, 96px); gap: 12px; padding: 4px 12px; border-radius: 12px }
.assistants:has(> button:nth-child(9)) button { max-height: none }
.assistants button:hover { background: var(--tint) }
.sp { min-width: 0 }
.cut { display: block }
small, .tool-count { font-size: 12px; color: var(--secondary) }
.assistants small { margin-top: 4px }
[aria-pressed=true], [aria-pressed=true] .tool-count { color: var(--blue); font-weight: 600 }
.content { padding: 0; display: flex; flex-direction: column; gap: clamp(12px, 1.8vh, 18px); min-height: 0; min-width: 0 }
.content > .panel { overflow: auto }
.examples, .inspector { flex: 1 }
.summary { display: flex; flex-direction: column; flex: none; max-height: clamp(47%, 380px, 56%); padding-bottom: 10px; background-image: radial-gradient(ellipse 70% 180px at 86% -34px, #737bec28, transparent) }
.identity { flex: none; flex-wrap: wrap; gap: 14px; padding-bottom: clamp(10px, 1.4vh, 16px); border-bottom: 1px solid var(--border) }
.tool-list { display: flex; flex-direction: column; min-height: 88px }
@media (max-height: 900px) {
  .manager { padding-block: 16px; gap: 14px }
  .summary { max-height: min(56%, 365px) }
  .panel:not(.directory) { padding-block: 12px }
  .identity { padding-bottom: 9px }
}
@media (forced-colors: none) {
  .assistants, .content > .panel, .panel :deep(.scroll) { scrollbar-width: none }
}
.identity .sp { min-width: 170px }
.meta, .heading { gap: 7px; flex-wrap: wrap }
.on { color: light-dark(#05755c, #71dfbb) }
.meta { margin-top: 5px; color: var(--secondary); font-size: 12px }
.meta button { margin-left: 6px }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 12px 20px; font-size: 13px }
dd { margin: 0; overflow-wrap: anywhere }
dt, p { color: var(--secondary) }
.empty { display: grid; place-content: center; gap: 8px; text-align: center }
@media (max-height: 820px) {
  dl { grid-template-columns: repeat(2, max-content minmax(0, 1fr)); gap: 6px 9px; margin: 8px 0 }
}
@media (max-height: 800px) {
  .manager { padding-block: 12px; gap: 10px }
  .panel:not(.directory) { padding-block: 9px }
  .identity { padding-bottom: 6px }
}
@container (max-width: 890px) {
  .columns { grid-template-columns: 208px minmax(0, 1fr); gap: 12px }
  .directory { padding: 8px }
  .assistants button { gap: 7px; padding-inline: 8px }
  .identity { gap: 9px }
  .identity .btn { padding: 0 9px }
  .tool-count, .meta span { display: none }
}
@container (max-width: 660px) {
  .columns { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr) }
  .assistants { flex: none; flex-direction: row }
  .assistants button { flex: none; max-width: 190px }
  h1 { font-size: 21px }
}
</style>
