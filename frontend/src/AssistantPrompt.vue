<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { diffChars } from 'diff'
import { RotateCcw, X } from 'lucide-vue-next'
import type { AppInfo } from '../../packages/shared/model'
import { defaultPrompt } from '../../packages/shared/assistantPolicy'
import { assistantName } from '../../packages/shared/collaboration'
import ConfirmDialog from './ConfirmDialog.vue'

const props = defineProps<{ app: AppInfo; prompt?: string; editing?: boolean; busy?: boolean; error?: string }>()
const emit = defineEmits<{ save: [value?: string]; close: [] }>()
const original = defaultPrompt(props.app)
const initial = props.prompt ?? original
const value = ref(initial)
const dialog = ref<HTMLDialogElement>()
const comparison = ref<HTMLElement>()
async function compare() {
  comparing.value = !comparing.value
  await nextTick()
  comparison.value?.querySelector('del, ins')?.scrollIntoView({ block: 'center' })
}
const discard = ref<InstanceType<typeof ConfirmDialog>>()
const comparing = ref(false)
const changes = computed(() => diffChars(initial, value.value))
const dirty = computed(() => value.value.trim() !== initial)
const invalid = computed(() => !value.value.trim() || value.value.length > 2000)
async function close() {
  if (props.busy) return
  if (!dirty.value || await discard.value?.ask('放弃更改', '系统提示词尚未保存，确定放弃此次编辑吗？')) emit('close')
}
onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog ref="dialog" class="prompt-dialog" aria-label="系统提示词" @cancel.prevent="close" @keydown.stop>
    <div class="r">
      <h2>系统提示词</h2><span class="sp" />
      <button type="button" aria-label="关闭" @click="close"><X :size="19" /></button>
    </div>
    <p>{{ assistantName(app) }} · {{ app.name }} · {{ value.trim() === original ? '应用默认' : '自定义' }}</p>
    <details v-if="app.promptChanged"><summary>应用默认提示词已更新，查看新版本</summary>{{ original }}</details>
    <template v-if="comparing">
      <div ref="comparison" class="compare scroll">
        <template v-for="(part, i) in changes" :key="i">
          <ins v-if="part.added">{{ part.value }}</ins><del v-else-if="part.removed">{{ part.value }}</del><span v-else>{{ part.value }}</span>
        </template>
      </div>
    </template>
    <textarea v-else v-model="value" autofocus aria-label="应用角色全文" spellcheck="false" />
    <div class="r">
      <button type="button" class="blue" @click="value = original; comparing = false"><RotateCcw :size="14" /> 恢复应用默认</button>
      <span class="sp" /><span :class="{ invalid }">{{ value.trim() ? value.length + ' / 2,000' : '提示词不能为空' }}</span>
    </div>
    <div v-if="error" role="alert" class="invalid">{{ error }}</div>
    <p>保存后从下一次请求生效，包括协作。角色文本会发送给模型，请勿填写密钥或私人资料。工具权限和审批独立生效。</p>
    <div class="r">
      <button type="button" class="btn" :disabled="(!dirty || invalid) && !comparing" @click="compare">
        {{ comparing ? '继续编辑' : '对比改动' }}
      </button>
      <span class="sp" />
      <button type="button" class="btn" :disabled="busy" @click="close">取消</button>
      <button type="button" class="btn primary" :disabled="invalid || !dirty || busy"
        @click="emit('save', value.trim() === original ? undefined : value.trim())">{{ editing ? '应用到草稿' : '保存提示词' }}</button>
    </div>
    <ConfirmDialog ref="discard" />
  </dialog>
</template>

<style scoped>
.prompt-dialog { width: min(700px, 93vw); padding: 26px; font-size: 14px }
.prompt-dialog h2 { margin: 0; font-size: 20px }
.r { gap: 10px }
p, details { color: var(--secondary); margin: 10px 0 18px; line-height: 1.65; font-size: 13px }
textarea, .compare { display: block; margin: 0 0 12px; white-space: pre-wrap; overflow-wrap: anywhere; width: 100%; height: clamp(180px, 38vh, 380px); font: inherit; line-height: 1.85; border-radius: 12px; border: 1px solid var(--border); padding: 15px; resize: vertical; background: var(--paper); color: inherit; user-select: text }
textarea:focus { outline: 2px solid color-mix(in srgb, var(--blue) 55%, transparent) }
.invalid { color: #d44b36 }
ins { background: #17c68936; text-decoration: none }
del { background: #f0645f38 }
</style>
