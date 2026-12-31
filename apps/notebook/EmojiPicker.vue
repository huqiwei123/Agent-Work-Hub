<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, ref } from 'vue'
import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { Check, Clapperboard, LoaderCircle, Plus, Smile, Sparkles, Sticker, Upload, X } from 'lucide-vue-next'
import { imageTypes } from '../../packages/sdk/images'
import { emojiTasksKey } from './emojiTasks'
import { localEdition } from './edition'
import { modelLabels } from './modelLabels'
import { closeHistory } from '@tiptap/pm/history'
import { storePhoto } from './art'
import type { CustomEmoji, Note } from './book'
import { emojiLibrary, emojiPreview, emojis, emojiSource } from './emoji'

const props = defineProps<{ editor: Editor; inline: boolean; note: Note }>()
const emit = defineEmits<{ pick: [emoji: string | CustomEmoji, triggered: boolean] }>()
const tasks = inject(emojiTasksKey)!
const library = inject(emojiLibrary)!
const saved = computed(() => library.items.filter(item => emojiSource(item.src)))
const panel = ref<HTMLElement>()
const file = ref<HTMLInputElement>()
const description = ref<HTMLInputElement | HTMLTextAreaElement>()
const tabs = ['常用', '自定义', 'AI 生成', 'AI 贴图'] as const
const icons = { 常用: Smile, 自定义: Plus, 'AI 生成': Sparkles, 'AI 贴图': Sticker }
const tab = ref<typeof tabs[number]>('常用')
const sticker = computed(() => tab.value === 'AI 贴图')
const modes = ['静态贴图', '动态 GIF'] as const
const mode = ref<typeof modes[number]>('静态贴图')
const draft = ref('')
const prompt = ref('')
const managing = ref(false)
const saving = ref(false)
const error = ref('')
const single = new RegExp('^\\p{RGI_Emoji}$', 'v')
const custom = computed(() => single.test(draft.value) ? draft.value
  : single.test(draft.value + '\ufe0f') ? draft.value + '\ufe0f' : '')
let triggered = false
let session = 0

function position() {
  if (!panel.value || props.editor.isDestroyed) return
  const { view } = props.editor
  const { left, top, bottom } = view.coordsAtPos(view.state.selection.from)
  const above = top > innerHeight - bottom
  Object.assign(panel.value.style, {
    left: Math.max(8, Math.min(left - 20, innerWidth - 344)) + 'px',
    top: above ? 'auto' : bottom + 8 + 'px',
    bottom: above ? innerHeight - top + 8 + 'px' : 'auto',
    maxHeight: Math.max(top, innerHeight - bottom) - 16 + 'px',
  })
}
function stop() {
  session++
  triggered = false
  prompt.value = ''
  saving.value = false
  window.removeEventListener('resize', position)
  document.removeEventListener('scroll', position, true)
}
function toggle(event: ToggleEvent) {
  if (event.newState === 'closed') return stop()
  draft.value = error.value = ''
  tab.value = '常用'
  mode.value = '静态贴图'
  managing.value = false
  position()
  window.addEventListener('resize', position)
  document.addEventListener('scroll', position, true)
  nextTick(() => {
    if (!panel.value?.matches(':popover-open')) return
    panel.value.scrollTop = 0
    const first = panel.value.querySelector<HTMLElement>('.emoji-grid button')
    if (first) first.parentElement!.scrollTop = 0
    if (!triggered) first?.focus({ preventScroll: true })
  })
}
onBeforeUnmount(stop)
function dismiss() {
  if (panel.value?.matches(':popover-open')) panel.value.hidePopover()
}
function escape(event: KeyboardEvent) {
  if (event.isComposing) return
  event.preventDefault()
  event.stopPropagation()
  dismiss()
  props.editor.view.focus()
}
// Keep typing in the editor until a choice is made, so a literal colon still works.
function trigger(colon: string) {
  const e = props.editor
  if (!panel.value || !e.isEditable) return false
  const tr = e.state.tr
  // A navigation key and ':' can arrive before the browser's selectionchange.
  const caret = window.getSelection()
  if (caret?.anchorNode && e.view.dom.contains(caret.anchorNode)) {
    if (!caret.isCollapsed) return false
    const pos = e.view.posAtDOM(caret.anchorNode, caret.anchorOffset)
    if (pos < 0 || !tr.doc.resolve(pos).parent.inlineContent) return false
    if (pos !== tr.selection.from) tr.setSelection(TextSelection.create(tr.doc, pos))
  }
  const { $from, empty } = tr.selection
  if (!empty || !$from.parent.inlineContent || $from.parent.type.spec.code ||
      (tr.storedMarks ?? $from.marks()).some(m => m.type.spec.code) ||
      /(?:https?|ftp|mailto)$/i.test($from.parent.textBetween(0, $from.parentOffset))) return false
  dismiss()
  e.view.dispatch(tr.insertText(colon).scrollIntoView())
  triggered = true
  panel.value.showPopover()
  return true
}
function editorKey(event: KeyboardEvent) {
  if (!panel.value?.matches(':popover-open') || event.isComposing) return false
  if (event.key === 'Escape') {
    escape(event)
    return true
  }
  if (event.key === 'ArrowDown' || event.key === 'Tab') {
    panel.value.querySelector<HTMLElement>('.emoji-grid button')?.focus()
    return true
  }
  if (!['Shift', 'Control', 'Meta', 'Alt'].includes(event.key)) dismiss()
  return false
}
function openSticker() {
  if (localEdition || !props.editor.isEditable || !panel.value) return
  panel.value.showPopover()
  switchTo('AI 贴图')
}
defineExpose({ trigger, editorKey, dismiss, openSticker })

function pick(value: string | CustomEmoji) {
  const replaceColon = triggered
  dismiss()
  emit('pick', value, replaceColon)
}
function move(event: KeyboardEvent) {
  const step = { ArrowDown: 8, ArrowUp: -8, ArrowRight: 1, ArrowLeft: -1 }[event.key]
  if (!step) return
  event.preventDefault()
  const buttons = Array.from((event.currentTarget as HTMLElement).querySelectorAll('button'))
  const index = buttons.indexOf(event.target as HTMLButtonElement)
  buttons[(index + step + buttons.length) % buttons.length].focus()
}
function switchTo(next: typeof tabs[number]) {
  tab.value = next
  error.value = ''
  managing.value = false
  if (next === 'AI 生成' || next === 'AI 贴图') nextTick(() => description.value?.focus())
}
function message(e: unknown) {
  return e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '无法处理表情，请重试。'
}
function generate(background: boolean) {
  const text = prompt.value.trim()
  const e = props.editor
  if (!text || !e.isEditable || props.note.readOnly) return
  if (sticker.value && (!e.state.selection.$from.parent.inlineContent || e.isActive('codeBlock'))) {
    error.value = '请先将光标放在正文中。'
    return
  }
  const kind = sticker.value ? mode.value : '表情'
  const pos = e.state.selection.from - (triggered ? 1 : 0)
  const removeColon = triggered
  if (removeColon && (pos < 0 || !/^[:：]$/.test(e.state.doc.textBetween(pos, pos + 1)))) {
    error.value = '插入位置已变化，请重新输入冒号。'
    return
  }
  dismiss()
  if (removeColon) e.view.dispatch(closeHistory(e.state.tr).delete(pos, pos + 1))
  e.view.focus()
  tasks.start(props.note, props.inline, text, pos, background, kind)
}
async function save(task: () => Promise<void>) {
  if (saving.value) return
  const current = session
  error.value = ''
  saving.value = true
  try {
    await task()
  } catch (e) {
    if (current === session) error.value = message(e)
  } finally {
    if (current === session) saving.value = false
  }
}
function upload() {
  const image = file.value?.files?.[0]
  if (!image) return
  file.value!.value = ''
  const current = session
  void save(async () => {
    const src = await emojiPreview(image)
    if (current !== session) return
    const item = { src: await storePhoto(src, props.inline), name: image.name.replace(/\.[^.]+$/, '') || '自定义表情' }
    if (current === session) await library.update([item, ...library.items.filter(row => row.src !== item.src)])
  })
}
function useSaved(item: CustomEmoji) {
  if (managing.value) void save(() => library.update(library.items.filter(row => row.src !== item.src)))
  else pick(item)
}
</script>

<template>
  <div ref="panel" popover class="menu-panel emoji-picker" role="group" aria-label="选择表情"
    @beforetoggle="toggle" @keydown.esc="escape">
    <div class="emoji-tabs">
      <button v-for="name in tabs" v-show="!name.startsWith('AI') || !localEdition" :key="name"
        :aria-pressed="name === tab" :disabled="saving" @click="switchTo(name)">
        <component :is="icons[name]" :size="14" />{{ name }}
      </button>
    </div>
    <template v-if="tab === '常用'">
      <div class="emoji-grid" @keydown="move">
        <button v-for="(emoji, index) in emojis" :key="emoji" :tabindex="index ? -1 : 0" @click="pick(emoji)">{{ emoji }}</button>
      </div>
      <form class="r pasted" @submit.prevent="custom && pick(custom)">
        <input v-model.trim="draft" class="sp" placeholder="输入或粘贴一个表情" aria-label="自定义表情" />
        <button class="square blue" title="使用表情" :disabled="!custom"><Check :size="17" /></button>
      </form>
    </template>
    <template v-else-if="tab === '自定义'">
      <input ref="file" type="file" hidden :accept="imageTypes" aria-label="选择表情图片" @change="upload" />
      <div v-if="saved.length" class="emoji-grid" @keydown="move">
        <button v-for="(item, index) in saved" :key="item.src" :tabindex="index ? -1 : 0" :disabled="saving"
          :title="(managing ? '从表情库移除 ' : '') + item.name" @click="useSaved(item)">
          <img :src="item.src" :alt="item.name" loading="lazy" />
          <X v-if="managing" :size="14" class="remove" />
        </button>
      </div>
      <div v-else class="empty-library"><Smile :size="32" />还没有自定义表情</div>
      <div class="r actions">
        <small class="sp">{{ managing ? '移除后不影响已插入的表情' : saved.length + ' 个表情' }}</small>
        <button v-if="saved.length" class="btn" :disabled="saving" @click="managing = !managing">{{ managing ? '完成' : '管理' }}</button>
        <button v-if="!managing" class="btn primary" :disabled="saving" @click="file?.click()">
          <component :is="saving ? LoaderCircle : Upload" :size="14" />上传表情
        </button>
      </div>
    </template>
    <form v-else class="create-emoji" @submit.prevent="generate(false)">
      <template v-if="sticker">
        <div class="sticker-modes" role="group" aria-label="贴图类型">
          <button v-for="name in modes" :key="name" type="button" :aria-pressed="mode === name" @click="mode = name">
            <component :is="name === '静态贴图' ? Sticker : Clapperboard" :size="16" />{{ name }}
          </button>
        </div>
        <label for="sticker-description">描述想要的贴图</label>
        <textarea id="sticker-description" ref="description" v-model="prompt" rows="3" maxlength="500"
          :placeholder="mode === '动态 GIF' ? '戴墨镜的海鸥站在黄色行李箱上，红围巾迎风飘动' : '戴墨镜、系红围巾的海鸥站在黄色行李箱上'" />
        <small>仅将描述发送给「{{ modelLabels[mode === '动态 GIF' ? 'gifSticker' : 'sticker'] || '默认模型' }}」。{{ mode === '动态 GIF' ? 'AI 绘制连续动作，在本机合成循环 GIF。' : '默认生成带暖白描边的手绘贴图。' }}</small>
      </template>
      <template v-else>
        <label for="emoji-description">描述想要的表情</label>
        <input id="emoji-description" ref="description" v-model="prompt" maxlength="500" placeholder="例如，抱着咖啡打瞌睡的小熊猫" />
        <small>仅将描述发送给「{{ modelLabels.emoji || '默认模型' }}」，确认后插入原位置。</small>
      </template>
      <div class="r actions">
        <button type="button" class="btn" :disabled="!prompt.trim()" @click="generate(true)">后台生成</button>
        <button class="btn primary" :disabled="!prompt.trim()"><Sparkles :size="14" />生成预览</button>
      </div>
    </form>
    <div v-if="error" role="alert">{{ error }}</div>
  </div>
</template>

<style scoped>
.emoji-picker {
  inset: auto; margin: 0; padding: 10px;
  width: min(336px, 100vw - 16px);
  overflow-y: auto; overscroll-behavior: contain;
  font: 13px var(--note-fallback);
}
.emoji-tabs { display: flex; gap: 3px; padding: 3px; background: var(--hover); border-radius: 10px; margin-bottom: 8px }
.emoji-tabs button, .actions .btn { display: flex; gap: 5px; align-items: center; justify-content: center; font-size: 13px }
.emoji-tabs button { flex: 1 0 auto; height: 30px; border-radius: 7px; color: var(--muted); padding: 0 2px; white-space: nowrap }
@media (max-width: 342px) { .emoji-tabs button svg { display: none } }
.emoji-tabs [aria-pressed=true] { color: var(--blue); background: var(--paper); box-shadow: 0 1px 4px var(--shade); font-weight: 600 }
.emoji-grid { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); max-height: min(222px, 28vh); overflow-y: auto; overscroll-behavior: contain }
.emoji-grid button { position: relative; display: grid; place-items: center; height: 37px; border-radius: 8px; font: 22px 'Apple Color Emoji', 'Segoe UI Emoji', system-ui }
.emoji-grid button:is(:hover, :focus-visible) { background: var(--menu-hover); outline-offset: -2px }
.emoji-grid img { width: 30px; height: 30px; object-fit: contain; border-radius: 5px }
.remove { position: absolute; top: 0; right: 0; background: var(--paper); color: var(--ink); border-radius: 50% }
.empty-library { display: grid; justify-items: center; gap: 9px; padding: 24px 0; color: var(--muted) }
.pasted, .actions { justify-content: flex-end; gap: 6px; padding-top: 9px; margin-top: 7px; border-top: 1px solid var(--border) }
form input, form textarea { width: 100%; min-width: 0; color: var(--ink); background: var(--hover); border: 0; padding: 9px 10px; border-radius: 8px; font-size: 13px }
.create-emoji textarea { resize: vertical; font: inherit; line-height: 1.6; min-height: 72px }
.sticker-modes { display: flex; gap: 8px; margin-bottom: 4px }
.sticker-modes button { flex: 1; display: flex; gap: 6px; align-items: center; justify-content: center; height: 36px; border: 1px solid var(--border); border-radius: 9px; font: inherit }
.sticker-modes button[aria-pressed=true] { color: var(--blue); border-color: currentColor; background: color-mix(in srgb, var(--blue) 9%, transparent) }
.create-emoji { display: grid; gap: 9px; padding: 7px 2px 1px }
.create-emoji small { line-height: 1.6; overflow-wrap: anywhere }
.create-emoji .actions { margin: 0 }
[role=alert] { color: light-dark(#b22323, #ff9999); margin-top: 8px }
</style>
