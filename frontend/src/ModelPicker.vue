<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import { ChevronLeft, Gauge, Zap } from 'lucide-vue-next'
import { apiEfforts, apiFastModel, apiModels, effortLabels, providerName, type CliModel, type Connection, type Effort } from '../../packages/shared/agent'
import ProviderMark from './ProviderMark.vue'
import I from '../../packages/ui/Icon.vue'
import { useHub } from './store'
import { errorText, useAgent } from './agent'
import { needsImage, type Feature } from '../../packages/shared/featureModels'

const props = defineProps<{
  compact?: boolean
  feature?: Feature
  floating?: boolean
  session?: { connection: string; model: string; effort?: Effort; fast?: boolean; running: string | boolean; messages: unknown[]; inheritedCount?: number }
  config?: { connection: Connection; models: CliModel[]; loading: boolean; error: string }
}>()
const emit = defineEmits<{ choose: [id: string, model: string, effort?: Effort, fast?: boolean]; refresh: [] }>()
const sheet = defineModel<string>('sheet')
const a = useAgent()
const s = useHub()
const chat = computed(() => {
  const c = props.config?.connection
  if (!c) return props.session ?? a.selected
  return { connection: c.id, model: c.model, fast: c.defaultFast, effort: undefined, running: false, messages: [] }
})
const started = computed(() => !!chat.value.messages.length ||
  (props.session ? !!props.session.inheritedCount : !props.config && !!a.selected.inherited?.length))
const current = computed(() => props.config?.connection ?? s.connections.find(c => c.id === chat.value.connection))
const providers = computed(() => {
  if (props.config || started.value) return current.value ? [current.value] : []
  return props.feature && needsImage(props.feature) ? s.connections.filter(c => c.kind !== 'claude') : s.connections
})
const label = computed(() => {
  if (props.feature) return current.value ? current.value.name + ' · ' + (chat.value.model || '自动选择') : '选择提供商和模型'
  if (props.floating && selected.value?.label) return selected.value.label
  if (props.config) return selected.value?.label && chat.value.model ? selected.value.label : chat.value.model || '自动选择'
  if (current.value && (props.compact || props.session)) return chat.value.model || '自动选择'
  if (!started.value && !chat.value.connection && !a.canSchedule) return '选择模型'
  return a.modelLabel(chat.value)
})
const catalog = ref<CliModel[]>([])
watch(current, async c => {
  catalog.value = []
  if (props.feature || props.config || !c || c.kind === 'api') return
  const rows = await a.catalog(c).catch(() => [])
  if (current.value === c) catalog.value = rows
}, { immediate: true })
const selected = computed(() => (props.config?.models ?? catalog.value).find(m => chat.value.model ? m.id === chat.value.model : m.isDefault))
const supportsFast = computed(() => current.value?.kind === 'api' ? apiFastModel(chat.value.model)
  : current.value?.kind === 'codex' && !!selected.value?.fast)
const speedTitle = computed(() => (props.config ? '新对话默认使用快速模式' : '快速模式') +
  (current.value?.kind === 'api' ? ' · 需接口支持 service_tier' : '') + ' · 可能消耗更多额度')
const efforts = computed(() => current.value?.kind === 'api' ? apiEfforts : selected.value?.efforts ?? [])
const effort = computed({
  get: () => chat.value.effort ?? '',
  set: (value: Effort | '') => choose(chat.value.connection, chat.value.model, value || undefined, chat.value.fast),
})
const id = useId()
const panel = ref<HTMLElement>()
const preview = ref<Connection>()
const models = ref<CliModel[]>([])
const loading = ref(false)
const error = ref('')
let request = 0

async function browse(c?: Connection, refresh = false) {
  const version = ++request
  preview.value = c
  error.value = ''
  models.value = []
  loading.value = false
  if (!c) return
  if (c.kind === 'api') {
    models.value = apiModels(c).map((id) => ({ id, label: id, isDefault: id === c.model }))
    return
  }
  if (props.config) {
    if (refresh) emit('refresh')
    return
  }
  loading.value = true
  try {
    const rows = await a.catalog(c, refresh)
    if (version !== request) return
    if (current.value === c) catalog.value = rows
    models.value = rows
  } catch (e) {
    if (version === request) error.value = errorText(e)
  } finally {
    if (version === request) loading.value = false
  }
}
const options = computed<CliModel[]>(() => {
  const c = preview.value
  if (!c || c.kind === 'api') return models.value
  const rows: CliModel[] = [{ id: '', label: '自动选择', isDefault: false }, ...(props.config?.models ?? models.value)]
  if (c.model && !rows.some((m) => m.id === c.model)) rows.push({ id: c.model, label: c.model, isDefault: false })
  return rows
})
function open(event?: ToggleEvent) {
  if (event && event.newState !== 'open') return
  const fallback = !started.value && s.model.id ? s.model : undefined
  const preferred = current.value ?? fallback
  void browse(props.feature ? providers.value.find(c => c.id === preferred?.id) ?? providers.value[0]
    : preferred ?? (props.floating ? providers.value[0] : undefined))
  nextTick(() => {
    const active = panel.value?.querySelector<HTMLElement>(started.value ? '.models [aria-pressed="true"]' : '.providers [aria-pressed="true"]')
    const target = active ?? panel.value?.querySelector<HTMLElement>('button:enabled') ?? panel.value
    target?.focus()
  })
}
const levels = computed<(Effort | '')[]>(() => selected.value?.defaultEffort ? efforts.value : ['', ...efforts.value])
const levelIndex = computed(() => Math.max(0, levels.value.indexOf(effort.value || selected.value?.defaultEffort || '')))
const strength = computed(() => {
  const name = effort.value || selected.value?.defaultEffort
  return name ? name[0].toUpperCase() + name.slice(1) : '默认'
})
function toggleSheet() {
  if (sheet.value === 'models' || sheet.value === 'effort') sheet.value = ''
  else if (current.value && (efforts.value.length || supportsFast.value || chat.value.fast)) sheet.value = 'effort'
  else sheet.value = 'models'
}
watch(sheet, value => { if (value === 'models') open() })
function choose(connection: string, model: string, level?: Effort, fast?: boolean) {
  if (!props.floating) panel.value?.hidePopover()
  else if (sheet.value === 'models') sheet.value = ''
  if (chat.value.running || (started.value && chat.value.connection !== connection)) return
  if (props.session || props.config) return emit('choose', connection, model, level, fast)
  return a.selectModel(connection, model, level, fast)
}
function toggleFast() {
  const { connection, model, effort, fast } = chat.value
  if (supportsFast.value) choose(connection, model, effort, !fast)
  else if (fast) choose(connection, model, effort)
}
function pickModel(connection: string, model: string) {
  const same = connection === chat.value.connection && model === chat.value.model
  choose(connection, model, same ? chat.value.effort : undefined, same ? chat.value.fast : undefined)
}
function move(event: KeyboardEvent) {
  if (!event.key.startsWith('Arrow')) return
  event.preventDefault()
  const target = event.target as HTMLElement
  const columns = panel.value!.querySelectorAll<HTMLElement>('.column')
  const column = target.closest<HTMLElement>('.column')
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    const next = columns[event.key === 'ArrowRight' ? columns.length - 1 : 0]
    next?.querySelector<HTMLElement>('button.option')?.focus()
    return
  }
  const items = [...(column || panel.value!).querySelectorAll<HTMLElement>('button:enabled')]
  const delta = event.key === 'ArrowDown' ? 1 : -1
  items[(items.indexOf(target) + delta + items.length) % items.length]?.focus()
}
</script>
<template>
  <template v-if="floating">
    <button type="button" class="float-model r" aria-label="选择提供商和模型" :title="a.modelLabel(chat)"
      :disabled="!!chat.running || (started && !current)" :aria-expanded="sheet === 'models' || sheet === 'effort'" @click="toggleSheet">
      <ProviderMark :connection="current" />
      <span class="cut">{{ label }}</span>
      <span v-if="efforts.length">{{ strength }}</span>
      <Zap v-if="supportsFast || chat.fast" :size="12" :class="{ powered: chat.fast }" fill="currentColor" />
    </button>
    <div v-if="sheet === 'effort'" class="float-strength">
      <div class="r">
        <button type="button" title="选择模型" @click="sheet = 'models'"><ChevronLeft :size="17" /></button>
        <div class="sp cut"><strong>{{ efforts.length ? strength : '快速模式' }}</strong><small class="cut">{{ label }}</small></div>
        <button type="button" :title="speedTitle" :aria-pressed="!!chat.fast" :disabled="!supportsFast && !chat.fast" @click="toggleFast">
          <Zap :size="16" :class="{ powered: chat.fast }" fill="currentColor" />
        </button>
      </div>
      <input v-if="levels.length > 1" type="range" min="0" :max="levels.length - 1" :value="levelIndex"
        aria-label="推理强度" :aria-valuetext="strength" :style="{ '--progress': 100 * levelIndex / (levels.length - 1) + '%', '--steps': levels.length }"
        @input="effort = levels[($event.target as HTMLInputElement).valueAsNumber]" />
    </div>
  </template>
  <button
    v-else
    class="picker r"
    type="button"
    :class="{ configured: config, feature }"
    :aria-label="config ? '选择模型' : '选择提供商和模型'"
    :title="config || feature ? label : a.modelLabel(chat)"
    :disabled="!!chat.running"
    :popovertarget="id"
  >
    <span v-if="config?.connection.kind !== 'api'" class="cut">{{ label }}</span
    ><I name="down" :size="13" />
  </button>
  <div
    v-if="!floating || sheet === 'models'"
    :id="id"
    ref="panel"
    :popover="floating ? undefined : 'auto'"
    tabindex="-1"
    class="menu-panel model-menu"
    :class="{ compact, configured: config, feature, 'float-models': floating }"
    @toggle="open"
    @keydown="move"
    @keydown.esc.stop="floating && (sheet = '')"
  >
    <div class="columns">
      <div class="column providers scroll">
        <div v-if="!floating" class="heading">提供商</div>
        <p v-if="feature && !providers.length">请先添加支持生图的 Codex 或 API 连接。</p>
        <p v-else-if="compact && !s.connections.length && !a.canSchedule">请先在「设置 → 模型连接」中配置模型。</p>
        <button
          v-for="row in providers"
          :key="row.id"
          type="button"
          class="option r"
          :aria-pressed="preview?.id === row.id"
          :title="row.name || providerName[row.kind]"
          @click="browse(row)"
        >
          <ProviderMark v-if="floating" :connection="row" />
          <I v-else :name="row.kind === 'claude' ? 'spark' : row.kind === 'codex' ? 'code' : 'device'" :size="17" />
          <span v-if="!floating" class="sp cut">
            <span>{{ row.name || providerName[row.kind] }}</span>
            <small v-if="row.name && row.name !== providerName[row.kind]" class="cut">{{ providerName[row.kind] }}</small>
          </span>
          <I v-if="!floating && preview?.id === row.id" name="right" :size="15" />
        </button>
        <p v-if="!floating && started && current" class="muted">新建对话可更换提供商</p>
        <button v-if="!config && !session && !started && a.canSchedule" type="button" class="option r" :title="floating ? '本地助手' : undefined" @click="choose('', '')">
          <I name="bot" :size="17" />本地助手<I
            v-if="!chat.connection"
            name="check"
            :size="16"
            class="blue"
          />
        </button>
      </div>
      <div v-if="preview" class="column models scroll">
        <div class="heading r">
          <span class="cut sp">模型</span>
          <button
            v-if="preview.kind !== 'api'"
            type="button"
            title="刷新模型列表"
            :disabled="loading || config?.loading"
            @click="browse(preview, true)"
          >
            <I name="refresh" :size="15" />
          </button>
        </div>
        <button
          v-for="m in options"
          :key="m.id"
          class="option r"
          type="button"
          :title="m.id || m.label"
          :aria-pressed="chat.connection === preview.id && chat.model === m.id"
          @click="pickModel(preview.id, m.id)"
        >
          <span class="sp cut">{{ m.label }}<small v-if="floating" class="cut">{{ m.description || (m.id && m.id !== m.label ? m.id : preview.name) }}{{ m.id === preview.model ? ' · 默认' : '' }}</small></span>
          <small v-if="!floating && m.id === preview.model">默认</small>
          <I
            v-if="chat.connection === preview.id && chat.model === m.id"
            name="check"
            :size="16"
            class="blue"
          />
        </button>
        <p v-if="loading || config?.loading" class="muted">正在获取模型…</p>
        <p v-if="error || config?.error" role="alert">{{ error || config?.error }}</p>
      </div>
      <div class="heading" v-else-if="started">{{ a.modelLabel(chat) }}</div>
    </div>
    <button v-if="!compact && !config" type="button" class="r" @click="s.show('model')"><I name="settings" :size="16" />管理连接</button>
  </div>
  <button v-if="!feature && !floating && current && (supportsFast || chat.fast)" type="button" class="quick r"
    :title="speedTitle" :aria-pressed="!!chat.fast" :disabled="!!chat.running" @click="toggleFast">
    <Zap :size="16" aria-hidden="true" />{{ config ? '新对话快速模式' : '快速模式' }}
  </button>
  <label v-if="!feature && !floating && !config && current && (efforts.length || effort)" class="effort r"
    :title="current.kind === 'api' ? '推理强度 · 需接口支持 reasoning_effort' : '推理强度'">
    <Gauge v-if="compact || session" :size="15" aria-hidden="true" />
    <span v-else>强度</span>
    <select v-model="effort" aria-label="推理强度" :disabled="!!chat.running" @keydown.esc.stop>
      <option value="" :title="selected?.defaultEffort && '模型默认强度 · ' + effortLabels[selected.defaultEffort]">默认</option>
      <option v-if="effort && !efforts.includes(effort)" :value="effort" disabled>{{ effortLabels[effort] }}</option>
      <option v-for="level in efforts" :key="level" :value="level" :title="level">{{ effortLabels[level] }}</option>
    </select>
  </label>
</template>
<style scoped>
.effort {
  position: relative;
  flex: none;
  --menu-row-inset: 7px;
}
.effort > :not(select) {
  position: absolute;
  left: 5px;
  pointer-events: none;
}
.effort select {
  width: 98px;
  padding: 6px 9px 6px 39px;
  border: 0;
  background: transparent;
  font-weight: 600;
}
.effort svg + select {
  width: 78px;
  padding-left: 25px;
}
.effort select:is(:hover, :open) {
  background: var(--menu-hover);
  color: var(--blue);
}
.effort select::picker(select) {
  color: var(--secondary);
}
.picker {
  anchor-name: --model-picker;
  min-width: 0;
  max-width: calc(100% - 175px);
  gap: 6px;
  padding: 7px 10px;
  border-radius: 10px;
  background: var(--bar);
}
.picker:has(+ :popover-open) {
  background: var(--tint);
  color: var(--blue);
}
.picker.configured {
  width: 100%;
  max-width: 100%;
  justify-content: space-between;
  height: 43px;
  margin-top: 8px;
  border: 1px solid var(--border);
  color: var(--ink);
}
.quick {
  gap: 4px;
  padding: 0 5px;
  white-space: nowrap;
  font-weight: 600;
  height: 28px;
  flex: none;
  border-radius: 8px;
}
.configured + .quick {
  margin-top: 6px;
  font-size: 13px;
}
.quick:is(:hover, [aria-pressed=true]) {
  background: var(--tint);
  color: var(--blue);
}
.quick[aria-pressed=true] svg {
  fill: currentColor;
}
.model-menu {
  margin: 0;
  inset: auto;
  position-anchor: --model-picker;
  bottom: calc(anchor(top) + 8px);
  left: anchor(left);
  font-size: 13.5px;
  max-width: calc(100vw - 32px);
  position-try-fallbacks: flip-block, flip-inline;
}
.compact {
  right: 12px;
  width: auto;
  max-width: 430px;
}
.picker.feature {
  max-width: 100%;
  width: 100%;
  justify-content: space-between;
  border: 1px solid var(--border);
}
.model-menu.feature {
  width: min(430px, calc(100vw - 32px));
  left: auto;
  right: anchor(right);
}
.columns {
  display: flex;
}
.columns:not(:last-child) {
  border-bottom: 1px solid var(--border);
  padding-bottom: 6px;
  margin-bottom: 5px;
}
.column {
  min-width: 0;
  max-height: min(37vh, 330px);
}
.providers {
  width: 178px;
}
.compact .providers { width: 40% }
.compact .models { width: 60% }
.compact .providers button.option {
  padding-inline: 4px;
  gap: 4px;
}
.compact .models button.option {
  padding-inline: 5px;
  gap: 5px;
}
.providers:has(+ .models) {
  padding-right: 6px;
  border-right: 1px solid var(--border);
}
.providers + .models {
  padding-left: 6px;
}
.models {
  width: 238px;
}
.heading,
p {
  padding: 8px var(--menu-row-inset);
  color: var(--muted);
  font-size: 12px;
  overflow-wrap: anywhere;
}
.heading {
  position: sticky;
  top: 0;
  background: var(--paper);
  z-index: 1;
}
.model-menu button.r {
  width: 100%;
  gap: 9px;
  border-radius: 8px;
  min-height: 37px;
  padding: 6px var(--menu-row-inset);
}
.model-menu button.r:is(:hover, :focus-visible) {
  background: var(--menu-hover);
  outline-offset: -2px;
}
.providers [aria-pressed='true'] {
  color: var(--blue);
  background: var(--tint);
}
small {
  display: block;
  color: var(--muted);
  font-size: 11.5px;
}
[role='alert'] {
  color: var(--danger, #cd364b);
}
</style>
