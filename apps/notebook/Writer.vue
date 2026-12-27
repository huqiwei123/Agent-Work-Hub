<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowReactive, shallowRef, toRaw, triggerRef, watch } from 'vue'
import { Editor, Node, ResizableNodeView, type JSONContent } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { StarterKit } from '@tiptap/starter-kit'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { Highlight } from '@tiptap/extension-highlight'
import { DragHandle } from '@tiptap/extension-drag-handle'
import {
  BetweenHorizontalEnd, BetweenHorizontalStart, BetweenVerticalEnd, BetweenVerticalStart, Columns3,
  MessageSquarePlus, PanelTop, Rows3, Smile, Table2, TableCellsMerge, TableCellsSplit, Trash2,
} from 'lucide-vue-next'
import { mediaKey, type BoardReference, type NotebookOutline } from '../../packages/shared/creative'
import BoardCard from './BoardCard.vue'
import EmojiPicker from './EmojiPicker.vue'
import FindBar from './FindBar.vue'
import AnnotationEditor from './AnnotationEditor.vue'
import { Annotation, InlineCode } from './annotations'
import WritingAI from './WritingAI.vue'
import { label, newNote, type Note } from './book'
import { cover, readPhoto } from './art'
import { CodeBlock } from './codeBlock'
import { webLink } from './markdownTable'
import { marks, paragraphs } from './commands'
import { Columns } from './columns'
import { calloutNode, insertCallout, typeText } from './editorInput'
import { calloutList, type CalloutStyle } from './callouts'
import I from './NoteIcon.vue'

const props = defineProps<{ note: Note; notes: Note[]; selected: boolean; roomFor: (src: string) => boolean; autoComplete: boolean; callouts: CalloutStyle[]; defaultCover: string }>()
const emit = defineEmits<{
  change: [body: JSONContent]; open: [id: string]; child: [note: Note]; notify: [text: string]
}>()
const root = ref<HTMLElement>()
const editor = shallowRef<Editor>()
const canAnnotate = computed(() => {
  const selection = editor.value?.state.selection
  if (!selection || selection.empty) return false
  let supported = false
  selection.$from.doc.nodesBetween(selection.from, selection.to, node => {
    if (node.isText || node.type.name === 'photo') supported = true
    return !supported
  })
  return supported
})
const find = ref<InstanceType<typeof FindBar>>()
const annotation = ref<InstanceType<typeof AnnotationEditor>>()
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
const popupOpen = ref(false)
const tableMenu = ref<HTMLElement>()
const tableActions = [
  ['addRowBefore', '在上方插入行', BetweenHorizontalStart], ['addRowAfter', '在下方插入行', BetweenHorizontalEnd],
  ['deleteRow', '删除行', Rows3],
  ['addColumnBefore', '在左侧插入列', BetweenVerticalStart], ['addColumnAfter', '在右侧插入列', BetweenVerticalEnd],
  ['deleteColumn', '删除列', Columns3],
  ['toggleHeaderRow', '切换表头', PanelTop], ['mergeCells', '合并单元格', TableCellsMerge],
  ['splitCell', '拆分单元格', TableCellsSplit], ['deleteTable', '删除表格', Trash2],
] as const
const menu = ref<HTMLElement>()
const slash = ref<{ from: number; to: number; query: string; above: boolean; x: number; y: number }>()
const index = ref(0)
const blocks = [
  ...paragraphs, ['table', '表格', '▦'], ['line', '分隔线', 'min'],
  ['page', '新建子页面', 'file'], ['card', '链接文档', 'cards'], ['image', '图片', 'image'],
  ['whiteboard', '引用白板', 'board'],
]
const callouts = computed(() => calloutList(props.callouts))
const results = computed(() => {
  const query = slash.value?.query.toLowerCase() ?? ''
  const normal = blocks.filter(b => (b[0] !== 'table' || !editor.value?.isActive('table')) &&
    b.join(' ').toLowerCase().includes(query)).map(([key, name, icon]) => ({ key, name, icon, callout: undefined }))
  const match = query.match(/^quote(?:[(（][)）]?([^()（）]*)[)）]?)?$/)
  if (!match) return normal
  const term = match[1]?.trim() ?? ''
  return [...normal, ...callouts.value.filter(c => c.name.toLowerCase().includes(term) || c.label.includes(term))
    .map(c => ({ key: 'callout:' + c.name, name: c.name, icon: '', callout: c }))]
})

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
    img.toggleAttribute('data-annotation', !!node.attrs.annotations?.length)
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
        img.toggleAttribute('data-annotation', !!next.attrs.annotations?.length)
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
// Keep editor positions local. Ordinary paragraph edits can move every heading without changing the outline.
let positions: number[] = []
let headings: NotebookOutline['headings'] = []
let lastOutline = ''
let currentHeading = -1
function sendOutline(e: Editor, rebuild = false) {
  if (!props.selected) return
  if (rebuild) {
    positions = []
    headings = []
    e.state.doc.descendants((node, pos) => {
      if (node.type.name === 'heading') {
        positions.push(pos)
        headings.push({ level: node.attrs.level, text: node.textContent.trim() || '无标题' })
      }
      return !node.isTextblock
    })
  }
  const active = positions.findLastIndex(pos => pos < e.state.selection.from)
  const outline: NotebookOutline = { noteId: props.note.id, title: label(props.note), headings, active }
  const snapshot = JSON.stringify(outline)
  if (snapshot === lastOutline) return
  lastOutline = snapshot
  currentHeading = active
  window.awh.request('notebook-outline', outline)
}
watch(() => props.note.title, () => sendOutline(editor.value!))

let selectionMenu = ''
watch(() => props.selected, selected => {
  if (selected) return sendOutline(editor.value!, true)
  lastOutline = selectionMenu = ''
  popupOpen.value = false
  slash.value = undefined
  find.value?.close(false)
})
const off = window.awh.listen(({ type, payload }) => {
  if (type === 'whiteboards-changed') revision.value++
  if (!props.selected) return
  if (type === 'notebook-jump' && payload.noteId === props.note.id && !document.querySelector('dialog:modal')) {
    if (payload.index === -1) {
      root.value?.closest('article')?.querySelector('textarea')?.focus({ preventScroll: true })
      return root.value?.closest('.page-scroll')?.scrollTo(0, 0)
    }
    const pos = positions[payload.index]
    const e = editor.value!
    const target = pos !== undefined && e.view.nodeDOM(pos)
    if (target instanceof HTMLElement) {
      e.commands.setTextSelection(pos + 1)
      e.view.focus()
      target.scrollIntoView({ block: 'start' })
    }
  }
  if (type !== 'notebook-menu' || !selectionMenu || payload.id !== selectionMenu) return
  selectionMenu = ''
  const e = editor.value!
  if (payload.group === 'mark') e.chain().focus().toggleMark(payload.key).run()
  if (payload.group === 'clear') e.chain().focus().unsetAllMarks().run()
  if (payload.group === 'paragraph') apply(payload.key)
  if (payload.group === 'annotation') annotation.value?.open()
  if (payload.group === 'ai') ai.value?.start(payload.key)
})

function contextMenu(event: MouseEvent) {
  const e = editor.value!
  const photo = (event.target as Element).closest('[data-node=photo]')
  if (photo) {
    event.preventDefault()
    const parent = photo.parentNode!
    e.commands.setNodeSelection(e.view.posAtDOM(parent, Array.from(parent.childNodes).indexOf(photo)))
    return showMenu(e, true)
  }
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
  showMenu(e, false)
}
function showMenu(e: Editor, photo: boolean) {
  slash.value = undefined
  selectionMenu = crypto.randomUUID()
  window.awh.request('notebook-menu', {
    id: selectionMenu, photo,
    checked: marks.filter(([key]) => e.isActive(key)).map(([key]) => key),
    disabled: marks.filter(([key]) => !e.can().toggleMark(key)).map(([key]) => key),
  })
}

function menuPosition(from: number) {
  const box = editor.value!.view.coordsAtPos(from)
  const above = box.bottom > innerHeight / 2
  return { above, x: Math.max(8, Math.min(box.left, innerWidth - 230)), y: above ? box.top - 6 : box.bottom + 6 }
}
function locate(from: number, to: number, query = '') {
  slash.value = { from, to, query, ...menuPosition(from) }
  index.value = 0
}
function track(e: Editor) {
  const { $from, empty, from } = e.state.selection
  const match = empty && !e.isActive('codeBlock') && $from.parent.textBetween(0, $from.parentOffset, '', '\n')
    .match(/(?:^|\s)\/(quote[(（][)）]?[^/()（）\n]*[)）]?|[^/\s]*)$/i)
  if (match) locate(from - match[1].length - 1, from, match[1])
  else slash.value = undefined
}
function insertEmoji(emoji: string) {
  const { view } = editor.value!
  view.dispatch(closeHistory(view.state.tr).insertText(emoji).scrollIntoView())
  view.dispatch(closeHistory(view.state.tr))
  view.focus()
}
function editTable(action: typeof tableActions[number][0]) {
  tableMenu.value!.hidePopover()
  editor.value!.chain().focus()[action]().run()
}
function tableKeys(event: KeyboardEvent) {
  const step = { ArrowUp: -1, ArrowDown: 1 }[event.key]
  if (!step) return
  event.preventDefault()
  const buttons = Array.from(tableMenu.value!.querySelectorAll<HTMLButtonElement>('button:enabled'))
  const index = buttons.indexOf(event.target as HTMLButtonElement)
  buttons[(index + step + buttons.length) % buttons.length].focus()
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
  if (at && type.startsWith('callout:')) return insertCallout(e, at.from, at.to, type.slice(8))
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
    case 'table': cmd.insertTable().run(); break
    case 'line': cmd.setHorizontalRule().run(); break
    case 'page': {
      const child = newNote(props.note.folder, undefined, props.defaultCover)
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
  else if (event.key === 'Enter' && count) apply(results.value[index.value].key)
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
function scrollMenu(event: Event) {
  const at = slash.value
  if (!at || !(event.target instanceof HTMLElement) || menu.value?.contains(event.target)) return
  const pos = menuPosition(at.from)
  const bounds = event.target.getBoundingClientRect()
  if (pos.y < bounds.top || pos.y > bounds.bottom) slash.value = undefined
  else Object.assign(at, pos)
}
onMounted(() => {
  const grip = document.createElement('div')
  grip.className = 'block-grip'
  grip.style.visibility = 'hidden'
  grip.onmouseleave = event => {
    if (grip.dataset.dragging !== 'true' && !root.value?.contains(event.relatedTarget as HTMLElement))
      editor.value?.commands.setMeta('hideDragHandle', true)
  }
  editor.value = new Editor({
    element: root.value,
    content: toRaw(props.note.body),
    extensions: [
      StarterKit.configure({
        link: { autolink: false, linkOnPaste: false, shouldAutoLink: () => false, openOnClick: false, isAllowedUri: webLink },
        code: false, codeBlock: false, dropcursor: { color: '#5592fa', width: 2 },
      }),
      TaskList, TaskItem.configure({ nested: true, a11y: { checkboxLabel: node => node.textContent || '未命名任务' } }),
      Highlight, InlineCode, CodeBlock, Annotation, Card, Photo, Whiteboard, Columns, calloutNode(() => callouts.value),
      TableKit.configure({ table: { resizable: true, cellMinWidth: 72, allowTableNodeSelection: true } }),
      DragHandle.configure({
        nested: {
          edgeDetection: 'none', defaultRules: false,
          rules: [{
            id: 'notebook-blocks',
            evaluate: ({ node, parent }) => {
              if (parent?.type.isInGroup('list')) return 0
              if (node.type.isInGroup('list') || node.type.name === 'columns') return 1000
              return parent?.type.name === 'doc' || parent?.type.name === 'column' ? 0 : 1000
            },
          }],
        },
        render: () => grip,
        onElementDragEnd() {
          const e = editor.value
          if (!e || e.isDestroyed) return
          e.view.dragging = null
          e.commands.setMeta('hideDragHandle', true)
        },
        onNodeChange(target) {
          const { node, editor } = target
          // DragHandlePlugin supplies the position even though the extension omits it from its type.
          const pos = 'pos' in target ? target.pos : null
          const kind = node?.type.name
          if (kind === 'listItem' || kind === 'taskItem') grip.dataset.item = kind
          else delete grip.dataset.item
          grip.title = grip.dataset.item ? '点击选中列表项，拖动排序' : '点击选中块，拖动排序'
          grip.onclick = node && typeof pos === 'number' ? () => {
            if (editor.state.doc.nodeAt(pos) !== node) return
            editor.commands.setNodeSelection(pos)
            editor.view.focus()
          } : null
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
          if (event.inputType !== 'insertText' || !event.data || event.isComposing || view.composing) return false
          if (typeText(editor.value!, event.data, callouts.value)) {
            event.preventDefault()
            return true
          }
          // Highlighting can replace the text DOM between Chromium's line-by-line edits.
          if (!event.data.includes('\n')) return false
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
      sendOutline(e, true)
      if (e.isFocused) track(e)
    },
    onSelectionUpdate({ editor: e, transaction }) {
      slash.value = undefined
      selectionMenu = ''
      if (!transaction.docChanged && positions.findLastIndex(pos => pos < e.state.selection.from) !== currentHeading)
        sendOutline(e)
    },
    onTransaction() { triggerRef(editor) },
  })
  sendOutline(editor.value, true)
  document.addEventListener('scroll', scrollMenu, true)
})
onBeforeUnmount(() => {
  off()
  document.removeEventListener('scroll', scrollMenu, true)
  editor.value?.destroy()
})
defineExpose({
  find,
  selection: computed(() => {
    const state = editor.value?.state
    if (!state || state.selection.empty) return ''
    const { from, to } = state.selection
    let picture = 0
    state.doc.nodesBetween(0, from, node => { if (node.type.name === 'photo') picture++ })
    return state.doc.textBetween(from, to, '\n', node => {
      if (node.type.name === 'photo') return '【图' + ++picture + '】'
      if (node.type.name === 'card') return props.notes.find(n => n.id === node.attrs.id)?.title ?? '文档链接'
      return node.type.name === 'whiteboard' ? '引用白板' : '\n'
    })
  }),
  clearSelection() {
    const e = editor.value
    if (e) e.commands.setTextSelection(e.state.selection.to)
  },
  focus() {
    // Move focus synchronously so typing immediately after Enter reaches the body.
    editor.value?.commands.focus('start')
    editor.value?.view.focus()
  },
})
</script>

<template>
  <div ref="root" class="writing" :class="{ blank: editor?.isEmpty }" @contextmenu="contextMenu"></div>
  <FindBar v-if="editor" ref="find" :editor="editor" />
  <AnnotationEditor v-if="editor && selected" ref="annotation" :editor="editor" :note="note" />
  <Teleport v-for="[key, target] in boardViews" :key="key" :to="target.dom">
    <BoardCard :board="previews.get(target.id)" :status="previewStatus" />
  </Teleport>
  <input ref="file" hidden type="file" accept="image/png,image/jpeg,image/webp" @change="choosePhoto" />
  <div v-if="editor" v-show="selected && (active || popupOpen)" class="format-bar r" role="toolbar" aria-label="格式" @mousedown.prevent>
    <WritingAI ref="ai" :editor="editor" :automatic="autoComplete" :note="note" :notes="notes" @notify="emit('notify', $event)" />
    <button title="插入块" class="blue" @click="toggleMenu"><I name="plus" :size="20" /></button>
    <button title="添加批注" :disabled="!canAnnotate" @click="annotation?.open()"><MessageSquarePlus :size="18" /></button>
    <i />
    <button v-for="[key, name, icon] in marks" :key="key" :title="name" :aria-pressed="editor.isActive(key)"
      @click="editor.chain().focus().toggleMark(key).run()">
      <span v-if="icon.length === 1" :class="key">{{ icon }}</span><I v-else :name="icon" />
    </button>
    <i />
    <button title="任务清单" :aria-pressed="editor.isActive('taskList')" @click="apply('task')"><I name="tasks" /></button>
    <button title="插入表情" popovertarget="body-emoji"><Smile :size="18" /></button>
    <button v-if="editor.isActive('table')" title="表格操作" popovertarget="table-actions" class="blue"><Table2 :size="18" /></button>
    <button v-else title="插入表格" @click="apply('table')"><Table2 :size="18" /></button>
    <button title="图片" @click="apply('image')"><I name="image" /></button>
    <button title="链接文档" @click="apply('card')"><I name="cards" /></button>
    <button title="引用白板" @click="apply('whiteboard')"><I name="board" /></button>
    <i />
    <button title="撤销" :disabled="!editor.can().undo()" @click="editor.chain().focus().undo().run()"><I name="undo" /></button>
    <button title="重做" :disabled="!editor.can().redo()" @click="editor.chain().focus().redo().run()"><I name="redo" /></button>
  </div>
  <EmojiPicker v-if="selected && editor" id="body-emoji" :editor="editor" @beforetoggle="popupOpen = $event.newState === 'open'" @pick="insertEmoji" />
  <div v-if="selected && editor?.isActive('table')" id="table-actions" ref="tableMenu" popover class="menu-panel"
    @beforetoggle="popupOpen = $event.newState === 'open'" @keydown="tableKeys">
    <button v-for="([action, name, icon], i) in tableActions" :key="action" :autofocus="!i"
      :class="{ danger: action === 'deleteTable' }" :disabled="!editor.can()[action]()" @click="editTable(action)">
      <component :is="icon" :size="16" />{{ name }}
    </button>
  </div>
  <div v-if="slash && results.length" ref="menu" class="menu-panel slash" role="listbox" aria-label="插入块"
    :style="{ left: slash.x + 'px', top: slash.y + 'px', transform: !slash.above ? '' : 'translateY(-100%)' }"
    @mousedown.prevent>
    <button v-for="({ key, name, icon, callout }, i) in results" :key="key" role="option" :aria-selected="index === i"
      @mousemove="index = i" @click="apply(key)">
      <template v-if="callout">
        <span><component :is="callout.icon" :color="callout.color" :size="17" /></span>
        <b class="cut sp">{{ name }}</b><small>{{ callout.label }}</small>
      </template>
      <template v-else><span><I v-if="icon.length > 2" :name="icon" :size="16" /><template v-else>{{ icon }}</template></span>{{ name }}</template>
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
