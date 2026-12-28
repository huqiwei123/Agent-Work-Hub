<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { Copy, CopyPlus, ChevronRight, Captions, ChevronLeft, Check, MessageSquareQuote, Columns2, RefreshCw } from 'lucide-vue-next'
import type { Editor, JSONContent } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { blockType } from './blockConversion'
import type { Callout } from './callouts'
import I from './NoteIcon.vue'

const props = defineProps<{ editor: Editor; blocks: string[][]; callouts: Callout[] }>()
const emit = defineEmits<{ convert: [key: string]; caption: [pos: number]; notify: [message: string] }>()
const menu = ref<HTMLElement>()
const kind = ref('')
const screen = ref<'main' | 'types' | 'callouts'>('main')
const current = ref('')
async function show(next: typeof screen.value) {
  screen.value = next
  await nextTick()
  menu.value?.scrollTo(0, 0)
  menu.value?.querySelector('button')?.focus({ preventScroll: true })
}
let position = 0
function open(event: MouseEvent, pos: number) {
  const e = props.editor
  const node = e.state.doc.nodeAt(pos)
  if (!node || !e.isEditable) return
  position = pos
  kind.value = node.type.name
  screen.value = 'main'
  e.commands.setNodeSelection(pos)
  const selection = e.state.selection
  if (!(selection instanceof NodeSelection)) return
  current.value = blockType(selection)
  const panel = menu.value!
  panel.style.left = Math.max(6, Math.min(event.clientX, innerWidth - 316)) + 'px'
  panel.style.top = Math.max(6, Math.min(event.clientY, innerHeight - 464)) + 'px'
  panel.showPopover()
}
function duplicateJSON(node: JSONContent) {
  if (node.attrs) {
    delete node.attrs.anchor
    delete node.attrs.annotations
  }
  if (node.marks) node.marks = node.marks.filter(mark => mark.type !== 'annotation')
  node.content?.forEach(duplicateJSON)
  return node
}
function run(action: string) {
  menu.value?.hidePopover()
  const e = props.editor
  const selection = e.state.selection
  if (!e.isEditable || !(selection instanceof NodeSelection) || selection.from !== position) return
  const { node, to } = selection
  e.view.focus()
  if (action === 'copy') {
    if (!document.execCommand('copy')) emit('notify', '复制失败，请使用快捷键复制')
  } else if (action === 'duplicate') {
    const tr = e.state.tr.insert(to, e.schema.nodeFromJSON(duplicateJSON(node.toJSON())))
    e.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, to)).scrollIntoView())
  } else if (action === 'photo') emit('caption', position)
  else if (action !== current.value) emit('convert', action)
}
defineExpose({ open })
</script>

<template>
  <div ref="menu" popover class="menu-panel block-menu" :class="{ choosing: screen !== 'main' }" @mousedown.prevent @keydown.esc.stop>
    <template v-if="screen === 'main'">
      <button @click="run('copy')"><Copy :size="16" />复制块</button>
      <button @click="run('duplicate')"><CopyPlus :size="16" />重复块</button>
      <button v-if="kind === 'photo'" @click="run('photo')"><Captions :size="16" />图片题注</button>
      <button @click="show('types')">
        <RefreshCw :size="16" />转换类型<ChevronRight class="end" :size="15" />
      </button>
    </template>
    <template v-else>
      <button class="back" @click="show(screen === 'types' ? 'main' : 'types')">
        <ChevronLeft :size="16" />{{ screen === 'types' ? '转换类型' : '提示块' }}
      </button>
      <div v-if="screen === 'types'" class="choices">
        <button v-for="[key, name, icon] in blocks" :key="key" :aria-label="name" :aria-pressed="current === key" @click="run(key)">
          <span aria-hidden="true"><I v-if="icon.length > 2" :name="icon" :size="16" /><template v-else>{{ icon }}</template></span>
          {{ name }}<Check v-if="current === key" class="end" :size="14" />
        </button>
        <button @click="show('callouts')"><MessageSquareQuote :size="16" />提示块<ChevronRight class="end" :size="14" /></button>
        <button @click="run('columns')"><Columns2 :size="16" />双栏</button>
        <button @click="run('syncBlock')"><RefreshCw :size="16" />同步引用块</button>
      </div>
      <div v-else class="choices">
        <button v-for="item in callouts" :key="item.name" :title="item.name" @click="run('callout:' + item.name)">
          <component :is="item.icon" :color="item.color" :size="16" /><b class="cut">{{ item.label === '自定义' ? item.name : item.label }}</b>
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.block-menu { position: fixed; inset: auto; margin: 0; width: 190px; max-height: min(452px, 100vh - 12px); overflow-y: auto }
.block-menu.choosing { width: min(310px, 100vw - 12px) }
.end { margin-left: auto }
.choices { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2px }
.choices button { display: flex; align-items: center; gap: 7px; min-width: 0; padding: 7px 8px; border-radius: 7px; font-size: 13px }
.choices button:hover, .choices button:focus-visible { background: var(--menu-hover) }
.choices button[aria-pressed=true] { color: var(--blue) }
.choices span { width: 16px; display: grid; place-items: center; font-size: 12px; font-weight: 600 }
.choices b { font-weight: 400 }
.back { color: var(--muted); margin-bottom: 4px }
</style>
