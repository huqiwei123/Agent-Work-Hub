<script lang="ts">
import { ref } from 'vue'

// Keep the toolbar state across notes and split panes in this window.
const formatCollapsed = ref(false)
</script>

<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, shallowReactive, shallowRef, toRaw, triggerRef, watch } from 'vue'
import { Editor, Node, ResizableNodeView, type JSONContent } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { NodeSelection, Plugin, type Transaction } from '@tiptap/pm/state'
import { StarterKit } from '@tiptap/starter-kit'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { DragHandle } from '@tiptap/extension-drag-handle'
import {
  BetweenHorizontalEnd, BetweenHorizontalStart, BetweenVerticalEnd, BetweenVerticalStart, Columns3,
  Captions, ChevronsLeft, ChevronsRight, Link2, Paperclip, MessageSquarePlus, PanelTop, Rows3, Smile, Sticker, Table2, TableCellsMerge, TableCellsSplit, Trash2,
} from 'lucide-vue-next'
import { mediaKey, type BoardReference, type NotebookOutline } from '../../packages/shared/creative'
import BoardCard from './BoardCard.vue'
import PhotoViewer, { type PreviewImage } from '../../packages/ui/PhotoViewer.vue'
import { localEdition } from './edition'
import WikiMenu from './WikiMenu.vue'
import WikiReference from './WikiReference.vue'
import { wikiNodes } from './wikiNodes'
import { blocks as wikiBlocks, navigation, type Block } from './wiki'
import EmojiPicker from './EmojiPicker.vue'
import { InlineEmoji } from './emoji'
import { NoteVisualBlock } from './noteVisualNode'
import { emojiTasksKey } from './emojiTasks'
import FindBar from './FindBar.vue'
import AnnotationEditor from './AnnotationEditor.vue'
import { Annotation, InlineCode } from './annotations'
import WritingAI from './WritingAI.vue'
import { label, newNote, type CustomEmoji, type Note } from './book'
import { cover, noteImage, storePhoto } from './art'
import { CodeBlock } from './codeBlock'
import { webLink } from './markdownTable'
import { pasteMarkdown } from './pasteMarkdown'
import { finishMarkdownLink, markdownLinkPlugin, normalizeMarkdownLinks } from './markdownLink'
import { mediaAlignAttribute, mediaControls, richBlocks, sources, type SourceType } from './richBlocks'
import RichDialog from './RichDialog.vue'
import BlockMenu from './BlockMenu.vue'
import { convertBlock, editableSource, sourceText, type BlockChoice } from './blockConversion'
import Colors from './Colors.vue'
import TableHandles from './TableHandles.vue'
import './richBlocks.css'
import { NotebookHighlight, selectedCells } from './tableHighlight'
import { marks, paragraphs } from './commands'
import { Columns } from './columns'
import { extendBlockSelection, startBlockDrag } from './blockDrop'
import { blockSelection } from './blockSelection'
import { foldPlugin } from './folding'
import { BlockIndent, blockTab } from './blockIndent'
import { exportNote } from './exportNote'
import { documentCount, selectionCount } from './statistics'
import { calloutNode, deleteBlankAfterList, insertCallout, typeText } from './editorInput'
import { calloutList, type CalloutStyle } from './callouts'
import I from './NoteIcon.vue'

const props = defineProps<{ note: Note; notes: Note[]; selected: boolean; encrypted: boolean; autoComplete: boolean; spellcheck: boolean; callouts: CalloutStyle[]; defaultCover: string }>()
const emit = defineEmits<{
  change: [body: JSONContent]; open: [id: string]; child: [note: Note]; notify: [text: string]
}>()
const root = ref<HTMLElement>()
const editor = shallowRef<Editor>()
const rich = ref<InstanceType<typeof RichDialog>>()
const blockMenu = ref<InstanceType<typeof BlockMenu>>()
const wiki = ref<InstanceType<typeof WikiMenu>>()
const emojiPicker = ref<InstanceType<typeof EmojiPicker>>()
const emojiTasks = inject(emojiTasksKey)!
const { views: wikiViews, extensions: wikiExtensions } = wikiNodes(() => props.notes)
const cells = computed(() => editor.value && selectedCells(editor.value.state.selection))
function markActive(e: Editor, key: string) {
  return key === 'highlight' && cells.value ? cells.value.highlighted : e.isActive(key)
}
function toggleFormat(e: Editor, key: string) {
  const chain = e.chain().focus()
  if (key === 'highlight') chain.toggleHighlight().run()
  else chain.toggleMark(key).run()
}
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
let pickedReference: BlockChoice | undefined
const referenceType = ref<'card' | 'syncBlock' | 'whiteboard'>('card')
const syncNote = shallowRef<Note>()
const nav = inject(navigation)!
const syncChoices = computed(() => syncNote.value ? wikiBlocks(syncNote.value.body)
  .filter(b => (b.kind + b.title).toLowerCase().includes(search.value.trim().toLowerCase())) : [])
let pickedPhoto: BlockChoice | undefined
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
  ['sticker', 'AI 贴图', '✦', '贴纸 动态 GIF'], ['whiteboard', '引用白板', 'board'],
  ['inlineMath', '行内公式', '∑', 'latex'], ['blockMath', '独立公式块', '∫', 'latex'],
  ['mermaid', 'Mermaid 图表', '◇', '流程图 时序图 架构图'], ['details', '折叠块', '▸', 'toggle'],
  ['attachment', '附件', '↥', '文件中心 PDF 音频 视频'], ['link', '网页链接', '↗'],
].filter(([key]) => !localEdition || !['attachment', 'whiteboard', 'sticker'].includes(key))
const callouts = computed(() => calloutList([...props.callouts, ...(props.note.calloutStyles ?? [])]))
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
  renderHTML({ node, HTMLAttributes }) {
    const target = props.notes.find(n => n.id === node.attrs.id)
    const image = cover(target?.cover)
    const title = target ? label(target) : '文档已删除或受保护'
    const attrs = { ...HTMLAttributes, 'data-card': node.attrs.id, class: 'page-card' }
    return ['button', attrs, ...(image ? [['img', { src: image, alt: '' }]] : []),
      ['span', title], ['b', { 'aria-hidden': 'true' }, '↗']]
  },
})
const gallery = shallowRef<{ items: PreviewImage[]; start: number }>()
function previewPhoto(event: MouseEvent) {
  const image = event.target
  if (!(image instanceof HTMLImageElement) || !image.matches('img.photo, img.nv-photo') ||
      event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  // Match the element, not its URL. The same image can occur more than once.
  const photos = Array.from(root.value!.querySelectorAll<HTMLImageElement>('img.photo, img.nv-photo'))
  const items = photos.map((p, i) => ({ src: p.src, name: p.alt || '正文图片 ' + (i + 1) }))
  gallery.value = { items, start: photos.indexOf(image) }
}
const Photo = Node.create({
  name: 'photo', group: 'block', atom: true, draggable: true,
  addAttributes: () => ({
    src: { default: '', rendered: false }, width: { default: null, rendered: false },
    caption: { default: '', rendered: false }, align: { default: 'center', rendered: false },
    mediaAlign: mediaAlignAttribute('left'),
  }),
  parseHTML: () => [{ tag: 'figure[data-photo]', getAttrs(el) {
    const src = el.dataset.photo
    const img = el.querySelector('img')
    if (!src || !cover(src)) return false
    return { src, width: Number(img?.getAttribute('width')) || null, caption: img?.alt ?? '', align: el.dataset.align }
  } }],
  renderHTML: ({ node, HTMLAttributes }) => ['figure', {
    ...HTMLAttributes, 'data-photo': node.attrs.src, 'data-align': node.attrs.align,
  }, ['img', { class: 'photo', src: cover(node.attrs.src), alt: node.attrs.caption, width: node.attrs.width }],
  ['figcaption', node.attrs.caption]],
  addNodeView: () => props => {
    const { node, editor, view, getPos } = props
    const img = document.createElement('img')
    img.className = 'photo'
    img.alt = ''
    img.title = '双击查看大图'
    img.src = cover(node.attrs.src)
    img.toggleAttribute('data-annotation', !!node.attrs.annotations?.length)
    const caption = document.createElement('figcaption')
    function updateCaption(attrs: typeof node.attrs) {
      caption.textContent = img.alt = attrs.caption || ''
      caption.dataset.align = attrs.align
    }
    updateCaption(node.attrs)
    const photo = new ResizableNodeView({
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
        updateCaption(next.attrs)
        updateAlignment(next.attrs.mediaAlign)
        img.toggleAttribute('data-annotation', !!next.attrs.annotations?.length)
        img.style.width = next.attrs.width ? next.attrs.width + 'px' : ''
        return true
      },
    })
    photo.dom.append(caption)
    const updateAlignment = mediaControls(photo.dom, props)
    return photo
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
  renderHTML: ({ node, HTMLAttributes }) => ['div', { ...HTMLAttributes, 'data-whiteboard': node.attrs.id }, '灵感白板'],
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
function syncReadOnly(e: Editor) {
  const locked = !!props.note.readOnly
  if (e.isEditable === locked) e.setEditable(!locked, false)
  // These native controls belong to node views outside the editable text surface.
  for (const control of e.view.dom.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input[type=checkbox], .code-tools select'))
    control.disabled = locked
  if (locked) {
    selectionMenu = ''
    popupOpen.value = false
    slash.value = undefined
    find.value?.close(false)
  }
}
watch(() => props.note.readOnly, () => syncReadOnly(editor.value!))
watch(() => props.spellcheck, () => {
  const e = editor.value
  if (e) e.view.updateState(e.state)
})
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
    if (pos !== undefined) {
      e.commands.setTextSelection(pos + 1)
      e.view.focus()
      const target = e.view.nodeDOM(pos)
      if (target instanceof HTMLElement) target.scrollIntoView({ block: 'start' })
    }
  }
  if (type !== 'notebook-menu' || !selectionMenu || payload.id !== selectionMenu) return
  selectionMenu = ''
  const e = editor.value!
  if (payload.group === 'copyPhoto') return copyPhoto(e)
  if (props.note.readOnly) return
  if (payload.group === 'mark') toggleFormat(e, payload.key)
  if (payload.group === 'clear') e.chain().focus().unsetAllMarks().run()
  if (payload.group === 'paragraph') apply(payload.key)
  if (payload.group === 'annotation') annotation.value?.open()
  if (payload.group === 'ai') ai.value?.start(payload.key)
})

function copyPhoto(e: Editor) {
  if (localEdition) return false
  const { selection } = e.state
  if (!(selection instanceof NodeSelection) || selection.node.type.name !== 'photo') return false
  // Other apps receive pixels. The editor can also restore the original width, alignment and caption.
  const html = e.view.serializeForClipboard(selection.content()).dom.innerHTML
  noteImage(selection.node.attrs.src, 'png')
    .then(png => window.awh.builtin('copyNoteImage', { png, html }))
    .catch(() => emit('notify', '图片复制失败，请重试'))
  return true
}
function selectPhoto(photo: Element) {
  const e = editor.value!
  const parent = photo.parentNode!
  e.commands.setNodeSelection(e.view.posAtDOM(parent, Array.from(parent.childNodes).indexOf(photo)))
}
function selectReadOnlyPhoto(event: MouseEvent) {
  if (!props.note.readOnly || !(event.target instanceof HTMLImageElement) || !event.target.matches('img.photo')) return
  const photo = event.target.closest('[data-node=photo]')
  if (!photo) return
  editor.value!.view.dom.focus({ preventScroll: true })
  selectPhoto(photo)
}
function contextMenu(event: MouseEvent) {
  if (localEdition) return
  const e = editor.value!
  if ((event.target as Element).closest('.block-in-selection, .ProseMirror-selectednoderange')) {
    if (props.note.readOnly) return
    event.preventDefault()
    return showMenu(e, false)
  }
  if (!props.note.readOnly && cells.value && (event.target as Element).closest('.selectedCell, .ProseMirror-selectednode')) {
    event.preventDefault()
    return showMenu(e, false)
  }
  const photo = (event.target as Element).closest('[data-node=photo]')
  if (photo) {
    event.preventDefault()
    selectPhoto(photo)
    return showMenu(e, true)
  }
  if (props.note.readOnly) return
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
    id: selectionMenu, photo, readOnly: !!props.note.readOnly,
    checked: marks.filter(([key]) => markActive(e, key)).map(([key]) => key),
    disabled: marks.filter(([key]) => key === 'highlight' ? !e.can().toggleHighlight() : !e.can().toggleMark(key)).map(([key]) => key),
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
function insertEmoji(emoji: string | CustomEmoji, triggered: boolean) {
  const e = editor.value
  if (!e?.isEditable || !props.selected || props.note.readOnly) return
  const { view } = e
  const { from, to } = view.state.selection
  const start = triggered ? from - 1 : from
  const tr = closeHistory(view.state.tr)
  if (typeof emoji === 'string') tr.insertText(emoji, start, to)
  else tr.replaceRangeWith(start, to, e.schema.nodes.inlineEmoji.create(emoji))
  view.dispatch(tr.scrollIntoView())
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
function pickDocument(note: Note) {
  if (referenceType.value !== 'syncBlock') return insertCard(note.id)
  syncNote.value = note
  search.value = ''
}
function pickSyncBlock(block: Block) {
  const note = syncNote.value
  if (!note || !pickedReference || !editor.value?.isEditable) return
  const blockId = nav.pin(note, block)
  if (!blockId) return emit('notify', '无法引用此块，请重新选择')
  pickedReference.accept([{ type: 'syncBlock', attrs: { id: note.id, blockId } }])
  picker.value?.close()
}
function insertCard(id: string, type: 'card' | 'whiteboard' = 'card') {
  const e = editor.value!
  const choice = pickedReference
  picker.value?.close()
  if (choice) return choice.accept([{ type: referenceType.value, attrs: { id } }])
  e.chain().focus().insertContent({ type, attrs: { id } }).run()
  // A second insertion would otherwise replace the selected whiteboard.
  if (type === 'whiteboard' && e.isActive(type)) {
    const { $to } = e.state.selection
    if ($to.nodeAfter?.isTextblock) e.commands.setTextSelection($to.pos + 1)
    else e.commands.insertContentAt($to.pos, { type: 'paragraph' })
  }
}
function changeType(action: string) {
  const e = editor.value!
  const selection = e.state.selection
  if (!e.isEditable || !(selection instanceof NodeSelection)) return
  const { from, node } = selection
  function commit(nodes?: JSONContent[]) {
    if (e.isDestroyed || !e.isEditable) return false
    const tr = convertBlock(e.state, { from, node }, action, nodes)
    if (!tr) {
      emit('notify', '当前块已变化或无法在此处转换')
      return false
    }
    e.view.dispatch(tr)
    e.commands.focus(undefined, { scrollIntoView: false })
    return true
  }
  const choice: BlockChoice = { accept: commit, text: editableSource(node) }
  switch (action) {
    case 'mermaid': case 'blockMath': case 'inlineMath': case 'attachment': case 'link':
      rich.value?.open(action, undefined, choice)
      break
    case 'image':
      pickedPhoto = choice
      file.value?.click()
      break
    case 'whiteboard': case 'card': case 'syncBlock':
      pickReference(action, choice)
      break
    case 'page': {
      const child = newNote(props.note.folder, undefined, props.defaultCover)
      child.title = sourceText(node).trim().split('\n')[0].slice(0, 100)
      const parent = selection.$from.parent
      child.body.content = [parent.type.isInGroup('list') ? parent.type.createChecked(parent.attrs, node).toJSON() : node.toJSON()]
      if (commit([{ type: 'card', attrs: { id: child.id } }])) emit('child', child)
      break
    }
    default: commit()
  }
}
function pickReference(type: typeof referenceType.value, choice?: BlockChoice) {
  referenceType.value = type
  syncNote.value = undefined
  pickedReference = choice
  search.value = ''
  pickingBoard.value = type === 'whiteboard'
  picker.value?.showModal()
}
function apply(type: string) {
  if (props.note.readOnly) return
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
    case 'inlineMath': case 'blockMath': case 'mermaid': case 'attachment': case 'link':
      rich.value?.open(type)
      break
    case 'details': cmd.setDetails().updateAttributes('details', { open: true }).run(); break
    case 'table': cmd.insertTable().run(); break
    case 'line': cmd.setHorizontalRule().run(); break
    case 'page': {
      const child = newNote(props.note.folder, undefined, props.defaultCover)
      insertCard(child.id)
      emit('child', child)
      break
    }
    case 'card': case 'whiteboard': pickReference(type); break
    case 'image': pickedPhoto = undefined; file.value?.click(); break
    case 'sticker': emojiPicker.value?.openSticker(); break
  }
}
async function addPhoto(f: File, choice?: BlockChoice) {
  const e = editor.value!
  try {
    const src = await storePhoto(f, localEdition || props.encrypted)
    if (e.isDestroyed || !e.isEditable) return
    const image = { type: 'photo', attrs: { src } }
    if (choice) choice.accept([image])
    else e.chain().focus().insertContent(image).run()
  } catch { emit('notify', '无法读取这张图片') }
}
async function dropPhotos(event: DragEvent) {
  const e = editor.value
  const data = event.dataTransfer
  if (!e || e.view.dragging || !data?.types.includes('Files')) return
  event.preventDefault()
  if (props.note.readOnly || !e.isEditable) {
    data.dropEffect = 'none'
    return
  }
  data.dropEffect = 'copy'
  if (event.type !== 'drop') return

  // Snapshot the files and drop point before the browser releases the drag data.
  const files = Array.from(data.files).filter(file => file.type.startsWith('image/') ||
    (!file.type && /\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(file.name)))
  if (!files.length) return emit('notify', '请拖入图片文件')
  const point = e.view.posAtCoords({ left: event.clientX, top: event.clientY })
  const rect = e.view.dom.getBoundingClientRect()
  let pos = point?.pos ?? (event.clientY < rect.top ? 0 : e.state.doc.content.size)
  const images: JSONContent[] = []
  // Keep the drop point aligned if the user edits while images are decoding.
  const map = ({ transaction }: { transaction: Transaction }) => { pos = transaction.mapping.map(pos) }
  e.on('transaction', map)
  try {
    for (const file of files) {
      try {
        const src = await storePhoto(file, localEdition || props.encrypted)
        images.push({ type: 'photo', attrs: { src } })
      } catch { /* Keep the other images in this drop. */ }
      if (e.isDestroyed || !e.isEditable || props.note.readOnly) return
    }
  } finally {
    e.off('transaction', map)
  }
  if (images.length) {
    e.view.dispatch(closeHistory(e.state.tr))
    e.chain().focus().insertContentAt(pos, images).run()
    e.view.dispatch(closeHistory(e.state.tr))
  }
  if (images.length < files.length) emit('notify', '有 ' + (files.length - images.length) + ' 张图片无法读取')
}
function choosePhoto(event: Event) {
  const input = event.target as HTMLInputElement
  if (input.files?.[0]) addPhoto(input.files[0], pickedPhoto)
  pickedPhoto = undefined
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
  let gripPos = -1
  // Capture before DragHandle replaces a nested selection with the single item under the grip.
  grip.addEventListener('dragstart', event => {
    const view = editor.value?.view
    if (!view || !startBlockDrag(view, event, gripPos)) return
    event.stopImmediatePropagation()
    grip.dataset.dragging = 'true'
  }, true)
  grip.onmouseleave = event => {
    if (grip.dataset.dragging !== 'true' && !root.value?.contains(event.relatedTarget as HTMLElement))
      editor.value?.commands.setMeta('hideDragHandle', true)
  }
  editor.value = new Editor({
    element: root.value,
    editable: !props.note.readOnly,
    content: toRaw(props.note.body),
    extensions: [
      StarterKit.configure({
        // These blocks can already accept a cursor. Don't recreate a deleted final paragraph.
        trailingNode: { notAfter: ['bulletList', 'orderedList', 'taskList', 'heading', 'blockquote'] },
        link: { autolink: true, defaultProtocol: 'https', linkOnPaste: true, openOnClick: false, isAllowedUri: webLink },
        code: false, codeBlock: false, dropcursor: { color: '#5592fa', width: 2 },
      }),
      BlockIndent, TaskList, TaskItem.configure({ nested: true, a11y: { checkboxLabel: node => node.textContent || '未命名任务' } }),
      NotebookHighlight.configure({ multicolor: true }), InlineCode, CodeBlock, Annotation, Card, Photo, Whiteboard, Columns, calloutNode(() => callouts.value),
      InlineEmoji, NoteVisualBlock, ...richBlocks,
      ...wikiExtensions,
      TableKit.configure({ table: { resizable: true, cellMinWidth: 72, allowTableNodeSelection: true } }),
      DragHandle.configure({
        nested: {
          edgeDetection: 'none', defaultRules: false,
          rules: [{
            id: 'notebook-blocks',
            evaluate: ({ node, parent }) => {
              if (parent?.type.isInGroup('list')) return 0
              if (node.type.isInGroup('list') || node.type.name === 'columns') return 1000
              return ['doc', 'column', 'detailsContent'].includes(parent?.type.name ?? '') ? 0 : 1000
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
          gripPos = node && typeof pos === 'number' ? pos : -1
          const kind = node?.type.name
          const listItem = kind === 'listItem' || kind === 'taskItem'
          if (listItem || (kind === 'heading' && typeof pos === 'number' && !editor.state.doc.resolve(pos).depth))
            grip.dataset.item = kind
          else delete grip.dataset.item
          grip.title = listItem ? '点击选中列表项，拖动排序' : '点击选中块，拖动排序'
          grip.title += '，Shift + 点击连续多选，右键更多操作'
          grip.oncontextmenu = node && typeof pos === 'number' ? event => {
            event.preventDefault()
            event.stopPropagation()
            if (editor.state.doc.nodeAt(pos) === node) blockMenu.value?.open(event, pos)
          } : null
          grip.onclick = node && typeof pos === 'number' ? event => {
            if (editor.state.doc.nodeAt(pos) !== node) return
            if (!event.shiftKey || !extendBlockSelection(editor.view, pos)) editor.commands.setNodeSelection(pos)
            editor.view.focus()
          } : null
        },
      }),
    ],
    editorProps: {
      attributes: () => ({
        role: 'textbox', 'aria-multiline': 'true', 'aria-label': '笔记正文',
        'aria-readonly': String(!!props.note.readOnly), spellcheck: String(props.spellcheck), tabindex: '0',
      }),
      scrollThreshold: { top: 8, right: 0, bottom: 85, left: 0 },
      scrollMargin: { top: 24, right: 0, bottom: 112, left: 0 },
      handleKeyDown(view, event) {
        if (props.note.readOnly) return false
        if (emojiPicker.value?.editorKey(event)) return true
        if ((event.key === 'ArrowRight' || event.key === 'Enter') && view.state.selection.$from.nodeAfter?.text?.startsWith(')') &&
            !event.isComposing && !view.composing && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
          // Skip the paired ')' on ArrowRight. Enter should still split the paragraph.
          const linked = finishMarkdownLink(view, ')')
          if (linked && event.key === 'ArrowRight') return true
        }
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
          rich.value?.open('link')
          return true
        }
        if (wiki.value?.keydown(event) || ai.value?.keydown(event) || menuKeys(event)) {
          if (event.key === 'Escape') event.stopPropagation()
          return true
        }
        return deleteBlankAfterList(view, event) || blockTab(view, event)
      },
      handleDOMEvents: {
        // DragHandle normally hides on every keystroke, including Shift over the grip.
        keydown: (_, event) => event.key === 'Shift' && grip.matches(':hover'),
        copy(_, event) {
          if (!copyPhoto(editor.value!)) return false
          event.preventDefault()
          return true
        },
        compositionend() {
          window.setTimeout(() => wiki.value?.update(), 30)
          return false
        },
        beforeinput(view, event) {
          if (props.note.readOnly) return false
          if (event.inputType !== 'insertText' || !event.data || event.isComposing || view.composing) return false
          if ((event.data === ':' || event.data === '：') && emojiPicker.value?.trigger(event.data)) {
            event.preventDefault()
            return true
          }
          if (typeText(editor.value!, event.data, callouts.value)) {
            // Typing over an auto-paired bracket only moves the caret.
            if (event.data === ']') wiki.value?.update()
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
      handlePaste: (_, event, slice) => {
        if (props.note.readOnly) return false
        // Chromium may also provide an image file for a rich multi-block clipboard.
        // Let ProseMirror paste the complete slice, including the original media attributes.
        if (event.clipboardData?.getData('text/html').includes('data-pm-slice')) return false
        if (slice.content.childCount === 1 && slice.content.firstChild?.type.name === 'photo') return false
        const image = event.clipboardData?.files[0]
        if (!image?.type.startsWith('image/')) return !!event.clipboardData && pasteMarkdown(editor.value!, event.clipboardData)
        addPhoto(image)
        return true
      },
      handleClickOn: (_, __, node, pos) => {
        if (Object.hasOwn(sources, node.type.name) && !props.note.readOnly) {
          rich.value?.open(node.type.name as SourceType, pos)
          return true
        }
        if (node.type.name !== 'card') return false
        if (props.notes.some(n => n.id === node.attrs.id)) emit('open', node.attrs.id)
        else emit('notify', '文档已删除或受保护')
        return true
      },
    },
    onFocus() { active.value = true },
    onBlur({ editor: e }) {
      active.value = false
      slash.value = undefined
      wiki.value?.dismiss()
      const { from, $from } = e.state.selection
      if (e.isEditable && $from.nodeAfter?.text?.startsWith(')')) {
        const tr = normalizeMarkdownLinks(e.state, from, from)
        if (tr) e.view.dispatch(tr)
      }
    },
    onUpdate({ editor: e, transaction }) {
      // Restoring a selection can append a trailing empty paragraph. It is not a user edit.
      if (props.note.readOnly || !transaction.docChanged) return
      selectionMenu = ''
      emit('change', e.getJSON())
      sendOutline(e, true)
      if (e.isFocused) {
        track(e)
        wiki.value?.update(!transaction.getMeta('history$'))
      }
    },
    onSelectionUpdate({ editor: e, transaction }) {
      emojiPicker.value?.dismiss()
      if (!transaction.docChanged) wiki.value?.dismiss()
      slash.value = undefined
      selectionMenu = ''
      if (!transaction.docChanged && positions.findLastIndex(pos => pos < e.state.selection.from) !== currentHeading)
        sendOutline(e)
    },
    onTransaction({ transaction, appendedTransactions }) {
      emojiTasks.map(props.note, transaction)
      for (const tr of appendedTransactions) emojiTasks.map(props.note, tr)
      triggerRef(editor)
    },
  })
  emojiTasks.resume(props.note)
  // Normalize the editor view without saving or changing the last-edited time on open.
  const links = normalizeMarkdownLinks(editor.value.state)
  if (links) editor.value.view.dispatch(links.setMeta('addToHistory', false).setMeta('preventUpdate', true))
  editor.value.registerPlugin(markdownLinkPlugin)
  editor.value.registerPlugin(blockSelection())
  // Also reject changes from commands and asynchronous callbacks. Selection, find
  // and section folding only change editor state and remain available.
  editor.value.registerPlugin(new Plugin({
    filterTransaction: tr => !tr.docChanged || !props.note.readOnly || !!tr.getMeta('notebookAnchor'),
  }))
  editor.value.registerPlugin(foldPlugin)
  syncReadOnly(editor.value)
  sendOutline(editor.value, true)
  document.addEventListener('scroll', scrollMenu, true)
})
onBeforeUnmount(() => {
  emojiTasks.suspend(props.note)
  off()
  document.removeEventListener('scroll', scrollMenu, true)
  editor.value?.destroy()
})
defineExpose({
  find,
  dropPhotos,
  characters: computed(() => editor.value ? documentCount(editor.value.state.doc) : 0),
  selectedCharacters: computed(() => editor.value && active.value ? selectionCount(editor.value.state.selection) : 0),
  getEditor: () => editor.value!,
  exportDocument(format: 'md' | 'pdf') {
    return exportNote(format, props.note, props.notes, editor.value!, (type, id) => {
      if (type === 'whiteboard') return '灵感白板 · ' + (previews.value.get(id)?.name ?? '白板不可用')
      const target = props.notes.find(n => n.id === id)
      return '关联文档 · ' + (target ? label(target) : '文档已删除或受保护')
    })
  },
  selection: computed(() => {
    const state = editor.value?.state
    if (!state || state.selection.empty) return ''
    const { from, to } = state.selection
    let picture = 0
    state.doc.nodesBetween(0, from, node => { if (node.type.name === 'photo' || node.type.name === 'inlineEmoji') picture++ })
    return state.doc.textBetween(from, to, '\n', node => {
      if (node.type.name === 'photo' || node.type.name === 'inlineEmoji') return '【图' + ++picture + '】'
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
  <div ref="root" class="writing" :class="{ blank: editor?.isEmpty }"
    @click="selectReadOnlyPhoto($event); previewPhoto($event)" @contextmenu="contextMenu"></div>
  <PhotoViewer v-if="gallery" v-bind="gallery" @close="gallery = undefined" />
  <template v-if="editor">
    <RichDialog v-if="!note.readOnly" ref="rich" :editor="editor" :encrypted="encrypted" />
    <BlockMenu v-if="!note.readOnly" ref="blockMenu" :editor="editor" :blocks="blocks" :callouts="callouts"
      @convert="changeType" @caption="rich?.open('photo', $event)" @notify="emit('notify', $event)" />
    <TableHandles v-if="!note.readOnly" :editor="editor" @notify="emit('notify', $event)" />
    <WikiMenu ref="wiki" :editor="editor" :notes="notes" :note="note" />
    <Teleport v-for="[key, item] in wikiViews" :key="key" :to="item.dom">
      <WikiReference :editor="editor" :notes="notes" :target="item.target" :sync="item.sync" />
    </Teleport>
  </template>
  <FindBar v-if="editor" ref="find" :editor="editor" :read-only="note.readOnly" />
  <AnnotationEditor v-if="editor && selected" ref="annotation" :editor="editor" :note="note" />
  <Teleport v-for="[key, target] in boardViews" :key="key" :to="target.dom">
    <BoardCard :board="previews.get(target.id)" :status="previewStatus" />
  </Teleport>
  <input ref="file" hidden type="file" accept="image/png,image/jpeg,image/webp" @change="choosePhoto" @cancel="pickedPhoto = undefined" />
  <div v-if="editor" v-show="!note.readOnly && selected && (active || popupOpen)" class="format-bar"
    role="toolbar" aria-label="格式" aria-orientation="vertical" @mousedown.prevent>
    <button class="format-toggle" :title="formatCollapsed ? '展开格式工具条' : '收起格式工具条'"
      :aria-expanded="!formatCollapsed" @click="formatCollapsed = !formatCollapsed">
      <ChevronsLeft v-if="formatCollapsed" :size="17" />
      <ChevronsRight v-else :size="17" />
    </button>
    <div v-show="!formatCollapsed" class="format-actions">
      <WritingAI v-if="!localEdition" ref="ai" :editor="editor" :automatic="autoComplete && !note.readOnly" :note="note" :notes="notes" @notify="emit('notify', $event)" />
      <button title="插入块" class="blue" @click="toggleMenu"><I name="plus" :size="20" /></button>
      <button title="添加批注" :disabled="!canAnnotate" @click="annotation?.open()"><MessageSquarePlus :size="18" /></button>
      <i />
      <button v-for="[key, name, icon] in marks" :key="key" :title="name" :aria-pressed="markActive(editor, key)"
        @click="toggleFormat(editor, key)">
        <span v-if="icon.length === 1" :class="key">{{ icon }}</span><I v-else :name="icon" />
      </button>
      <i />
      <Colors v-if="selected && !note.readOnly" :editor="editor" :in-table="!!cells || editor.isActive('table')"
        :cell-selection="!!cells" :color="editor.getAttributes('textStyle').color" @popup="popupOpen = $event" />
      <button title="网页链接" :aria-pressed="editor.isActive('link')" @click="apply('link')"><Link2 :size="18" /></button>
      <button title="任务清单" :aria-pressed="editor.isActive('taskList')" @click="apply('task')"><I name="tasks" /></button>
      <button title="插入表情" popovertarget="body-emoji"><Smile :size="18" /></button>
      <button v-if="!localEdition" title="AI 贴图" @click="apply('sticker')"><Sticker :size="18" /></button>
      <button v-if="editor.isActive('table')" title="表格操作" popovertarget="table-actions" class="blue"><Table2 :size="18" /></button>
      <button v-else title="插入表格" @click="apply('table')"><Table2 :size="18" /></button>
      <button title="图片" @click="apply('image')"><I name="image" /></button>
      <button v-if="editor.state.selection instanceof NodeSelection && editor.isActive('photo')" title="图片题注"
        @click="rich?.open('photo', editor.state.selection.from)"><Captions :size="18" /></button>
      <button v-if="!localEdition" title="附件" @click="apply('attachment')"><Paperclip :size="18" /></button>
      <button title="链接文档" @click="apply('card')"><I name="cards" /></button>
      <button v-if="!localEdition" title="引用白板" @click="apply('whiteboard')"><I name="board" /></button>
      <i />
      <button title="撤销" :disabled="!editor.can().undo()" @click="editor.chain().focus().undo().run()"><I name="undo" /></button>
      <button title="重做" :disabled="!editor.can().redo()" @click="editor.chain().focus().redo().run()"><I name="redo" /></button>
    </div>
  </div>
  <EmojiPicker v-if="selected && editor && !note.readOnly" id="body-emoji" ref="emojiPicker" :editor="editor"
    :inline="localEdition || encrypted" :note="note" @beforetoggle="popupOpen = $event.newState === 'open'" @pick="insertEmoji" />
  <div v-if="selected && !note.readOnly && editor?.isActive('table')" id="table-actions" ref="tableMenu" popover class="menu-panel"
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
  <dialog ref="picker" @close="pickingBoard = false; pickedReference = undefined">
    <h3>{{ pickingBoard ? '引用白板' : referenceType === 'syncBlock' ? '同步引用块' : '链接文档' }}</h3>
    <button v-if="syncNote" class="btn cut" @click="syncNote = undefined; search = ''">‹ {{ label(syncNote) }}</button>
    <input v-model="search" :placeholder="pickingBoard ? '搜索白板' : syncNote ? '搜索内容块' : '搜索文档'" autofocus />
    <div v-if="pickingBoard" class="places">
      <button v-for="b in matchingBoards" :key="b.id" class="r" @click="insertCard(b.id, 'whiteboard')">
        <I name="board" /><span class="sp cut">{{ b.name }}</span><small>{{ b.count }} 个元素</small>
      </button>
      <p v-if="!matchingBoards.length" class="muted">{{ listStatus }}</p>
    </div>
    <div v-else-if="syncNote" class="places">
      <button v-for="block in syncChoices" :key="block.path.join('.')" class="r" @click="pickSyncBlock(block)">
        <small>{{ block.kind }}</small><span class="cut">{{ block.title }}</span>
      </button>
      <p v-if="!syncChoices.length" class="muted">没有可引用的内容块</p>
    </div>
    <div v-else class="places">
      <button v-for="n in candidates" :key="n.id" class="r" @click="pickDocument(n)">
        <I name="file" /><span class="cut">{{ label(n) }}</span>
      </button>
      <p v-if="!candidates.length" class="muted">没有可链接的文档</p>
    </div>
    <button class="btn" @click="picker?.close()">取消</button>
  </dialog>
</template>
