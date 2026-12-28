<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch, watchEffect } from 'vue'
import type { Editor } from '@tiptap/core'
import { DOMSerializer } from '@tiptap/pm/model'
import { Plugin, TextSelection, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { closeHistory } from '@tiptap/pm/history'
import {
  ArrowDownToLine, ChevronDown, ChevronRight, Copy, Languages, LoaderCircle, MessageCircle,
  LayoutTemplate, PenLine, RefreshCw, Sparkles, Square, TextCursorInput, WandSparkles, Workflow, X,
} from 'lucide-vue-next'
import { writeClipboard } from '../../packages/sdk/clipboard'
import { complete, custom, smartLayout, writingGroups } from '../../packages/shared/notebookAI'
import SmartLayout from './SmartLayout.vue'
import { layoutTarget } from './smartLayout'
import { label, plain, type Note } from './book'
import { writingTarget, writingTransaction } from './writing'
import { markdownTable } from './markdownTable'

const props = defineProps<{ editor: Editor; automatic: boolean; notes: Note[]; note: Note }>()
const emit = defineEmits<{ notify: [text: string] }>()
const editor = props.editor
const actions = [complete, '编辑', '语气', '翻译', '生成', smartLayout, custom, 'AI 百宝箱']
const icons = [TextCursorInput, PenLine, MessageCircle, Languages, Sparkles, LayoutTemplate, WandSparkles, Workflow]
const layout = shallowRef<ReturnType<typeof layoutTarget>>()
const trigger = ref<HTMLButtonElement>()
const menu = ref<HTMLElement>()
const panel = ref<HTMLDialogElement>()
const prompt = ref<HTMLTextAreaElement>()
const open = ref(false)
const row = ref(0)
const child = ref(-1)
const group = computed(() => writingGroups[actions[row.value] as keyof typeof writingGroups])
const action = ref('')
const target = shallowRef<ReturnType<typeof writingTarget>>()
const instruction = ref('')
const reference = ref('')
const answer = ref('')
const hasResult = ref(false)
const editingTable = ref(false)
const preview = ref<HTMLElement>()
const table = computed(() => action.value === '转为表格' && hasResult.value && markdownTable(editor.schema, answer.value))
watchEffect(() => {
  if (preview.value && table.value)
    preview.value.replaceChildren(DOMSerializer.fromSchema(editor.schema).serializeNode(table.value))
})
const error = ref('')
const pending = ref('')
const copied = ref(false)
const canReplace = computed(() => target.value?.replace && (!!table.value || !writingGroups['AI 百宝箱'].includes(action.value)))
const shortcut = /Mac/.test(navigator.platform) ? '⌘ J' : 'Ctrl J'
let timer = 0
let ghost = ''
let ghostAt = 0

function cancel() {
  clearTimeout(timer)
  if (pending.value) void window.awh.builtin('notebookAI', { cancel: pending.value }).catch(() => {})
  pending.value = ''
}
function dismiss() {
  open.value = false
  if (!panel.value?.open) cancel()
  if (ghost) {
    ghost = ''
    editor.view.dispatch(editor.state.tr)
  }
}
function toggle() {
  if (open.value || pending.value) return dismiss()
  dismiss()
  row.value = 0
  child.value = -1
  open.value = true
}
function select(i: number) {
  row.value = i
  child.value = -1
}
function choose(i: number) {
  select(i)
  if (group.value) child.value = 0
  else start(actions[i])
}
function keydown(e: KeyboardEvent) {
  if (e.isComposing || editor.view.composing) return false
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') {
    if (!pending.value) start(complete)
    return true
  }
  if (e.key === 'Escape' && (open.value || pending.value || ghost)) {
    dismiss()
    return true
  }
  if (open.value) {
    const list = group.value
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const direction = e.key === 'ArrowDown' ? 1 : -1
      if (list && child.value >= 0) child.value = (child.value + direction + list.length) % list.length
      else select((row.value + direction + actions.length) % actions.length)
      nextTick(() => menu.value?.querySelector('.ai-sub .current')?.scrollIntoView({ block: 'nearest' }))
    } else if (e.key === 'ArrowLeft') child.value = -1
    else if (e.key === 'ArrowRight' && list) child.value = 0
    else if (e.key === 'Enter') {
      if (list && child.value >= 0) start(list[child.value])
      else choose(row.value)
    } else { dismiss(); return false }
    return true
  }
  if (ghost && e.key === 'Tab' && !e.shiftKey) {
    accept()
    return true
  }
  if (ghost || pending.value) dismiss()
  return false
}
defineExpose({ keydown, start })

function accept() {
  if (!ghost) return
  const text = ghost
  ghost = ''
  const tr = closeHistory(editor.state.tr).setMeta('notebookAI', true)
  tr.setSelection(TextSelection.create(tr.doc, ghostAt))
  editor.view.dispatch(tr.insertText(text).scrollIntoView())
}
editor.registerPlugin(new Plugin({
  props: {
    decorations(state) {
      if (!ghost || ghostAt > state.doc.content.size) return null
      const widget = Decoration.widget(ghostAt, () => {
        const span = document.createElement('span')
        span.className = 'ai-ghost'
        span.textContent = ghost
        const tab = document.createElement('kbd')
        tab.textContent = 'Tab'
        tab.title = '接受补全'
        tab.onmousedown = e => { e.preventDefault(); accept() }
        span.append(tab)
        return span
      }, { side: 1, stopEvent: () => true })
      return DecorationSet.create(state.doc, [widget])
    },
  },
}))
function typing({ transaction }: { transaction: Transaction }) {
  dismiss()
  if (!props.automatic || !editor.isFocused || editor.isActive('codeBlock') || panel.value?.open ||
      transaction.getMeta('notebookAI') || !transaction.isGeneric && !transaction.getMeta('composition')) return
  timer = window.setTimeout(() => {
    const { empty, $from } = editor.state.selection
    if (!editor.isFocused || editor.view.composing || !empty || $from.parentOffset < 4 ||
        $from.parentOffset !== $from.parent.content.size || /(?:^|\s)\/\S*$/.test($from.parent.textContent)) return
    start(complete, true)
  }, 1000)
}
function outside(e: PointerEvent) {
  if (!panel.value?.open && !menu.value?.contains(e.target as Node) && !trigger.value?.contains(e.target as Node)
      && !(e.target as Element).closest('.ai-ghost')) dismiss()
}
editor.on('selectionUpdate', dismiss).on('update', typing).on('blur', dismiss)
document.addEventListener('pointerdown', outside, true)
watch(() => props.automatic, () => { if (!panel.value?.open) dismiss() })
onBeforeUnmount(() => {
  cancel()
  document.removeEventListener('pointerdown', outside, true)
})

function start(name: string, silent = false) {
  dismiss()
  if (name === smartLayout) {
    const source = layoutTarget(editor.state)
    if (!source.text.trim()) return emit('notify', '请先输入或选中需要排版的文字。')
    layout.value = source
    return
  }
  action.value = name
  hasResult.value = false
  answer.value = instruction.value = reference.value = error.value = ''
  copied.value = false
  if (name === complete) {
    const { empty, from, $to } = editor.state.selection
    const end = TextSelection.findFrom($to, -1, true)
    if (!end || end.from < from) return emit('notify', '请把光标放在需要补全的位置。')
    ghostAt = end.from
    const text = editor.state.doc.textBetween(Math.max(empty ? 0 : from, ghostAt - 1800), ghostAt, '\n')
    if (!text.trim())
      return emit('notify', '请先写下开头，再触发补全。')
    void run(silent, text)
    return
  }
  target.value = writingTarget(editor.state, name)
  if (!target.value.text.trim() && name !== custom) return emit('notify', '请选中文字或将光标放到有内容的段落。')
  panel.value!.showModal()
  if (name === custom) nextTick(() => prompt.value?.focus())
  else void run()
}
function message(e: unknown) {
  return (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}
async function run(silent = false, prefix?: string) {
  if (pending.value) return
  const inline = action.value === complete
  const { doc, selection: { empty, from, $from } } = editor.state
  const id = crypto.randomUUID()
  const refNote = props.notes.find(n => n.id === reference.value)
  const text = prefix ?? target.value!.text
  pending.value = id
  error.value = ''
  copied.value = false
  try {
    const output = await window.awh.builtin('notebookAI', {
      id, action: action.value,
      text: refNote ? text + '\n\n参考笔记《' + label(refNote) + '》\n' + plain(refNote.body) : text,
      instruction: instruction.value.trim(),
      suffix: inline && empty ? doc.textBetween(from, Math.min($from.end(), from + 500)) : '',
    })
    if (pending.value !== id || editor.isDestroyed) return
    if (inline) {
      ghost = output.trimEnd().split('\n').find(line => line.trim()) ?? ''
      if (/[a-z0-9]$/i.test(text) && /^[a-z0-9]/i.test(ghost)) ghost = ' ' + ghost
      editor.view.dispatch(editor.state.tr.scrollIntoView())
    } else {
      answer.value = output.trim()
      editingTable.value = false
      hasResult.value = true
    }
  } catch (e) {
    if (pending.value !== id) return
    if (!inline) error.value = message(e)
    else if (!silent) emit('notify', message(e))
  } finally {
    if (pending.value === id) pending.value = ''
  }
}
function close() {
  cancel()
  panel.value?.close()
  if (!editor.isDestroyed) editor.view.focus()
}
async function copy() {
  copied.value = await writeClipboard(answer.value)
  if (!copied.value) error.value = '复制失败，请选中结果手动复制。'
}
async function apply(replace: boolean) {
  try {
    if (action.value === '转为 Canvas') {
      if (await window.awh.builtin('notebookCanvas', answer.value)) close()
      return
    }
    const tr = writingTransaction(editor.state, target.value!, action.value, answer.value, replace)
    close()
    editor.view.dispatch(tr)
  } catch (e) { error.value = message(e) }
}
</script>

<template>
  <button ref="trigger" class="ai-trigger" aria-haspopup="menu" :aria-expanded="open" aria-keyshortcuts="Meta+J Control+J"
    :aria-label="pending ? '停止补全' : 'AI 写作'"
    :title="pending ? '停止补全' : 'AI 写作'" @click="toggle">
    <template v-if="pending"><LoaderCircle class="spinning" :size="16" /><Square :size="11" /></template>
    <template v-else><Sparkles :size="16" />AI<ChevronDown :size="12" /></template>
  </button>
  <button :title="smartLayout" :aria-label="smartLayout" aria-haspopup="dialog" @click="start(smartLayout)">
    <LayoutTemplate :size="17" />
  </button>
  <i />
  <Teleport to=".notebook">
    <SmartLayout v-if="layout" :editor="editor" :target="layout" @close="layout = undefined" />
    <div v-if="open" ref="menu" class="ai-menu menu-panel" role="menu" aria-label="AI 写作" @mousedown.prevent>
      <button v-for="(name, i) in actions" :key="name" role="menuitem" :class="{ current: row === i }"
        :aria-haspopup="name in writingGroups ? 'menu' : undefined" @mouseenter="select(i)" @click="choose(i)">
        <component :is="icons[i]" :size="16" /><span class="sp">{{ name }}</span>
        <small v-if="name === complete" aria-hidden="true">{{ shortcut }}</small>
        <ChevronRight v-if="name in writingGroups" :size="14" />
      </button>
      <div v-if="group" class="ai-sub menu-panel" role="menu" :aria-label="actions[row]">
        <button v-for="(name, i) in group" :key="name" role="menuitem" :class="{ current: child === i }"
          @mouseenter="child = i" @click="start(name)">{{ name }}</button>
      </div>
    </div>
    <dialog ref="panel" class="ai-panel" :aria-label="action" autofocus @cancel.prevent="close">
      <div class="r ai-heading">
        <Sparkles :size="19" /><strong>{{ action }}</strong>
        <small class="sp">{{ target?.text ? target.scope : '光标处' }}</small>
        <button class="square" title="关闭" @click="close"><X :size="17" /></button>
      </div>
      <div v-if="target?.text" class="ai-source">{{ target.text }}</div>
      <template v-if="action === custom">
        <textarea ref="prompt" v-model="instruction" rows="3" aria-label="改写要求" :disabled="!!pending"
          maxlength="2000" placeholder="希望怎么改写？"
          @keydown.meta.enter.prevent="instruction.trim() && run()" @keydown.ctrl.enter.prevent="instruction.trim() && run()" />
        <div class="r ai-prompt">
          <select v-model="reference" :disabled="!!pending" aria-label="引用笔记">
            <option value="">引用笔记</option>
            <option v-for="n in notes.filter(n => n.id !== note.id)" :key="n.id" :value="n.id">{{ label(n) }}</option>
          </select>
          <small class="sp">{{ reference ? '将附上这篇笔记的正文' : '' }}</small>
          <button v-if="!pending" class="btn primary" :disabled="!instruction.trim()" @click="run()">
            {{ answer ? '重新改写' : '生成' }}
          </button>
        </div>
      </template>
      <div v-if="pending" class="r ai-progress" role="status">
        <LoaderCircle class="spinning" :size="16" /><span class="sp">正在生成…</span>
        <button class="btn" @click="close">停止生成</button>
      </div>
      <template v-else>
        <div v-if="error" role="alert">{{ error }}</div>
        <div v-if="table && !editingTable" ref="preview" class="ai-table" role="region" aria-label="AI 结果"></div>
        <textarea v-else-if="hasResult" v-model="answer" class="ai-result" aria-label="AI 结果" rows="5"
          @input="copied = false; error = ''" />
        <div v-if="answer || error" class="r ai-actions">
          <button v-if="action !== custom" class="square" title="重新生成" @click="run()"><RefreshCw :size="16" /></button>
          <button v-if="answer" class="r" @click="copy">
            <Copy :size="15" />{{ copied ? '已复制' : '复制' }}
          </button>
          <button v-if="table" @click="editingTable = !editingTable">{{ editingTable ? '预览表格' : '编辑' }}</button>
          <span class="sp"></span>
          <button v-if="answer" class="btn r" :class="{ primary: !canReplace }" :disabled="!answer.trim()" @click="apply(false)">
            <ArrowDownToLine :size="15" />
            {{ action === '转为 Canvas' ? '保存画布' : action === '生成 Frontmatter' ? '插入文首' :
              action === '继续写作' || !target?.text ? '插入续写' : '插入下方' }}
          </button>
          <button v-if="canReplace && answer" class="btn primary" :disabled="!answer.trim()" @click="apply(true)">替换原文</button>
        </div>
      </template>
    </dialog>
  </Teleport>
</template>

<style>
.format-bar .ai-trigger {
  display: flex; justify-content: center; align-items: center; width: 68px; gap: 4px;
  color: light-dark(#6653cd, #c1b3ff); font: 650 14px system-ui; anchor-name: --writing-ai;
  background: linear-gradient(115deg, #8872fa20, #539aff12);
}
.format-bar .ai-trigger:is(:hover,[aria-expanded=true]) { background: #907aea30; color: light-dark(#5642cc, #dacfff) }
.ai-menu, .ai-sub {
  background: color-mix(in srgb, var(--paper) 94%, transparent);
  backdrop-filter: blur(22px) saturate(145%);
  box-shadow: 0 8px 28px var(--shade), 0 1px 6px var(--shade);
}
.ai-menu {
  position: fixed; z-index: 20; width: 226px; position-anchor: --writing-ai;
  left: clamp(8px, anchor(left), max(8px, 100vw - 424px)); bottom: calc(anchor(top) + 12px);
}
.ai-menu::after { content: ''; position: absolute; left: 100%; top: 0; bottom: 0; width: 6px }
.ai-menu .current { background: var(--menu-hover) }
.ai-menu svg { color: var(--muted) }
.ai-menu > button:first-child svg, .ai-menu .current svg, .ai-heading > svg { color: light-dark(#7157d9, #b8a6ff) }
.ai-menu > button:is(:first-child,:nth-child(5)) { margin-bottom: 9px; position: relative }
.ai-menu > button:is(:first-child,:nth-child(5))::after {
  content: ''; position: absolute; height: 1px; bottom: -5px; left: 8px; right: 8px; background: var(--border);
}
.ai-menu > button:nth-child(2).current ~ .ai-sub { bottom: 45px }
.ai-menu small { font-size: 11px }
.ai-sub {
  position: absolute; width: min(182px, 100vw - 248px); left: calc(100% + 5px); bottom: -1px;
  background: var(--paper);
  max-height: min(389px, 100vh - 96px); overflow-y: auto; overscroll-behavior: contain;
}
.notebook dialog.ai-panel { width: min(540px, 94vw); padding: 18px 20px; max-height: 88vh; background-color: var(--paper) }
.notebook dialog.ai-panel:has(.ai-table) { width: min(840px, 94vw) }
.ai-table { margin-top: 16px; overflow: auto; max-height: 45vh; user-select: text; line-height: 1.65 }
.ai-table p { margin: 0 }
.ai-heading { gap: 9px; font-size: 16px }
.ai-source {
  margin-top: 14px; max-height: 12vh; overflow: auto; white-space: pre-wrap; user-select: text;
  padding: 0 10px; border-left: 3px solid #9685eb91; color: var(--muted); line-height: 1.65;
}
.ai-panel textarea {
  display: block; width: 100%; margin-top: 16px; resize: vertical; min-height: 80px; max-height: 39vh;
  background: var(--bar); border: 1px solid var(--border); line-height: 1.65; user-select: text;
}
.ai-panel .ai-result { field-sizing: content; min-height: 102px; font-size: 15px }
.ai-panel select { max-width: 42%; color: var(--ink); background: var(--bar); border: 1px solid var(--border); padding: 7px 10px }
.ai-actions, .ai-progress, .ai-prompt { margin-top: 14px; gap: 10px }
.ai-panel button.r { gap: 6px }
.ai-progress { color: var(--muted) }
.ai-panel [role=alert] { color: light-dark(#bb4034, #ff9890); margin-top: 15px }
.ai-trigger .spinning, .ai-panel .spinning { animation: ai-spin .95s linear infinite }
@keyframes ai-spin { to { transform: rotate(360deg) } }
.ai-ghost { color: var(--muted); opacity: .82; user-select: none; font-weight: 400 }
.ai-ghost kbd {
  font: 500 11px system-ui; margin-left: 6px; padding: 1px 5px; border-radius: 5px;
  background: var(--bar); border: 1px solid var(--border); vertical-align: middle; cursor: pointer;
}
[data-awh-reduce] .spinning { animation: none }
@media (prefers-reduced-motion: reduce) { .ai-trigger .spinning, .ai-panel .spinning { animation: none } }
</style>
