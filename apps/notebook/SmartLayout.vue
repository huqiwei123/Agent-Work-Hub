<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watchEffect } from 'vue'
import type { Editor } from '@tiptap/core'
import { DOMSerializer, type Fragment } from '@tiptap/pm/model'
import { closeHistory } from '@tiptap/pm/history'
import { CheckCheck, LoaderCircle, RefreshCw, WandSparkles, X } from 'lucide-vue-next'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { layoutModes, smartLayout, type LayoutMode } from '../../packages/shared/notebookAI'
import { modelLabels } from './modelLabels'
import { layoutResult, layoutTransaction, type LayoutTarget } from './smartLayout'

const props = defineProps<{ editor: Editor; target: LayoutTarget }>()
const emit = defineEmits<{ close: [] }>()
const { editor, target } = props
const panel = ref<HTMLDialogElement>()
const preview = ref<HTMLElement>()
const mode = ref<LayoutMode>(layoutModes[0])
const strict = computed(() => mode.value === layoutModes[0])
const source = computed(() => strict.value ? target.plain : target.text)
const descriptions = {
  仅整理格式: '保留原文文字，调整标题、粗体、列表、空行和表格。',
  优化排版: '补充章节标题、标记重点，添加提示块（Callout）。',
  深度整理: '归纳要点、合并重复内容，重新组织文章结构。原文会被改写。',
}
const error = ref('')
const pending = ref('')
const result = shallowRef<Fragment>()
const blocked = computed(() => strict.value && !target.strict ? '请选择普通段落或标题，或切换排版模式。'
  : source.value.length > 40000 ? '文字过长，请缩小选区后重试。' : '')

watchEffect(() => {
  if (!preview.value || !result.value) return
  const serializer = DOMSerializer.fromSchema(editor.schema)
  const keep = new Set(target.lines.filter(l => l.locked).map(l => l.node))
  const fragment = document.createDocumentFragment()
  result.value.forEach(node => {
    if (!keep.has(node)) fragment.append(serializer.serializeNode(node))
    else {
      const placeholder = document.createElement('small')
      placeholder.textContent = '〔保留原有内容块〕'
      fragment.append(placeholder)
    }
  })
  preview.value.replaceChildren(fragment)
})

function cancel() {
  if (pending.value) void window.awh.builtin('notebookAI', { cancel: pending.value }).catch(() => {})
  pending.value = ''
}
onMounted(() => panel.value!.showModal())
onBeforeUnmount(cancel)
function close() {
  cancel()
  panel.value?.close()
  emit('close')
  if (!editor.isDestroyed) editor.view.focus()
}
function choose(next: LayoutMode) {
  if (pending.value || mode.value === next) return
  mode.value = next
  result.value = undefined
  error.value = ''
}
async function generate() {
  if (pending.value || blocked.value) return
  error.value = ''
  result.value = undefined
  const id = pending.value = crypto.randomUUID()
  try {
    const output = await window.awh.builtin('notebookAI', { id, action: mode.value, text: source.value })
    if (pending.value !== id || editor.isDestroyed) return
    result.value = layoutResult(target, mode.value, output)
  } catch (e) {
    if (pending.value === id) error.value = (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
  } finally {
    if (pending.value === id) pending.value = ''
  }
}
function apply(replace: boolean) {
  if (!result.value || !editor.isEditable || editor.isDestroyed) return
  try {
    const tr = layoutTransaction(editor.state, target, mode.value, result.value, replace)
    editor.view.dispatch(tr)
    editor.view.dispatch(closeHistory(editor.state.tr))
    close()
  } catch (e) { error.value = (e as Error).message }
}
</script>

<template>
  <dialog ref="panel" class="ai-panel smart-layout" :aria-label="smartLayout" autofocus @cancel.prevent="close">
    <div class="r ai-heading">
      <WandSparkles :size="18" /><strong>{{ smartLayout }}</strong>
      <small class="sp">{{ target.scope }}</small>
      <button class="square" title="关闭" @click="close"><X :size="17" /></button>
    </div>
    <GlassTrack class="layout-modes" aria-label="排版模式">
      <button v-for="name in layoutModes" :key="name" :aria-pressed="mode === name"
        :disabled="!!pending" @click="choose(name)">{{ name }}</button>
    </GlassTrack>
    <p class="layout-hint">{{ descriptions[mode] }}</p>
    <div class="ai-source" aria-label="原文">{{ source }}</div>
    <div v-if="pending" class="r ai-progress" role="status">
      <LoaderCircle class="spinning" :size="16" /><span class="sp">正在排版…</span>
      <button class="btn" @click="cancel">停止生成</button>
    </div>
    <template v-else>
      <div v-if="result" ref="preview" class="layout-preview ai-table" role="region" aria-label="排版预览" @click.prevent></div>
      <div v-if="error || blocked" role="alert">{{ error || blocked }}</div>
      <p v-else-if="!strict && !target.replace" class="layout-hint">为保留原有内容和引用，结果只能插入下方。</p>
      <div class="r ai-actions">
        <template v-if="result">
          <button class="square" title="重新生成" @click="generate"><RefreshCw :size="16" /></button>
          <small v-if="strict" class="r" role="status"><CheckCheck :size="16" />已核对原文</small>
          <span class="sp"></span>
          <button v-if="!strict" class="btn" :class="{ primary: !target.replace }" @click="apply(false)">插入下方</button>
          <button v-if="strict || target.replace" class="btn primary" @click="apply(true)">应用排版</button>
        </template>
        <template v-else>
          <small class="sp">将把{{ target.scope }}发给「{{ modelLabels.layout || '默认模型' }}」</small>
          <button class="btn primary" :disabled="!!blocked" @click="generate">生成预览</button>
        </template>
      </div>
    </template>
  </dialog>
</template>

<style>
.notebook dialog.ai-panel.smart-layout[open] { width: min(720px, 94vw) }
.smart-layout .layout-modes {
  padding: 4px; margin-top: 16px; background: var(--bar); border-radius: 14px;
  align-items: stretch; --glass-radius: 10px;
}
.smart-layout .layout-modes > button {
  display: grid; place-items: center; flex: 1 1 0; min-width: 0; min-height: 34px;
  padding: 5px 4px; text-align: center; white-space: normal; text-wrap: balance;
  font-weight: 550; line-height: 1.4;
}
.smart-layout .layout-hint { margin: 10px 0 0; line-height: 1.6; color: var(--muted) }
.smart-layout .ai-source { max-height: 32vh; overflow-wrap: anywhere }
.smart-layout:has(.layout-preview) .ai-source { max-height: 10vh }
.smart-layout .ai-actions { flex-wrap: wrap }
.smart-layout small.r { color: var(--muted); gap: 5px }
.smart-layout .layout-preview {
  max-height: 39vh; border-block: 1px solid var(--border); padding-block: 12px;
  overflow-wrap: anywhere; white-space: pre-wrap; font-size: 15px; line-height: 1.75;
}
.layout-preview :is(h1,h2,h3,p,ul,ol) { margin-block: .5em }
.layout-preview :first-child { margin-top: 0 }
.layout-preview li p, .layout-preview :last-child { margin-bottom: 0 }
.layout-preview :is(ul,ol) { padding-left: 1.6em }
.layout-preview ul { list-style: disc }
.layout-preview ol { list-style: decimal }
.layout-preview aside {
  margin-block: 12px; padding: 12px 16px; background: color-mix(in srgb, var(--blue) 9%, transparent);
  border-radius: 10px; border-left: 3px solid var(--blue);
}
.layout-preview small { display: block; color: var(--muted) }
</style>
