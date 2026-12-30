<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { TextQuote, X } from 'lucide-vue-next'
import type { AppInfo } from '../../packages/shared/model'
import type { Effort } from '../../packages/shared/agent'
import type { AssistantPolicy } from '../../packages/shared/assistantPolicy'
import { assistantName } from '../../packages/shared/collaboration'
import { appSource, useHub } from './store'
import { updateScope } from './assistantTools'
import ModelPicker from './ModelPicker.vue'
import AssistantBadge from './AssistantBadge.vue'
import AppTools from './AppTools.vue'
import AssistantPrompt from './AssistantPrompt.vue'
import ConfirmDialog from './ConfirmDialog.vue'

const props = defineProps<{ app: AppInfo; policy: AssistantPolicy; busy: boolean; error: string }>()
const emit = defineEmits<{ save: [policy: AssistantPolicy]; close: [] }>()
const s = useHub()
const dialog = ref<HTMLDialogElement>()
const draft = ref<AssistantPolicy>(JSON.parse(JSON.stringify(props.policy)))
const dirty = computed(() => JSON.stringify(draft.value) !== JSON.stringify(props.policy))
const prompt = ref(false)
const discard = ref<InstanceType<typeof ConfirmDialog>>()
const provider = computed(() => s.connections.find(c => c.id === draft.value.model?.connection))
function toggle(key: 'enabled' | 'invitations') {
  const next = JSON.parse(JSON.stringify(draft.value))
  next[key] = !next[key]
  draft.value = updateScope(props.app, draft.value, next)
}
function choose(connection: string, model: string, effort?: Effort, fast?: boolean) {
  draft.value.model = { connection, model, effort, fast }
}
async function close() {
  if (props.busy) return
  if (!dirty.value || await discard.value?.ask('放弃更改', '智能体配置尚未保存，确定放弃此次更改吗？')) emit('close')
}
onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog ref="dialog" class="assistant-settings" aria-labelledby="assistant-config-title" @cancel.prevent="close" @keydown.stop>
    <div class="r heading">
      <AssistantBadge :app="app" :size="40" icon-only />
      <div class="sp">
        <h2 id="assistant-config-title">{{ assistantName(app) }}配置</h2>
        <small>{{ app.name }} · {{ appSource(app) }} · {{ app.id }}</small>
      </div>
      <button type="button" aria-label="关闭配置" :disabled="busy" @click="close"><X :size="19" /></button>
    </div>
    <div class="scroll options" :inert="busy">
      <div class="toggles">
        <label class="setting">
          <span>启用助手<small>停用后保留配置和历史会话。</small></span>
          <input type="checkbox" role="switch" aria-label="启用助手" :checked="draft.enabled" @change="toggle('enabled')" />
        </label>
        <label class="setting">
          <span>允许其他应用 @ 此助手
            <small>{{ app.id === 'notebook' && app.builtin ? '被邀请时只能新建普通笔记。' : '关闭后仍可邀请其他助手。' }}</small>
          </span>
          <input type="checkbox" role="switch" aria-label="允许其他应用 @ 此助手"
            :checked="draft.invitations" @change="toggle('invitations')" />
        </label>
      </div>
      <div class="setting">
        <span>新对话模型<small>已有对话保留原连接，协作沿用发起方模型。</small></span>
        <div class="model">
          <small>{{ draft.model ? provider?.name || '连接失效，请重选' : '跟随全局' }}</small>
          <ModelPicker compact :session="{ connection: '', model: '', ...draft.model, running: false, messages: [] }" @choose="choose" />
          <button v-if="draft.model" type="button" class="blue" @click="draft.model = undefined">跟随全局</button>
        </div>
      </div>
      <div class="setting">
        <span>系统提示词<small>{{ draft.prompt ? '自定义' : '应用默认' }}{{ app.promptChanged ? ' · 默认文本已更新' : '' }}</small></span>
        <button type="button" class="btn" @click="prompt = true"><TextQuote :size="16" />查看与编辑</button>
      </div>
      <div v-if="Object.keys(draft.tools).length" class="app-tools">
        <AppTools :app="app" :policy="draft" editing @change="draft = $event" />
        <small>扩大调用范围时会重新开启审批。</small>
      </div>
      <p v-else>此助手仅用于问答，暂无工具可配置。</p>
    </div>
    <div class="r actions">
      <span v-if="error" role="alert">{{ error }}</span>
      <span class="sp" />
      <button class="btn" type="button" :disabled="busy" @click="close">取消</button>
      <button class="btn primary" type="button" :disabled="!dirty || busy" @click="emit('save', draft)">保存配置</button>
    </div>
    <AssistantPrompt v-if="prompt" :app="app" :prompt="draft.prompt" editing
      @save="draft.prompt = $event; prompt = false" @close="prompt = false" />
    <ConfirmDialog ref="discard" />
  </dialog>
</template>

<style scoped>
.assistant-settings[open] {
  width: min(760px, 92vw); max-height: 92vh; overflow: hidden;
  display: flex; flex-direction: column; padding: 0 26px; font-size: 14px;
  background-color: color-mix(in srgb, var(--paper) 86%, transparent);
}
.heading, .actions { flex: none; gap: 12px; padding-block: 18px }
.heading { border-bottom: 1px solid var(--border) }
.heading button { width: 30px; height: 30px; border-radius: 8px; display: grid; place-items: center }
.heading button:hover { background: var(--tint) }
h2 { margin: 0; font-size: 19px; overflow-wrap: anywhere }
.options { min-height: 0; padding: 0 4px; margin: 0 -4px; overscroll-behavior: contain }
.toggles { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 16px }
.setting { display: flex; align-items: center; justify-content: space-between; padding: 13px 0; gap: 12px; border-bottom: 1px solid var(--border) }
.toggles .setting { background: color-mix(in srgb, var(--paper) 55%, transparent); padding: 13px 15px; border: 1px solid var(--border); border-radius: 12px; cursor: pointer }
.setting > span { font-weight: 500 }
small, p { font-size: 13px; color: var(--secondary); font-weight: 400 }
small { display: block; margin-top: 3px; overflow-wrap: anywhere }
.model { display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 8px; min-width: 0; max-width: 54%; font-size: 13px }
.model :deep(.picker) { max-width: 100%; min-width: 0 }
.app-tools > small { padding: 9px 12px 13px }
.actions { border-top: 1px solid var(--border); padding-block: 14px }
[role=alert] { color: light-dark(#a53020, #ffaf9c); overflow-wrap: anywhere }
@media (forced-colors: none) { .options { scrollbar-width: none } }
@media (max-width: 720px) { .toggles { grid-template-columns: 1fr } }
</style>
