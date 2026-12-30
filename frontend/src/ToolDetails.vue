<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { AppInfo } from '../../packages/shared/model'
import type { toolDefinition } from '../../packages/shared/planActions'
import I from '../../packages/ui/Icon.vue'
import AssistantBadge from './AssistantBadge.vue'
import { appSource } from './store'

const props = defineProps<{
  app: AppInfo
  tool: ReturnType<typeof toolDefinition>
  label?: string
  delegatedOnly: boolean
  directOnly?: boolean
}>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
onMounted(() => dialog.value?.showModal())

type Field = {
  type: string
  description?: string
  minLength?: number
  maxLength?: number
  pattern?: string
  enum?: string[]
  minItems?: number
  items?: ParametersSchema
}
type ParametersSchema = { properties: Record<string, Field>; required?: string[] }

const fields = computed(() => {
  const rows: { name: string; field: Field; required: boolean }[] = []
  function visit(schema: ParametersSchema, prefix = '') {
    for (const [key, field] of Object.entries(schema.properties)) {
      const name = prefix + key
      rows.push({ name, field, required: schema.required?.includes(key) ?? false })
      if (field.items) visit(field.items, name + '[].')
    }
  }
  visit(props.tool.parameters)
  return rows
})
</script>

<template>
  <dialog ref="dialog" class="tool-details" aria-labelledby="tool-details-title" closedby="any"
    @keydown.stop @close="emit('close')">
    <div class="between">
      <h2 id="tool-details-title">工具详情</h2>
      <button type="button" aria-label="关闭" @click="dialog?.close()"><I name="close" /></button>
    </div>
    <div class="scroll">
      <div class="identity">
        <strong v-if="label">{{ label }}</strong>
        <code>{{ tool.name }}</code>
      </div>
      <p>{{ tool.description }}</p>
      <dl class="metadata">
        <dt>所属应用</dt>
        <dd>{{ app.name }} · {{ appSource(app) }} · {{ app.id }} · v{{ app.version }}</dd>
        <dt>专属助手</dt>
        <dd><AssistantBadge :app="app" :size="18" /></dd>
        <dt>调用范围</dt>
        <dd>{{ delegatedOnly ? '仅跨应用协作' : directOnly ? '仅应用侧栏' : '应用侧栏、跨应用协作' }}</dd>
        <template v-if="'preview' in tool && tool.preview">
          <dt>预览方式</dt>
          <dd>思维导图（{{ tool.preview }}）</dd>
        </template>
      </dl>
      <strong>输入参数</strong>
      <dl v-if="fields.length" class="parameters">
        <div v-for="{ name, field, required } in fields" :key="name">
          <dt>
            <code>{{ name }}</code>
            <small>{{ field.type }}</small>
            <small :class="{ required }">{{ required ? '必填' : '选填' }}</small>
          </dt>
          <dd v-if="field.description">{{ field.description }}</dd>
          <dd v-if="field.enum">可选值　{{ field.enum.join('、') }}</dd>
          <dd v-if="field.minItems != null">至少 {{ field.minItems }} 项</dd>
          <dd v-if="field.minLength != null || field.maxLength != null">
            <span v-if="field.minLength != null">最少 {{ field.minLength }} 个字符</span>
            <span v-if="field.maxLength != null">最多 {{ field.maxLength }} 个字符</span>
          </dd>
          <dd v-if="field.pattern">匹配规则　<code>{{ field.pattern }}</code></dd>
        </div>
      </dl>
      <p v-else>无需参数</p>
      <details>
        <summary>原始工具定义</summary>
        <pre>{{ JSON.stringify(tool, null, 2) }}</pre>
      </details>
    </div>
  </dialog>
</template>

<style scoped>
.tool-details[open] { display: flex; flex-direction: column; width: min(600px, 92vw); gap: 16px; overflow: hidden }
.tool-details h2 { margin: 0; font-size: 19px }
button { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 8px }
button:hover { background: var(--tint) }
.scroll { min-height: 0; user-select: text; overflow-wrap: anywhere; font-size: 14px; line-height: 1.65 }
.identity, .parameters dt { display: flex; flex-wrap: wrap; gap: 2px 10px; align-items: baseline }
.identity strong { font-size: 16px }
code { font-size: 13px }
.identity strong + code, .metadata dt, .parameters dd { color: var(--secondary) }
.metadata { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 7px 18px; padding: 14px; margin: 16px 0; border-radius: 12px; background: color-mix(in srgb, var(--paper) 60%, transparent) }
dd, .parameters { margin: 0 }
p, .parameters dd { white-space: pre-wrap; font-size: 13px }
.parameters > div { padding: 10px 0; border-bottom: 1px solid var(--border) }
.parameters dt code { font-weight: 600 }
.parameters .required { color: var(--blue) }
.parameters dd span + span { margin-left: 12px }
summary { cursor: pointer; padding: 12px 0 2px; font-weight: 500 }
pre { margin: 10px 0 0; padding: 14px; background: var(--paper); border-radius: 10px; font-size: 12px; white-space: pre-wrap }
</style>
