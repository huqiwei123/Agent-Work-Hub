<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import { Gauge } from 'lucide-vue-next'
import { apiEfforts, apiModels, effortLabels, providerName, type CliModel, type Connection, type Effort } from '../../packages/shared/agent'
import I from '../../packages/ui/Icon.vue'
import { useHub } from './store'
import { errorText, useAgent } from './agent'

const props = defineProps<{
  compact?: boolean
  session?: { connection: string; model: string; effort?: Effort; running: string | boolean; messages: unknown[] }
}>()
const emit = defineEmits<{ choose: [id: string, model: string, effort?: Effort]; fresh: [] }>()
const a = useAgent()
const s = useHub()
const chat = computed(() => props.session ?? a.selected)
const started = computed(() => !!chat.value.messages.length)
const current = computed(() => s.connections.find(c => c.id === chat.value.connection))
const label = computed(() => {
  if (current.value && (props.compact || props.session)) return chat.value.model || '自动选择'
  if (!started.value && !chat.value.connection && !a.canSchedule) return '选择模型'
  return a.modelLabel(chat.value)
})
const catalog = ref<CliModel[]>([])
watch(current, async c => {
  catalog.value = []
  if (!c || c.kind === 'api') return
  const rows = await a.catalog(c).catch(() => [])
  if (current.value === c) catalog.value = rows
}, { immediate: true })
const selected = computed(() => catalog.value.find(m => chat.value.model ? m.id === chat.value.model : m.isDefault))
const efforts = computed(() => current.value?.kind === 'api' ? apiEfforts : selected.value?.efforts ?? [])
const effort = computed({
  get: () => chat.value.effort ?? '',
  set: (value: Effort | '') => choose(chat.value.connection, chat.value.model, value || undefined),
})
const id = useId()
const panel = ref<HTMLElement>()
const preview = ref<Connection>()
const models = ref<CliModel[]>([])
const loading = ref(false)
const error = ref('')

async function browse(c?: Connection, refresh = false) {
  preview.value = c
  error.value = ''
  models.value = []
  loading.value = false
  if (!c) return
  if (c.kind === 'api') {
    models.value = apiModels(c).map((id) => ({ id, label: id, isDefault: id === c.model }))
    return
  }
  loading.value = true
  try {
    const rows = await a.catalog(c, refresh)
    if (current.value === c) catalog.value = rows
    if (preview.value === c) models.value = rows
  } catch (e) {
    if (preview.value === c) error.value = errorText(e)
  } finally {
    if (preview.value === c) loading.value = false
  }
}
const options = computed(() => {
  const c = preview.value
  if (!c || c.kind === 'api') return models.value
  const rows = [{ id: '', label: '自动选择' }, ...models.value]
  if (c.model && !rows.some((m) => m.id === c.model)) rows.push({ id: c.model, label: c.model })
  return rows
})
function open(event: ToggleEvent) {
  if (event.newState !== 'open') return
  const fallback = !started.value && s.model.id ? s.model : undefined
  void browse(current.value ?? fallback)
  nextTick(() => {
    const active = panel.value?.querySelector<HTMLElement>('[aria-pressed="true"]')
    const target = active ?? panel.value?.querySelector<HTMLElement>('button:enabled')
    target?.focus()
  })
}
function choose(connection: string, model: string, level?: Effort) {
  panel.value?.hidePopover()
  if (chat.value.running || (started.value && chat.value.connection !== connection)) return
  if (props.session) return emit('choose', connection, model, level)
  return a.selectModel(connection, model, level)
}
function pickModel(connection: string, model: string) {
  const same = connection === chat.value.connection && model === chat.value.model
  choose(connection, model, same ? chat.value.effort : undefined)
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
  <button
    class="picker r"
    type="button"
    aria-label="选择提供商和模型"
    :title="a.modelLabel(chat)"
    :disabled="!!chat.running"
    :popovertarget="id"
  >
    <span class="cut">{{ label }}</span
    ><I name="down" :size="13" />
  </button>
  <div
    :id="id"
    ref="panel"
    popover="auto"
    class="menu-panel model-menu"
    :class="{ compact }"
    @toggle="open"
    @keydown="move"
    @keydown.esc.stop
  >
    <div class="columns">
      <div v-if="!started" class="column providers scroll">
        <div class="heading">提供商</div>
        <button
          v-for="row in s.connections"
          :key="row.id"
          type="button"
          class="option r"
          :aria-pressed="preview?.id === row.id"
          :title="row.name"
          @click="browse(row)"
        >
          <I :name="row.kind === 'claude' ? 'spark' : row.kind === 'codex' ? 'code' : 'device'" :size="17" />
          <span class="sp cut">
            <span>{{ row.name }}</span>
            <small v-if="row.name !== providerName[row.kind]" class="cut">{{ providerName[row.kind] }}</small>
          </span>
          <I v-if="preview?.id === row.id" name="right" :size="15" />
        </button>
        <button v-if="!session && a.canSchedule" type="button" class="option r" @click="choose('', '')">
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
          <span class="cut sp">{{ started ? preview.name : '模型' }}</span>
          <button
            v-if="preview.kind !== 'api'"
            type="button"
            title="刷新模型列表"
            :disabled="loading"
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
          <span class="sp cut">{{ m.label }}</span>
          <small v-if="m.id === preview.model">默认</small>
          <I
            v-if="chat.connection === preview.id && chat.model === m.id"
            name="check"
            :size="16"
            class="blue"
          />
        </button>
        <p v-if="loading" class="muted">正在获取模型…</p>
        <p v-if="error" role="alert">{{ error }}</p>
      </div>
      <div class="heading" v-else-if="started">{{ a.modelLabel(chat) }}</div>
    </div>
    <button v-if="started" type="button" class="r" @click="session ? emit('fresh') : a.start()">
      <I name="plus" :size="16" />新建对话以更换提供商
    </button>
    <button type="button" class="r" @click="s.show('model')"><I name="settings" :size="16" />管理连接</button>
  </div>
  <label v-if="current && (efforts.length || effort)" class="effort r"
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
.model-menu {
  margin: 0;
  inset: auto;
  position-anchor: --model-picker;
  bottom: calc(anchor(top) + 8px);
  left: anchor(left);
  font-size: 13.5px;
  max-width: calc(100vw - 32px);
}
.compact {
  left: auto;
  right: 12px;
  max-width: calc(100cqw - 24px);
}
.columns {
  display: flex;
  border-bottom: 1px solid var(--border);
  padding-bottom: 6px;
  margin-bottom: 5px;
}
.column {
  max-height: min(37vh, 330px);
}
.providers {
  width: 178px;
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
