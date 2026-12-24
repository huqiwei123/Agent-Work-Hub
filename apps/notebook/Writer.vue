<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowReactive, shallowRef, toRaw, triggerRef, watch } from 'vue'
import { Editor, Node, ResizableNodeView, type JSONContent } from '@tiptap/core'
import { StarterKit } from '@tiptap/starter-kit'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { Highlight } from '@tiptap/extension-highlight'
import { DragHandle } from '@tiptap/extension-drag-handle'
import { mediaKey, type BoardReference } from '../../packages/shared/creative'
import BoardCard from './BoardCard.vue'
import WritingAI from './WritingAI.vue'
import { label, newNote, type Note } from './book'
import { cover, readPhoto } from './art'
import { CodeBlock } from './codeBlock'
import { marks, paragraphs } from './commands'
import { Columns } from './columns'
import I from './NoteIcon.vue'

const props = defineProps<{ note: Note; notes: Note[]; roomFor: (src: string) => boolean; autoComplete: boolean }>()
const emit = defineEmits<{
  change: [body: JSONContent]; open: [id: string]; child: [note: Note]; notify: [text: string]
}>()
const root = ref<HTMLElement>()
const editor = shallowRef<Editor>()
const ai = ref<InstanceType<typeof WritingAI>>()
const file = ref<HTMLInputElement>()
const picker = ref<HTMLDialogElement>()
const search = ref('')
const pickingBoard = ref(false)
const boardList = shallowRef<BoardReference[]>([])
const listStatus = ref('')
const matchingBoards = computed(() => boardList.value.filter(b => b.name.toLowerCase().includes(search.value.trim().toLowerCase())))
const candidates = computed(() => props.notes.filter(n => n !== props.note && label(n).toLowerCase().includes(search.value.toLowerCase())))
const active = ref(false)
const menu = ref<HTMLElement>()
const slash = ref<{ from: number; to: number; query: string; above: boolean; x: number; y: number }>()
const index = ref(0)
const blocks = [
  ...paragraphs, ['line', '分隔线', 'min'],
  ['page', '新建子页面', 'file'], ['card', '链接文档', 'cards'], ['image', '图片', 'image'],
  ['whiteboard', '引用白板', 'board'],
]
const results = computed(() => blocks.filter(b => b.join(' ').toLowerCase().includes(slash.value?.query.toLowerCase() ?? '')))

const Card = Node.create({
  name: 'card', group: 'block', atom: true, draggable: true,
  addAttributes: () => ({ id: { default: '', rendered: false } }),
  parseHTML: () => [{ tag: 'button[data-card]', getAttrs: element => ({ id: element.dataset.card }) }],
  renderHTML({ node }) {
    const target = props.notes.find(n => n.id === node.attrs.id)
    const image = cover(target?.cover)
    const title = target ? label(target) : '文档已删除或受保护'
    const attrs = { 'data-card': node.attrs.id, class: 'page-card' }
    return ['button', attrs, ...(image ? [['img', { src: image, alt: '' }]] : []),
      ['span', title], ['b', { 'aria-hidden': 'true' }, '↗']]
  },
})
const Photo = Node.create({
  name: 'photo', group: 'block', atom: true, draggable: true,
  addAttributes: () => ({ src: { default: '', rendered: false }, width: { default: null } }),
  renderHTML: ({ node }) => ['img', { class: 'photo', src: cover(node.attrs.src), alt: '', width: node.attrs.width }],
  addNodeView: () => ({ node, editor, view, getPos }) => {
    const img = document.createElement('img')
    img.className = 'photo'
    img.alt = ''
    img.src = cover(node.attrs.src)
    return new ResizableNodeView({
      element: img, node, editor, getPos,
      options: {
        directions: ['top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'],
        min: { width: 48 }, preserveAspectRatio: true, className: { handle: 'photo-resize' },
      },
      onResize() { img.style.height = 'auto' },
      onCommit(width) {
        const pos = getPos()
        if (pos !== undefined) view.dispatch(view.state.tr.setNodeAttribute(pos, 'width', width))
      },
      onUpdate(next) {
        if (next.attrs.src !== node.attrs.src) return false
        img.style.width = next.attrs.width ? next.attrs.width + 'px' : ''
        return true
      },
    })
  },
})

// Keep the live drawing outside the document and its undo history.
const boardViews = shallowReactive(new Map<number, { dom: HTMLElement; id: string }>())
let viewKey = 0
const Whiteboard = Node.create({
  name: 'whiteboard', group: 'block', atom: true, draggable: true,
  addAttributes: () => ({ id: { default: '', rendered: false } }),
  parseHTML: () => [{ tag: 'div[data-whiteboard]', getAttrs: el =>
    mediaKey.test(el.dataset.whiteboard ?? '') ? { id: el.dataset.whiteboard } : false }],
  renderHTML: ({ node }) => ['div', { 'data-whiteboard': node.attrs.id }, '灵感白板'],
  addNodeView: () => ({ node }) => {
    const dom = document.createElement('div')
    dom.dataset.whiteboard = node.attrs.id
    const key = ++viewKey
    boardViews.set(key, { dom, id: node.attrs.id })
    return {
      dom,
      stopEvent: event => event.target instanceof Element && !!event.target.closest('button'),
      destroy: () => { boardViews.delete(key) },
    }
  },
})
const revision = ref(0)
const previews = shallowRef(new Map<string, BoardReference>())
const previewStatus = ref('')
watch([boardViews, revision], async (_, __, cleanup) => {
  const ids = [...new Set(Array.from(boardViews.values(), v => v.id))]
  if (!ids.length) {
    previews.value.clear()
    return
  }
  let stale = false
  cleanup(() => { stale = true })
  previewStatus.value = '正在读取白板…'
  try {
    const boards = await window.awh.builtin('whiteboards', ids)
    if (stale) return
    previews.value = new Map(boards.map(b => [b.id, b]))
    previewStatus.value = '白板已删除'
  } catch {
    if (stale) return
    previews.value = new Map()
    previewStatus.value = '无法读取白板'
  }
})
watch([pickingBoard, revision], async ([open], _, cleanup) => {
  if (!open) return
  let stale = false
  cleanup(() => { stale = true })
  boardList.value = []
  listStatus.value = '正在读取白板…'
  try {
    const list = await window.awh.builtin('whiteboards', null)
    if (stale) return
    boardList.value = list
    listStatus.value = list.length ? '没有匹配的白板' : '请先在「灵感白板」中创建白板'
  } catch {
    if (!stale) listStatus.value = '无法读取白板'
  }
})
let selectionMenu = ''
const off = window.awh.listen(({ type, payload }) => {
  if (type === 'whiteboards-changed') revision.value++
  if (type !== 'notebook-menu' || !selectionMenu || payload.id !== selectionMenu) return
  selectionMenu = ''
  const e = editor.value!
  if (payload.group === 'mark') e.chain().focus().toggleMark(payload.key).run()
  if (payload.group === 'clear') e.chain().focus().unsetAllMarks().run()
  if (payload.group === 'paragraph') apply(payload.key)
  if (payload.group === 'ai') ai.value?.start(payload.key)
})

function contextMenu(event: MouseEvent) {
  const e = editor.value!
  const selection = window.getSelection()
  if (!selection?.rangeCount || !selection.toString().trim()) return
  const range = selection.getRangeAt(0)
  if (!e.view.dom.contains(range.commonAncestorContainer)) return
  if (event.button === 2 && !Array.from(range.getClientRects()).some(rect =>
    event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom)) return
  event.preventDefault()
  // Chromium can deliver contextmenu before the editor gets selectionchange.
  const from = e.view.posAtDOM(range.startContainer, range.startOffset)
  const to = e.view.posAtDOM(range.endContainer, range.endOffset)
  if (from !== e.state.selection.from || to !== e.state.selection.to)
    e.commands.setTextSelection({ from, to })
  slash.value = undefined
  selectionMenu = crypto.randomUUID()
  window.awh.request('notebook-menu', {
    id: selectionMenu,
    checked: marks.filter(([key]) => e.isActive(key)).map(([key]) => key),
    disabled: marks.filter(([key]) => !e.can().toggleMark(key)).map(([key]) => key),
  })
}

function locate(from: number, to: number, query = '') {
  const box = editor.value!.view.coordsAtPos(from)
  const above = box.bottom > innerHeight / 2
  slash.value = { from, to, query, above, x: Math.max(8, Math.min(box.left, innerWidth - 230)), y: above ? box.top - 6 : box.bottom + 6 }
  index.value = 0
}
function track(e: Editor) {
  const { $from, empty, from } = e.state.selection
  const match = empty && !e.isActive('codeBlock') && $from.parent.textBetween(0, $from.parentOffset).match(/(?:^|\s)\/([^/\s]*)$/)
  if (match) locate(from - match[1].length - 1, from, match[1])
  else slash.value = undefined
}
function insertCard(id: string, type: 'card' | 'whiteboard' = 'card') {
  const e = editor.value!
  picker.value?.close()
  e.chain().focus().insertContent({ type, attrs: { id } }).run()
  // A second insertion would otherwise replace the selected whiteboard.
  if (type === 'whiteboard' && e.isActive(type)) {
    const { $to } = e.state.selection
    if ($to.nodeAfter?.isTextblock) e.commands.setTextSelection($to.pos + 1)
    else e.commands.insertContentAt($to.pos, { type: 'paragraph' })
  }
}
function apply(type: string) {
  const e = editor.value!
  const at = slash.value
  slash.value = undefined
  if (at && at.to !== at.from) e.commands.deleteRange(at)
  const cmd = e.chain().focus()
  switch (type) {
    case 'paragraph': cmd.clearNodes().run(); break
    case 'h1': case 'h2': case 'h3': cmd.toggleHeading({ level: Number(type[1]) as 1 | 2 | 3 }).run(); break
    case 'task': cmd.toggleTaskList().run(); break
    case 'bullet': cmd.toggleBulletList().run(); break
    case 'number': cmd.toggleOrderedList().run(); break
    case 'quote': cmd.toggleBlockquote().run(); break
    case 'code': cmd.toggleCodeBlock().run(); break
    case 'line': cmd.setHorizontalRule().run(); break
    case 'page': {
      const child = newNote(props.note.folder)
      insertCard(child.id)
      emit('child', child)
      break
    }
    case 'card': case 'whiteboard':
      search.value = ''
      pickingBoard.value = type === 'whiteboard'
      picker.value?.showModal()
      break
    case 'image': file.value?.click(); break
  }
}
async function addPhoto(f: File) {
  const e = editor.value!
  try {
    const src = await readPhoto(f)
    if (!e.isDestroyed && props.roomFor(src)) e.chain().focus().insertContent({ type: 'photo', attrs: { src } }).run()
  } catch { emit('notify', '无法读取这张图片') }
}
function choosePhoto(event: Event) {
  const input = event.target as HTMLInputElement
  if (input.files?.[0]) addPhoto(input.files[0])
  input.value = ''
}
function menuKeys(event: KeyboardEvent) {
  if (!slash.value || event.isComposing) return false
  const count = results.value.length
  if (event.key === 'Escape') slash.value = undefined
  else if (event.key === 'Enter' && count) apply(results.value[index.value][0])
  else if (count && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
    index.value = (index.value + (event.key === 'ArrowDown' ? 1 : -1) + count) % count
    nextTick(() => menu.value?.children[index.value]?.scrollIntoView({ block: 'nearest' }))
  } else return false
  return true
}
function toggleMenu() {
  if (slash.value) slash.value = undefined
  else {
    const { from } = editor.value!.state.selection
    locate(from, from)
  }
}
function dismiss(event: Event) {
  if (event.target instanceof HTMLElement && !menu.value?.contains(event.target)) slash.value = undefined
}
onMounted(() => {
  editor.value = new Editor({
    element: root.value,
    content: toRaw(props.note.body),
    extensions: [
      StarterKit.configure({ link: false, codeBlock: false, dropcursor: { color: '#5592fa', width: 2 } }),
      TaskList, TaskItem.configure({ nested: true, a11y: { checkboxLabel: node => node.textContent || '未命名任务' } }),
      Highlight, CodeBlock, Card, Photo, Whiteboard, Columns,
      DragHandle.configure({
        nested: {
          edgeDetection: 'none', defaultRules: false,
          rules: [{
            id: 'notebook-blocks',
            evaluate: ({ node, parent }) => node.type.name !== 'columns' &&
              (parent?.type.name === 'doc' || parent?.type.name === 'column') ? 0 : 1000,
          }],
        },
        render() {
          const grip = document.createElement('div')
          grip.className = 'block-grip'
          grip.title = '拖动块'
          grip.style.visibility = 'hidden'
          return grip
        },
      }),
    ],
    editorProps: {
      attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': '笔记正文' },
      scrollThreshold: { top: 8, right: 0, bottom: 85, left: 0 },
      scrollMargin: { top: 24, right: 0, bottom: 112, left: 0 },
      handleKeyDown: (_, event) => ai.value?.keydown(event) || menuKeys(event),
      handleDOMEvents: {
        beforeinput(view, event) {
          // Highlighting can replace the text DOM between Chromium's line-by-line edits.
          if (event.inputType !== 'insertText' || !event.data?.includes('\n')) return false
          const { $from, $to } = view.state.selection
          if ($from.parent.type.name !== 'codeBlock' || !$from.sameParent($to)) return false
          event.preventDefault()
          view.dispatch(view.state.tr.insertText(event.data).scrollIntoView())
          return true
        },
      },
      handlePaste: (_, event) => {
        const image = event.clipboardData?.files[0]
        if (!image?.type.startsWith('image/')) return false
        addPhoto(image)
        return true
      },
      handleClickOn: (_, __, node) => {
        if (node.type.name !== 'card') return false
        if (props.notes.some(n => n.id === node.attrs.id)) emit('open', node.attrs.id)
        else emit('notify', '文档已删除或受保护')
        return true
      },
    },
    onFocus() { active.value = true },
    onBlur() { active.value = false; slash.value = undefined },
    onUpdate({ editor: e }) {
      selectionMenu = ''
      emit('change', e.getJSON())
      track(e)
    },
    onSelectionUpdate() { slash.value = undefined; selectionMenu = '' },
    onTransaction() { triggerRef(editor) },
  })
  document.addEventListener('scroll', dismiss, true)
})
onBeforeUnmount(() => {
  off()
  document.removeEventListener('scroll', dismiss, true)
  editor.value?.destroy()
})
defineExpose({
  focus() {
    // Move focus synchronously so typing immediately after Enter reaches the body.
    editor.value?.commands.focus('start')
    editor.value?.view.focus()
  },
})
</script>

<template>
  <div ref="root" class="writing" :class="{ blank: editor?.isEmpty }" @contextmenu="contextMenu"></div>
  <Teleport v-for="[key, target] in boardViews" :key="key" :to="target.dom">
    <BoardCard :board="previews.get(target.id)" :status="previewStatus" />
  </Teleport>
  <input ref="file" hidden type="file" accept="image/png,image/jpeg,image/webp" @change="choosePhoto" />
  <div v-if="editor" v-show="active" class="format-bar r" role="toolbar" aria-label="格式" @mousedown.prevent>
    <WritingAI ref="ai" :editor="editor" :automatic="autoComplete" :note="note" :notes="notes" @notify="emit('notify', $event)" />
    <button title="插入块" class="blue" @click="toggleMenu"><I name="plus" :size="20" /></button>
    <i />
    <button v-for="[key, name, icon] in marks" :key="key" :title="name" :aria-pressed="editor.isActive(key)"
      @click="editor.chain().focus().toggleMark(key).run()">
      <span v-if="icon.length === 1" :class="key">{{ icon }}</span><I v-else :name="icon" />
    </button>
    <i />
    <button title="任务清单" :aria-pressed="editor.isActive('taskList')" @click="apply('task')"><I name="tasks" /></button>
    <button title="图片" @click="apply('image')"><I name="image" /></button>
    <button title="链接文档" @click="apply('card')"><I name="cards" /></button>
    <button title="引用白板" @click="apply('whiteboard')"><I name="board" /></button>
    <i />
    <button title="撤销" :disabled="!editor.can().undo()" @click="editor.chain().focus().undo().run()"><I name="undo" /></button>
    <button title="重做" :disabled="!editor.can().redo()" @click="editor.chain().focus().redo().run()"><I name="redo" /></button>
  </div>
  <div v-if="slash && results.length" ref="menu" class="menu-panel slash" role="listbox" aria-label="插入块"
    :style="{ left: slash.x + 'px', top: slash.y + 'px', transform: !slash.above ? '' : 'translateY(-100%)' }"
    @mousedown.prevent>
    <button v-for="([key, name, icon], i) in results" :key="key" role="option" :aria-selected="index === i"
      @mousemove="index = i" @click="apply(key)">
      <span><I v-if="icon.length > 2" :name="icon" :size="16" /><template v-else>{{ icon }}</template></span>{{ name }}
    </button>
  </div>
  <dialog ref="picker" @close="pickingBoard = false">
    <h3>{{ pickingBoard ? '引用白板' : '链接文档' }}</h3>
    <input v-model="search" :placeholder="pickingBoard ? '搜索白板' : '搜索文档'" autofocus />
    <div v-if="pickingBoard" class="places">
      <button v-for="b in matchingBoards" :key="b.id" class="r" @click="insertCard(b.id, 'whiteboard')">
        <I name="board" /><span class="sp cut">{{ b.name }}</span><small>{{ b.count }} 个元素</small>
      </button>
      <p v-if="!matchingBoards.length" class="muted">{{ listStatus }}</p>
    </div>
    <div v-else class="places">
      <button v-for="n in candidates" :key="n.id" class="r" @click="insertCard(n.id)">
        <I name="file" /><span class="cut">{{ label(n) }}</span>
      </button>
      <p v-if="!candidates.length" class="muted">没有可链接的文档</p>
    </div>
    <button class="btn" @click="picker?.close()">取消</button>
  </dialog>
</template>
