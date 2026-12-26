<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue'
import { apiModels, providerName, type CliModel, type Connection } from '../../packages/shared/agent'
import I from '../../packages/ui/Icon.vue'
import { useHub } from './store'
import { errorText, useAgent } from './agent'

const props = defineProps<{
  compact?: boolean
  workshop?: { connection: string; model: string; running: string; messages: unknown[] }
}>()
const emit = defineEmits<{ choose: [id: string, model: string]; fresh: [] }>()
const a = useAgent()
const s = useHub()
const chat = computed(() => props.workshop ?? a.selected)
const started = computed(() => !!chat.value.messages.length)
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
  void browse(s.connections.find(c => c.id === chat.value.connection) ?? fallback)
  nextTick(() => {
    const active = panel.value?.querySelector<HTMLElement>('[aria-pressed="true"]')
    const target = active ?? panel.value?.querySelector<HTMLElement>('button:enabled') ?? panel.value
    target?.focus()
  })
}
function choose(connection: string, model: string) {
  panel.value?.hidePopover()
  if (props.workshop) return emit('choose', connection, model)
  return a.selectModel(connection, model)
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
    <span class="cut">{{ !started && !chat.connection && !a.canSchedule ? '选择模型' : a.modelLabel(chat) }}</span
    ><I name="down" :size="13" />
  </button>
  <div
    :id="id"
    ref="panel"
    popover="auto"
    tabindex="-1"
    class="menu-panel model-menu"
    :class="{ compact }"
    @toggle="open"
    @keydown="move"
    @keydown.esc.stop
  >
    <div class="columns">
      <div v-if="!started" class="column providers scroll">
        <div class="heading">提供商</div>
        <p v-if="compact && !s.connections.length && !a.canSchedule">请先在「设置 → 模型连接」中配置模型。</p>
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
        <button v-if="!workshop && a.canSchedule" type="button" class="option r" @click="choose('', '')">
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
          @click="choose(preview.id, m.id)"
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
    <button v-if="started" type="button" class="r" @click="workshop ? emit('fresh') : a.start()">
      <I name="plus" :size="16" />新建对话以更换提供商
    </button>
    <button v-if="!compact" type="button" class="r" @click="s.show('model')"><I name="settings" :size="16" />管理连接</button>
  </div>
</template>
<style scoped>
.picker {
  anchor-name: --model-picker;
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
}
.columns:not(:last-child) {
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
