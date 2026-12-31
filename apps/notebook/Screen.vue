<script setup lang="ts">
import { useNavigation } from '../../packages/sdk/navigation'
import { localEdition } from './edition'
import { modelLabels } from './modelLabels'
import { onWidget } from '../../packages/sdk/widget'
import { computed, nextTick, onMounted, onUnmounted, provide, reactive, ref, watch } from 'vue'
import { closeHistory } from '@tiptap/pm/history'
import { navigation, pinBlock } from './wiki'
import { revealSection } from './folding'
import { ArrowDownWideNarrow, ArrowUpNarrowWide, BookTemplate, Columns2, FileDown, FileLock2, FileText, FolderLock, FolderPlus, GripVertical, LockKeyhole, LockKeyholeOpen, Maximize, Minimize, Pin, PinOff, Sparkles, Upload } from 'lucide-vue-next'
import { notebookStorage, unlockFolder, type PrivateFolder } from './privateFolder'
import { scrollAtEdge, useSidebarSelection } from './sidebarSelection'
import { dayKey } from '../../packages/shared/model'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { splitEdge, type SplitEdge } from '../../packages/ui/splitEdge'
import SystemFontPicker from '../../packages/ui/SystemFontPicker.vue'
import { folderTaken, folderTree, fontSizes, label, moveFolder, newNote, noteFontSize, otherFolder, plain, readBook,
  removeFolder, reorderNotes, type Book, type FolderDrop, type FolderPath, type Note, type NoteTemplate, type SavedBook } from './book'
import FontSize from './FontSize.vue'
import NoteTags from './NoteTags.vue'
import { useTagTasks } from './tagTasks'
import { calloutList, type CalloutStyle } from './callouts'
import TemplatePicker from './TemplatePicker.vue'
import { makeTemplate, fromTemplate } from './templates'
import { cover, covers, names, noteImage, storePhoto } from './art'
import CoverTasks from './CoverTasks.vue'
import { customCover, notebookContent, pictureCount, referencedNotes } from './context'
import { assistantNote } from './assistantNote'
import { saveVisualPictures } from './noteVisualNode'
import { appendNoteBody, appendTarget, emptyNoteBody, noteCommand, noteTarget, replaceNoteText, type NoteCommand, type NoteScope } from './assistantTools'
import type { NotebookAppend } from '../../packages/shared/collaboration'
import { useAssistantPage } from '../../packages/sdk/assistantPage'
import { insertAfterBlock, noteBlocks } from './noteInsertion'
import { forgetPosition } from './readingPosition'
import { titlePageSize, type NotebookQuery, type ReadingPreview } from '../../packages/shared/agent'
import I from './NoteIcon.vue'
import NotePage from './NotePage.vue'
import { emojiLibrary, type EmojiLibrary } from './emoji'
import { emojiTasksKey, useEmojiTasks } from './emojiTasks'
import AnnualReview from './AnnualReview.vue'
import NoteCalendar from './NoteCalendar.vue'
import NoteTasks from './NoteTasks.vue'
import TrashList from './TrashList.vue'
import type { TaskStatus } from './taskList'
import { recordEdit, type CalendarMode } from './calendar'
import KnowledgeGraph from './KnowledgeGraph.vue'
import GraphSuggestions from './GraphSuggestions.vue'
import { withLink } from './graphSuggestions'
import './notebook.css'

const props = defineProps<{ items: SavedBook[]; save: (rows: Book[]) => Promise<boolean> }>()
const book = reactive(readBook(props.items[0]))
const storage = notebookStorage(book, props.save)
const unlocked = ref<PrivateFolder>()
const notes = computed(() => unlocked.value?.notes ?? book.notes)
const templates = computed(() => (unlocked.value ?? book).templates ?? [])
const live = computed(() => notes.value.filter(n => !n.deleted).sort((a, b) => b.changed - a.changed))
const allFolders = computed(() => [...folderTree(book.folders), otherFolder])
const byId = computed(() => new Map(allFolders.value.map(f => [f.id, f])))
// Only mark the selected folder. Restoring it preserves independently archived descendants.
const archiveRoots = computed(() => {
  const roots = new Map<string, FolderPath>()
  for (const f of allFolders.value) {
    const root = (f.parent && roots.get(f.parent)) || (f.archived && f)
    if (root) roots.set(f.id, root)
  }
  return roots
})
const folders = computed(() => allFolders.value.filter(f => !archiveRoots.value.has(f.id)))
const isArchived = (n: Note) => !!n.archived || (!unlocked.value && archiveRoots.value.has(n.folder))
const activeNotes = computed(() => live.value.filter(n => !isArchived(n)))
const ordered = computed(() => book.oldestFirst ? activeNotes.value.toReversed() : activeNotes.value)
const recentLimit = 8
function initShortcuts(scope: Book | PrivateFolder, current?: string) {
  // Keep existing shortcuts on upgrade, then change the order only on visits.
  const ids = Array.isArray(scope.recentIds) ? scope.recentIds : live.value.slice(0, recentLimit).map(n => n.id)
  const available = new Set(live.value.map(n => n.id))
  scope.recentIds = [...new Set(current ? [current, ...ids] : ids)].filter(id => available.has(id)).slice(0, recentLimit)
  scope.pinnedIds = Array.isArray(scope.pinnedIds) ? [...new Set(scope.pinnedIds)].filter(id => available.has(id)) : []
}
initShortcuts(book, book.current)
const activeById = computed(() => new Map(activeNotes.value.map(item => [item.id, item])))
function shortcutNotes(ids: string[] = []) {
  return ids.flatMap(id => activeById.value.get(id) ?? [])
}
const recent = computed(() => shortcutNotes((unlocked.value ?? book).recentIds))
const pinned = computed(() => shortcutNotes((unlocked.value ?? book).pinnedIds))
const shortcuts = computed(() => [
  { key: 'pinned', label: '常驻', collapsed: 'pinnedCollapsed', items: pinned.value },
  { key: 'recent', label: '最近访问', collapsed: 'recentCollapsed', items: recent.value },
] as const)
function toggleSidebarSection(key: 'foldersCollapsed' | 'pinnedCollapsed' | 'recentCollapsed') {
  book[key] = !book[key]
  if (book[key]) clearPicked()
  save()
}
function noteScope(item: Note) {
  return unlocked.value?.notes.includes(item) ? unlocked.value : book
}
function setPinned(items: Note[], add: boolean) {
  const scope = noteScope(items[0])
  const available = new Set(scope.notes)
  const ids = new Set(scope.pinnedIds)
  const before = ids.size
  for (const item of items) {
    if (!available.has(item) || item.deleted || isArchived(item)) continue
    if (add) ids.add(item.id)
    else ids.delete(item.id)
  }
  if (ids.size === before && !(add && book.pinnedCollapsed)) return
  if (add) book.pinnedCollapsed = false
  scope.pinnedIds = [...ids]
  save().then(ok => {
    if (ok) notify(add ? '已添加到常驻' : '已从常驻移除')
  })
}
function rememberVisit(item: Note) {
  const scope = unlocked.value ?? book
  if (scope.recentIds?.[0] === item.id && (unlocked.value || book.current === item.id)) return
  scope.recentIds = [item.id, ...recent.value.filter(n => n.id !== item.id).map(n => n.id)].slice(0, recentLimit)
  if (!unlocked.value) book.current = item.id
  save()
}
const destinations = [
  { id: 'all', name: '全部文档', icon: 'cards', color: '#4985ef' },
  { id: 'daily', name: '每日笔记', icon: 'calendar', color: '#e16068' },
  { id: 'graph', name: '知识图谱', icon: 'graph', color: '#438ec6' },
  { id: 'calendar', name: '日历视图', icon: 'calendarGrid', color: '#18a38d' },
  { id: 'annual', name: '年度笔记', icon: 'spark', color: '#9b70de' },
  { id: 'tasks', name: '任务', icon: 'tasks', color: '#23a58d' },
  { id: 'stars', name: '星标文档', icon: 'star', color: '#eaaa2b' },
  { id: 'archive', name: '归档', icon: 'archive', color: '#b78c65' },
]
let position = 0
const visit = (id: string) => ({
  id, position: position++, filter: '', tag: '', center: '',
  date: id === 'calendar' ? dayKey() : '', mode: 'month' as CalendarMode,
  taskStatus: 'todo' as TaskStatus, taskFolder: null as string | null, taskPage: 1,
})
const trail = ref([visit('all')])
if (book.notes.some(n => n.id === book.current && !n.deleted)) trail.value.push(visit(book.current))
const cursor = ref(trail.value.length - 1)
const current = computed(() => trail.value[cursor.value])
const route = computed(() => current.value.id)
const year = ref(new Date().getFullYear())
const autoComplete = ref(false)
const spellcheck = ref(false)
const outlineRuler = ref(false)
const floatingAssistant = ref(false)
const defaultCover = ref('ink')
const defaultFont = ref('')
const defaultSize = ref(fontSizes.base)
const preferredWidth = ref(0)
const callouts = ref<CalloutStyle[]>([])
const fonts = ref<{ family: string; label: string }[]>()
const fontStyles = ['默认', '衬线', '等宽']
function loadFonts() {
  window.awh.request('notebook-fonts', null)
}
onUnmounted(window.awh.listen(({ type, payload }) => {
  if (type === 'lock') lock()
  if (type === 'exit-fullscreen') focusMode.value = false
  if (type === 'notebook-find') openSearch(payload === true)
  if (type === 'notebook-fonts') fonts.value = payload
  if (type === 'notebook-models') modelLabels.value = payload
  if (type === (localEdition ? 'app-settings' : 'notebook-settings')) {
    spellcheck.value = payload.spellcheck === true
    outlineRuler.value = payload.outlineRuler === true
  }
  if (type === 'notebook-settings') {
    floatingAssistant.value = payload.floatingAssistant === true
    autoComplete.value = payload.autoComplete === true
    defaultCover.value = payload.cover ?? 'ink'
    defaultFont.value = payload.font
    defaultSize.value = noteFontSize(payload.fontSize)
    preferredWidth.value = payload.sidebarWidth || 0
    callouts.value = payload.callouts ?? []
  }
}))
const note = computed(() => live.value.find(n => n.id === route.value))
const focusMode = ref(false)
function setFocusMode(value: boolean) {
  if (value === focusMode.value || (value && !note.value)) return
  closePopup()
  focusMode.value = value
  if (!localEdition) window.awh.request('notebook-fullscreen', value)
}
const fontSize = computed(() => noteFontSize(note.value?.fontSize, defaultSize.value))
const customFont = computed(() => {
  const font = note.value?.font
  return font && !fontStyles.includes(font) ? font : ''
})
function fontFamily({ font }: Note) {
  const name = !font || font === '默认' ? defaultFont.value : fontStyles.includes(font) ? '' : font
  return name ? JSON.stringify(name) + ', var(--note-fallback)' : undefined
}
const noteCover = computed(() => cover(note.value?.cover))
const activePaper = computed(() => note.value && (note.value.paper || '随封面'))
const wide = computed(() => note.value?.wide ?? true)
const folder = computed(() => route.value.startsWith('f:') ? byId.value.get(route.value.slice(2)) : undefined)
const archiveRoot = computed(() => unlocked.value ? undefined : archiveRoots.value.get(folder.value?.id ?? note.value?.folder ?? ''))
const inArchive = computed(() => route.value === 'archive' || !!archiveRoot.value || !!note.value?.archived)
const folderScope = computed(() => {
  const id = folder.value?.id
  if (id === undefined) return
  return new Set(allFolders.value.filter(f => f.id === id || f.ancestors.some(a => a.id === id)).map(f => f.id))
})
const crumbs = computed(() => {
  if (unlocked.value) return []
  if (!note.value) return folder.value?.ancestors ?? []
  const parent = byId.value.get(note.value.folder) ?? otherFolder
  return [...parent.ancestors, parent]
})
const section = computed(() => {
  if (inArchive.value) return 'archive'
  if (note.value) return note.value.day ? 'daily' : ''
  if (route.value.startsWith('q:')) return 'search'
  return ['private', 'trash', 'stars', 'tasks', 'annual', 'graph', 'calendar'].includes(route.value) || folder.value ? route.value : 'all'
})
const trashLabel = computed(() => unlocked.value ? '加密文件夹 · 最近删除' : '最近删除')
const folderLabel = (name: string) => name === '加密文件夹' ? '加密文件夹（普通）' : name
const folderPath = (f: FolderPath) => [...f.ancestors, f].map(a => folderLabel(a.name)).join(' / ')
const expanded = reactive(new Set<string>())
const newItemFolder = ref('')
const folderFiles = computed(() => {
  const files = new Map<string, Note[]>(folders.value.map(f => ['f:' + f.id, []]))
  for (const item of unlocked.value ? book.notes : ordered.value) {
    if (!item.deleted && !item.archived) files.get('f:' + item.folder)?.push(item)
  }
  if (unlocked.value) files.set('private', ordered.value.slice())
  for (const [id, items] of files) {
    if (!items.some(n => n.folderOrder !== undefined)) continue
    const mode = book.folderSort?.[id]
    if (!mode) items.sort((a, b) => (a.folderOrder ?? Infinity) - (b.folderOrder ?? Infinity))
    else if ((mode === 'oldest') !== !!book.oldestFirst) items.reverse()
  }
  return files
})
const hasOrder = computed(() => folderFiles.value.get(section.value)?.some(n => n.folderOrder !== undefined))
const sortMode = computed(() => hasOrder.value ? book.folderSort?.[section.value] ?? 'manual'
  : book.oldestFirst ? 'oldest' : 'latest')
function cycleSort() {
  const id = section.value
  if (!hasOrder.value) book.oldestFirst = !book.oldestFirst
  else if (sortMode.value === 'oldest') delete book.folderSort?.[id]
  else {
    book.folderSort ??= {}
    book.folderSort[id] = sortMode.value === 'manual' ? 'latest' : 'oldest'
  }
  save()
}
const folderRows = computed(() => {
  const items = (id: string) => folderFiles.value.get('f:' + id)!
  const totals = new Map(folders.value.map(f => [f.id, items(f.id).length]))
  const parents = new Set(folders.value.map(f => f.parent))
  for (const f of folders.value) {
    for (const a of f.ancestors) totals.set(a.id, totals.get(a.id)! + items(f.id).length)
  }
  return [
    { id: 'private', key: null, label: '加密文件夹', depth: 0, children: false,
      count: unlocked.value ? ordered.value.length : undefined, items: folderFiles.value.get('private') ?? [] },
    ...folders.value.filter(f => f.ancestors.every(a => expanded.has('f:' + a.id))).map(f => ({
      id: 'f:' + f.id, key: f.id, label: folderLabel(f.name), depth: f.ancestors.length,
      children: parents.has(f.id), count: totals.get(f.id), items: items(f.id),
    })),
  ]
})
const heading = computed(() => section.value === 'private' ? '加密文件夹'
  : section.value === 'archive' ? folder.value?.name ?? (unlocked.value ? '加密文件夹 · 归档' : '归档')
  : section.value === 'trash' ? trashLabel.value : section.value === 'search' ? '搜索结果'
  : destinations.find(d => d.id === section.value)?.name ?? folderLabel(folder.value?.name ?? '全部文档'))
const query = ref('')
const listSearch = ref<HTMLInputElement>()
const keyword = computed(() => (section.value === 'search' ? query.value : current.value.filter).trim().toLowerCase())
const tagNames = computed(() => [...new Set(activeNotes.value.flatMap(n => n.tags ?? []))]
  .sort((a, b) => a.localeCompare(b, 'zh-CN')))
const activeTag = computed(() => current.value.tag && tagNames.value.includes(current.value.tag) ? current.value.tag : '')
const archiveFolders = computed(() => {
  if (unlocked.value || !inArchive.value) return []
  const parent = folder.value
  return allFolders.value.filter(f => {
    const root = archiveRoots.value.get(f.id)
    if (!root) return false
    if (!keyword.value) return parent ? f.parent === parent.id : root === f
    return (!parent || (f !== parent && folderScope.value?.has(f.id))) && f.name.toLowerCase().includes(keyword.value)
  })
})
const matches = computed(() => {
  if (section.value === 'trash') return notes.value.filter(n => n.deleted)
  let rows = ordered.value
  if (inArchive.value) {
    rows = live.value.filter(isArchived)
    if (!keyword.value) rows = rows.filter(n => folder.value ? n.folder === folder.value.id :
      unlocked.value || !archiveRoots.value.has(n.folder))
    if (book.oldestFirst) rows.reverse()
  }
  const ids = folderScope.value
  if (ids) rows = rows.filter(n => ids.has(n.folder))
  if (sortMode.value === 'manual') {
    const childNotes = folder.value ? rows.filter(n => n.folder !== folder.value!.id) : []
    rows = [...folderFiles.value.get(section.value)!, ...childNotes]
  } else if ((sortMode.value === 'oldest') !== !!book.oldestFirst) rows = rows.toReversed()
  if (section.value === 'stars') rows = rows.filter(n => n.star)
  if (activeTag.value) rows = rows.filter(n => n.tags?.includes(activeTag.value))
  const key = keyword.value
  if (key) {
    const tagOnly = key.startsWith('#')
    const term = tagOnly ? key.slice(1) : key
    rows = rows.filter(n => n.tags?.some(t => t.toLowerCase().includes(term)) ||
      (!tagOnly && (n.title + ' ' + plain(n.body)).toLowerCase().includes(key)))
  }
  return rows
})
const search = ref<HTMLInputElement>()
const scroll = ref<HTMLElement>()
const pages = ref<InstanceType<typeof NotePage>[]>([])
const activePage = computed(() => pages.value.find(p => p.id === route.value))
watch(focusMode, () => activePage.value?.preserveLine(), { flush: 'sync' })
const writer = computed(() => activePage.value?.writer)
const libraryEmojis: EmojiLibrary = {
  get items() { return (unlocked.value ?? book).emojis ?? [] },
  async update(items) {
    const scope = unlocked.value ?? book
    const previous = scope.emojis
    scope.emojis = items
    if (!await save()) {
      scope.emojis = previous
      throw Error('自定义表情未保存，请重试。')
    }
  },
}
provide(emojiLibrary, libraryEmojis)
provide(emojiTasksKey, useEmojiTasks(
  item => note.value === item ? writer.value?.getEditor() : undefined,
  item => libraryEmojis.update([item, ...libraryEmojis.items.filter(row => row.src !== item.src)]),
))
provide(navigation, {
  pin(source, block) {
    if (!live.value.includes(source)) return
    return pinBlock(source, block, pages.value.find(page => page.id === source.id)?.writer?.getEditor())
  },
  follow: ({ id, blockId }) => openBlock(id, blockId),
})
async function openBlock(id: string, target?: string | number) {
  if (!live.value.some(n => n.id === id)) return notify('文档已删除或受保护')
  show(id)
  if (target == null || target === '') return
  await nextTick()
  const page = pages.value.find(page => page.id === id)
  const view = page?.writer?.getEditor().view
  if (!view) return
  let pos = -1, taskIndex = 0
  view.state.doc.descendants((node, at) => {
    if (pos >= 0) return false
    const found = typeof target === 'number'
      ? node.type.name === 'taskItem' && taskIndex++ === target
      : node.attrs.anchor === target
    if (found) pos = at
    return pos < 0 && !node.isTextblock
  })
  if (pos < 0) return notify('引用的内容块已删除')
  page?.navigate()
  revealSection(view, pos)
  const el = view.nodeDOM(pos)
  if (el instanceof HTMLElement) {
    el.scrollIntoView({ block: 'center' })
    el.animate([{ backgroundColor: 'color-mix(in srgb, var(--blue) 20%, transparent)' }, { backgroundColor: 'transparent' }], 1400)
  }
}
const dialog = ref<HTMLDialogElement>()
const modal = ref<'新建文件夹' | '新建子文件夹' | '重命名文件夹' | '删除文件夹' | '永久删除' | '移动到' | '设置文件夹密码' | '解锁加密文件夹' | '移出加密文件夹' | '导出为 Markdown' | '导出为 PDF' | '保存为模板' | '新建文档'>()
const exporting = ref(false)
const folderParent = ref<string>()
const password = ref('')
const repeat = ref('')
const busy = ref(false)
const error = ref('')
const passwordPrompt = computed(() => modal.value === '设置文件夹密码' || modal.value === '解锁加密文件夹')
const draft = ref('')
const target = ref<Note>()
const deletion = ref<Note[]>([])
const transferGroup = ref<Note[]>()
const folderAction = computed(() => modal.value === '移出加密文件夹' ? '确认移出'
  : target.value ? '加密并移入' : modal.value === '设置文件夹密码' ? '设置密码' : '解锁')
const grid = ref(true)
const viewWidth = ref(window.innerWidth)
const compact = computed(() => viewWidth.value <= 730)
const libraryOpen = ref(!compact.value)
const splitLibrary = ref(false)
const libraryMin = computed(() => compact.value ? Math.min(280, viewWidth.value * .86)
  : Math.min(245, Math.max(206, viewWidth.value * .2)))
const libraryMax = computed(() => compact.value
  ? Math.max(libraryMin.value, Math.min(320, Math.floor(viewWidth.value / 2)))
  : Math.min(360, Math.floor(viewWidth.value / 3)))
const libraryWidth = computed(() => clampWidth(preferredWidth.value))
function clampWidth(value: number) {
  return Math.max(libraryMin.value, Math.min(libraryMax.value, Math.round(value)))
}
function saveWidth(value: number) {
  preferredWidth.value = value <= libraryMin.value ? 0 : clampWidth(value)
  window.awh.request('notebook-sidebar-width', preferredWidth.value)
}
function resizeLibrary(event: PointerEvent) {
  const handle = event.currentTarget as HTMLElement
  const original = preferredWidth.value
  const start = libraryWidth.value
  handle.setPointerCapture(event.pointerId)
  handle.onpointermove = e => { preferredWidth.value = start + e.clientX - event.clientX }
  handle.onlostpointercapture = () => {
    handle.onpointermove = handle.onlostpointercapture = null
    if (libraryWidth.value === start) preferredWidth.value = original
    else saveWidth(libraryWidth.value)
  }
}
const peerId = ref('')
const peer = computed(() => note.value && live.value.find(n => n.id === peerId.value && n !== note.value))
const stacked = ref(false)
const secondActive = ref(false)
const panes = computed(() => !note.value ? [] : !peer.value ? [note.value]
  : secondActive.value ? [peer.value, note.value] : [note.value, peer.value])
const sidebar = computed({
  get: () => peer.value ? splitLibrary.value : libraryOpen.value,
  set: value => {
    if (peer.value) splitLibrary.value = value
    else libraryOpen.value = value
  },
})
const ratio = ref(50)
const splitQuery = ref('')
const splitOpen = ref(false)
const candidates = computed(() => {
  const key = splitQuery.value.trim().toLowerCase()
  return activeNotes.value.filter(n => !panes.value.includes(n) && label(n).toLowerCase().includes(key))
})
function activate(item: Note) {
  if (item !== peer.value) return
  // Changing focus keeps both editors mounted and doesn't add a history entry.
  peerId.value = route.value
  secondActive.value = !secondActive.value
  current.value.id = item.id
  rememberVisit(item)
}
function choosePane(item: Note) {
  if (peer.value) show(item.id)
  else if (note.value) splitNote(item, note.value, 'right')
}
function isStacked(edge: SplitEdge) {
  return edge === 'top' || edge === 'bottom'
}
function splitNote(item: Note, other: Note, edge: SplitEdge) {
  if (item === other || !live.value.includes(item) || !live.value.includes(other)) return
  for (const page of pages.value) page.preserveLine()
  if (!peer.value || stacked.value !== isStacked(edge)) ratio.value = 50
  if (!peer.value) splitLibrary.value = false
  stacked.value = isStacked(edge)
  if (item === peer.value) activate(item)
  else {
    peerId.value = other.id
    if (item !== note.value) show(item.id)
  }
  secondActive.value = edge === 'right' || edge === 'bottom'
}
function closePane(item: Note) {
  if (item === note.value && peer.value) activate(peer.value)
  peerId.value = ''
  if (!unlocked.value) save()
}
function resizePanes(event: PointerEvent) {
  const divider = event.currentTarget as HTMLElement
  if (!divider.hasPointerCapture(event.pointerId)) return
  const box = divider.parentElement!.getBoundingClientRect()
  const offset = stacked.value ? (event.clientY - box.top) / box.height : (event.clientX - box.left) / box.width
  ratio.value = Math.min(70, Math.max(30, Math.round(offset * 100)))
}
function dividerKey(event: KeyboardEvent) {
  const keys = stacked.value ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight']
  if (!keys.includes(event.key)) return
  event.preventDefault()
  ratio.value = Math.max(30, Math.min(70, ratio.value + (event.key === keys[0] ? -5 : 5)))
}
watch([note, unlocked], ([item, folder], [, previous]) => {
  if (!item || folder !== previous) peerId.value = ''
  if (!item) {
    setFocusMode(false)
    window.awh.request('notebook-outline', null)
    window.awh.request('notebook-annotations', null)
  }
})
const status = ref('')
const message = ref('')
const scope = computed(() => {
  if (unlocked.value) return []
  if (note.value) return [note.value]
  const ids = folderScope.value
  if (ids) return (inArchive.value ? live.value : activeNotes.value).filter(n => ids.has(n.folder))
  return route.value === 'all' ? activeNotes.value : []
})
const reading = computed<ReadingPreview | null>(() => {
  if (unlocked.value || (!scope.value.length && route.value !== 'all' && !folder.value)) return null
  const item = note.value
  return {
    id: route.value, version: crypto.randomUUID(), title: item ? label(item) : heading.value,
    blankNote: !!item && !item.title.trim() && emptyNoteBody(item.body),
    count: item ? undefined : scope.value.length,
    pictures: item ? pictureCount(item.body) + Number(customCover(item.cover)) : 0,
    selection: item ? writer.value?.selection.slice(0, 180) ?? '' : '',
  }
})
// Keep target IDs and revisions local. A model can only name a note read in this turn.
const questions = new Map<string, NoteScope>()
function rememberQuestion(id: string, version: string, targets: Note[]) {
  questions.set(id, { version, revisions: new Map(targets.map(n => [n.id, n.changed])) })
  if (questions.size > 64) questions.delete(questions.keys().next().value!)
}
useAssistantPage((id, request) => {
  if (busy.value || unlocked.value || section.value === 'private') return { view: '当前笔记不可访问' }
  const preview = reading.value
  const item = note.value
  if (!item || !preview) return { view: heading.value }
  rememberQuestion(id, preview.version, [item])
  return { view: '当前笔记', title: label(item), selection: preview.selection,
    note: { id: item.id, readOnly: !!item.readOnly, blocks: noteBlocks(item.body, request) } }
})
watch(reading, value => {
  questions.clear()
  window.awh.request('notebook-context', value)
}, { immediate: true })
onUnmounted(window.awh.listen(async ({ type, payload }) => {
  if (type === 'notebook-clear-selection') return writer.value?.clearSelection()
  if (type === 'notebook-reference-options') {
    const notes = !reading.value || unlocked.value ? [] : live.value.filter(n => n !== note.value).map(n => {
      const folder = byId.value.get(n.folder)
      return { id: n.id, title: label(n), folder: folder ? folderPath(folder) : '其他' }
    })
    return window.awh.request('notebook-reference-options', { request: payload, notes })
  }
  if (type === 'notebook-open-source') {
    if (!busy.value && !unlocked.value && live.value.some(n => n.id === payload)) show(payload)
    else notify('这篇笔记已不可用')
  }
  if (type !== 'notebook-question') return
  const { id, turnId, version, query }: { id: string; turnId: string; version: string; query: NotebookQuery } = payload
  const preview = reading.value
  const current = () => reading.value?.version === version
  const reply = (data?: unknown) => window.awh.request('notebook-content', { id, data })
  if (!preview || !current()) return reply()
  if ('offset' in query) {
    if (note.value) return reply()
    return reply(scope.value.slice(query.offset, query.offset + titlePageSize).map(label))
  }
  try {
    const refs = 'references' in query ? query.references : undefined
    const linked = refs ? referencedNotes(live.value, refs, note.value?.id) : []
    const rows = refs ? (note.value ? [note.value, ...linked] : linked) : scope.value
    const links = new Map((note.value || refs ? live.value : scope.value).map(n => [n.id, label(n)]))
    const data = await notebookContent(preview.title, writer.value?.selection ?? '', rows, links,
      !note.value && 'picks' in query ? query : undefined, noteImage, current, refs)
    if (!current()) return reply()
    if (refs && referencedNotes(live.value, refs, note.value?.id).some((n, i) => n !== linked[i])) return reply()
    const sources = new Set(data.sources?.map(source => source.id))
    const targets = note.value ? [note.value] : scope.value.filter(n => sources.has(n.id))
    rememberQuestion(turnId, version, targets)
    reply(data)
  } catch {
    reply()
  }
}))
const formatDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })

let pending = Promise.resolve(true)
function save(changed?: Note) {
  if (changed) recordEdit(changed)
  status.value = '正在保存'
  const result = storage.save(unlocked.value).catch(() => false)
  pending = result
  result.then(ok => {
    if (result === pending) status.value = ok ? '' : '未保存，点击重试'
  })
  return result
}

async function applyNoteCommand(command: NoteCommand, turnId?: string, append?: NotebookAppend) {
  const { title, body, operation, documentTitle } = command
  if (append && (operation !== 'append' || documentTitle || turnId !== undefined)) throw Error('只能向指定笔记追加正文。')
  if (!await pending || busy.value || unlocked.value) throw Error('请先完成笔记本中的操作并退出加密文件夹。')
  const snapshot = turnId ? questions.get(turnId) : undefined
  if (turnId !== undefined) {
    questions.delete(turnId)
    if (!snapshot || snapshot.version !== reading.value?.version) throw Error('笔记或范围已变化，请重新提问。')
  }
  async function preparedBody() {
    const content = assistantNote(documentTitle || title, body, command.preserveLayout)
    await saveVisualPictures(content)
    if (!await pending || busy.value || unlocked.value || (snapshot && snapshot.version !== reading.value?.version))
      throw Error('笔记本状态已变化，请重新提问。')
    return content
  }
  async function createNote(content: Note['body']) {
    const destination = snapshot && !archiveRoot.value ? note.value?.folder ?? folder.value?.id : ''
    const item = newNote(destination, undefined, defaultCover.value)
    item.title = title
    item.body = content
    book.notes.push(item)
    if (!await save(item)) {
      book.notes = book.notes.filter(n => n.id !== item.id)
      throw Error('笔记保存失败。')
    }
    return '已新建笔记「' + title + '」'
  }
  if (operation === 'create') return createNote(await preparedBody())
  if (!snapshot && !append) throw Error('请在笔记助手侧栏中修改或删除笔记。')
  // Check permissions before importing any media and recheck revisions after asynchronous writes.
  let content
  if (operation === 'append' || operation === 'insertAfter' || operation === 'rewrite') {
    if (append) appendTarget(title, append, book.notes)
    else noteTarget(command, scope.value, snapshot!, !!note.value)
    content = await preparedBody()
  }
  const item = append ? appendTarget(title, append, book.notes) : noteTarget(command, scope.value, snapshot!, !!note.value)
  if (!item) return createNote(content!)
  if (operation === 'delete') {
    if (!await trash(item)) throw Error('未能删除笔记。')
    return '已将「' + title + '」移到最近删除。'
  }
  const before = { title: item.title, body: item.body, changed: item.changed, editDays: item.editDays }
  const editor = pages.value.find(page => page.id === item.id)?.writer?.getEditor()
  if (operation === 'rename') update(item, { title: body })
  else {
    let next = operation === 'replace' ? replaceNoteText(item.body, command.original, body) : content!
    if (operation === 'append') next = appendNoteBody(editor?.getJSON() ?? item.body, next)
    if (operation === 'insertAfter') next = insertAfterBlock(item.body, command.original, next)
    if (editor) {
      // Keep an assistant change separate from typing immediately before or after it.
      const previous = pending
      editor.view.dispatch(closeHistory(editor.state.tr))
      // The editor saves synchronously on update. Include the title in that same write.
      if (documentTitle) item.title = documentTitle
      try {
        if (!editor.commands.setContent(next, { errorOnInvalidContent: true }) || previous === pending)
          throw Error('正文未发生变化，请核对修改内容。')
      } catch (error) {
        item.title = before.title
        throw error
      }
      editor.view.dispatch(closeHistory(editor.state.tr))
    } else update(item, { title: documentTitle || item.title, body: next })
  }
  const write = pending
  if (!await write) {
    if (write === pending) {
      Object.assign(item, before)
      if (operation !== 'rename' && editor && !editor.isDestroyed)
        editor.commands.setContent(before.body, { emitUpdate: false })
    }
    throw Error('笔记保存失败，请检查当前内容。')
  }
  return operation === 'rename' ? '已将「' + title + '」改名为「' + body + '」' : '已更新笔记「' + label(item) + '」'
}
onUnmounted(window.awh.listen(async ({ type, payload }) => {
  if (type !== 'assistant-tool') return
  const { id } = payload
  try {
    const text = await applyNoteCommand(noteCommand(payload, !payload.append && reading.value?.blankNote), payload.turnId, payload.append)
    window.awh.request('assistant-result', { id, text })
  } catch (error) {
    window.awh.request('assistant-result', { id, error: (error as Error).message })
  }
}))

let epoch = 0
let idle = 0
function activity() {
  if (!unlocked.value && !passwordPrompt.value) return
  clearTimeout(idle)
  idle = window.setTimeout(lock, 5 * 60 * 1000)
}
function resetDialog() {
  transferGroup.value = undefined
  deletion.value = []
  modal.value = target.value = undefined
  password.value = repeat.value = error.value = draft.value = ''
}
function lock() {
  if (!unlocked.value && !passwordPrompt.value) return
  epoch++
  clearTimeout(idle)
  dialog.value?.close()
  resetDialog()
  if (!unlocked.value) return
  document.getElementById('notebook-print')?.remove()
  closePopup()
  endNoteDrag()
  expanded.delete('private')
  unlocked.value = undefined
  trail.value = [visit('all')]
  cursor.value = 0
  query.value = message.value = ''
}
function openPrivate(item?: Note) {
  if (unlocked.value) return show('private')
  ask(book.encrypted === undefined ? '设置文件夹密码' : '解锁加密文件夹', item)
  activity()
}
async function enterPrivate() {
  if (busy.value) return
  if (modal.value === '设置文件夹密码' && password.value !== repeat.value) {
    error.value = '两次输入的密码不一致'
    return
  }
  const version = epoch
  const item = target.value
  const moving = transferGroup.value ?? (item ? [item] : [])
  const leaving = modal.value === '移出加密文件夹'
  busy.value = true
  error.value = ''
  try {
    if (!await pending && (item || book.encrypted === undefined)) throw Error('请先重试保存未完成的更改')
    if (version !== epoch) return
    const folder = unlocked.value ?? await unlockFolder(password.value, book.encrypted)
    if (version !== epoch) return
    if (item || book.encrypted === undefined) await storage.transfer(folder, moving, leaving ? draft.value : undefined)
    if (!leaving) moving.forEach(n => forgetPosition(n))
    if (version !== epoch) return
    dialog.value?.close()
    if (leaving) {
      lock()
      show(item!.id)
    } else {
      unlocked.value = folder
      initShortcuts(unlocked.value)
      expanded.clear()
      expanded.add('private')
      trail.value = [visit('all'), visit('private')]
      cursor.value = 1
      show(item?.id ?? 'private')
      activity()
    }
  } catch (e) {
    if (version === epoch) error.value = (e as Error).message
  } finally {
    password.value = repeat.value = ''
    busy.value = false
    if (error.value) nextTick(() => dialog.value?.querySelector('input')?.focus())
  }
}
function relocate(item: Note, name: string) {
  if (unlocked.value) {
    ask('移出加密文件夹', item)
    draft.value = name
  } else {
    if (item.folder !== name) delete item.folderOrder
    item.folder = name
    save()
    dialog.value?.close()
  }
}
function closePopup() {
  document.querySelector<HTMLElement>(':popover-open')?.hidePopover()
}
function openGraph() {
  const id = note.value?.id ?? current.value.center
  show('graph')
  current.value.center = id || (unlocked.value ? '' : book.current)
}
async function connectNotes(source: Note, target: Note) {
  if (unlocked.value || section.value !== 'graph' || !live.value.includes(source) || !live.value.includes(target)) return false
  const body = withLink(source, target)
  if (!body) return false
  const previous = { body: source.body, changed: source.changed, editDays: source.editDays }
  update(source, { body })
  if (!await pending) {
    Object.assign(source, previous)
    save()
    return false
  }
  return true
}
function show(id: string, push = true) {
  if (unlocked.value && !['private', 'trash', 'archive', 'graph', 'calendar'].includes(id) && !id.startsWith('q:') &&
      !unlocked.value.notes.some(n => n.id === id)) lock()
  closePopup()
  if (!push) peerId.value = ''
  if (compact.value) sidebar.value = false
  if (peer.value?.id === id) return activate(peer.value)
  query.value = id.startsWith('q:') ? id.slice(2) : ''
  if (push && note.value && id === 'all' && trail.value[cursor.value - 1]?.id === id) {
    cursor.value--
  } else if (push && route.value !== id) {
    const next = visit(id)
    if (id === 'calendar' && note.value?.day) next.date = note.value.day
    trail.value.splice(cursor.value + 1, Infinity, next)
    cursor.value++
  }
  if (note.value) rememberVisit(note.value)
  if (scroll.value) scroll.value.scrollTop = 0
}
useNavigation(() => cursor.value > 0, () => cursor.value < trail.value.length - 1, travel,
  () => trail.value[cursor.value].position)
function travel(step: number) {
  cursor.value += step
  show(route.value, false)
}
function showTag(tag: string) {
  show(unlocked.value ? 'private' : 'all')
  current.value.filter = ''
  current.value.tag = tag
}
function add(item: Note, focus = true) {
  notes.value.push(item)
  show(item.id)
  if (focus) nextTick(() => activePage.value?.title?.focus())
}
function create(folderId?: string) {
  if (dialog.value?.open) return
  if (templates.value.length) ask('新建文档', undefined, folderId)
  else createFrom(undefined, folderId)
}
function createFrom(template?: NoteTemplate, folderId?: string) {
  if (folderId && (unlocked.value || !folders.value.some(f => f.id === folderId))) return
  const destination = folderId ?? (archiveRoot.value ? '' : note.value?.folder ?? folder.value?.id ?? '')
  if (template && !templates.value.includes(template)) return
  const item = template ? fromTemplate(template, destination) : newNote(destination, undefined, defaultCover.value)
  dialog.value?.close()
  if (folderId) {
    revealFolder(folderId)
    expanded.add('f:' + folderId)
  }
  add(item)
}
function saveTemplate(name: string) {
  const source = target.value
  if (!source || !live.value.includes(source)) return
  const styles = calloutList([...callouts.value, ...(source.calloutStyles ?? [])])
  const template = makeTemplate(source, name, defaultFont.value, defaultSize.value, styles)
  void changeTemplates([template, ...templates.value])
}
async function changeTemplates(next: NoteTemplate[]) {
  if (busy.value) return
  const scope = unlocked.value ?? book
  const previous = scope.templates
  busy.value = true
  scope.templates = next
  const ok = await save()
  busy.value = false
  if (!ok) {
    scope.templates = previous
    if (scope === (unlocked.value ?? book)) {
      error.value = '保存模板变更失败，请重试。'
      save()
    }
    return
  }
  if (scope !== (unlocked.value ?? book)) return
  error.value = ''
  if (modal.value === '保存为模板') {
    dialog.value?.close()
    notify('模板已保存')
  } else if (!next.length) dialog.value?.close()
}
function daily(day = dayKey()) {
  if (unlocked.value) lock()
  const existing = book.notes.find(n => n.day === day)
  if (existing?.deleted) {
    show('trash')
    notify('这一天的笔记在「最近删除」中，可以恢复。')
    return
  }
  const item = existing ?? newNote('', day, defaultCover.value)
  if (!existing) book.notes.push(item)
  show(item.id)
  if (!existing) nextTick(() => writer.value?.focus())
}
function update(n: Note, patch: Partial<Note>) {
  if (n.readOnly) return
  Object.assign(n, patch)
  save(n)
}
function toggleReadOnly(n: Note) {
  closePopup()
  n.readOnly = !n.readOnly
  save()
}
function toggleStar(n: Note) {
  n.star = !n.star
  save()
}
async function exportDocument(format: 'md' | 'pdf', confirmed = false) {
  const current = writer.value
  if (!current || !note.value || exporting.value) return
  if (unlocked.value && !confirmed) return ask(format === 'md' ? '导出为 Markdown' : '导出为 PDF', note.value)
  if (confirmed && target.value !== note.value) return
  dialog.value?.close()
  closePopup()
  exporting.value = true
  try {
    if (await current.exportDocument(format)) notify('文档已导出')
  } catch (e) {
    notify('导出失败，' + (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
  } finally {
    exporting.value = false
  }
}
function duplicate(n: Note) {
  const now = new Date()
  const item = { ...JSON.parse(JSON.stringify(n)), id: crypto.randomUUID(), day: undefined, folderOrder: undefined,
    archived: undefined, folder: archiveRoot.value ? '' : n.folder,
    title: label(n) + ' 副本', star: false, readOnly: false, changed: now.getTime(), createdDay: dayKey(now), editDays: undefined }
  add(item, false)
}
function setArchived(entry: Note | FolderPath, archived: boolean) {
  const item = 'body' in entry ? entry : book.folders.find(f => f.id === entry.id)
  if (!item) return
  if (archived) {
    const wasArchived = inArchive.value
    item.archived = true
    if (!unlocked.value && book.notes.some(n => n.id === book.current && isArchived(n))) book.current = ''
    if (peer.value && isArchived(peer.value)) peerId.value = ''
    if (!wasArchived && inArchive.value) {
      if (note.value && peer.value) closePane(note.value)
      else show('archive')
    }
  } else {
    delete item.archived
    if (!unlocked.value) revealFolder('body' in item ? item.folder : item.id)
  }
  save().then(ok => {
    if (ok) notify(archived ? '已移到「归档」' : '已恢复到原位置')
  })
}
function trash(n: Note) {
  const scope = noteScope(n)
  const { recentIds, pinnedIds } = scope
  const currentId = book.current
  scope.recentIds = scope.recentIds?.filter(id => id !== n.id)
  scope.pinnedIds = scope.pinnedIds?.filter(id => id !== n.id)
  const active = note.value === n
  const other = peer.value
  if (active && other) activate(other)
  if (active || n === other) peerId.value = ''
  n.deleted = true
  if (scope === book && book.current === n.id) book.current = ''
  if (active && !other) show(isArchived(n) ? 'archive' : unlocked.value ? 'private' : 'f:' + n.folder)
  return save().then(ok => {
    if (ok) notify('已移到「最近删除」')
    else {
      n.deleted = false
      scope.recentIds = recentIds
      scope.pinnedIds = pinnedIds
      if (scope === book && !book.current) book.current = currentId
      notify('删除失败，笔记已保留')
    }
    return ok
  })
}
function restore(n: Note) {
  n.deleted = false
  show(n.id)
}
function ask(action: typeof modal.value, n?: Note, parent?: string) {
  closePopup()
  target.value = n
  modal.value = action
  folderParent.value = action === '重命名文件夹' ? folder.value?.parent : parent
  draft.value = action === '重命名文件夹' ? folder.value!.name : ''
  nextTick(() => {
    dialog.value!.showModal()
    dialog.value!.querySelector('input')?.select()
  })
}
function askPurge(rows: Note[]) {
  if (!rows.length || busy.value) return
  deletion.value = rows.slice()
  ask('永久删除')
}
async function confirmPurge() {
  if (busy.value || section.value !== 'trash') return
  const rows = deletion.value
  const folder = unlocked.value
  const version = epoch
  busy.value = true
  error.value = ''
  try {
    if (!await pending) throw Error('请先重试保存未完成的更改。')
    if (version !== epoch || folder !== unlocked.value) return
    await storage.purge(rows, folder)
    if (!folder) rows.forEach(forgetPosition)
    if (version !== epoch) return
    dialog.value?.close()
    notify('已永久删除 ' + rows.length + ' 篇文档')
  } catch (e) {
    if (version === epoch) error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
function confirm() {
  const name = draft.value.trim()
  if (modal.value === '永久删除') return confirmPurge()
  if (modal.value === '删除文件夹') {
    const { id, parent } = folder.value!
    expanded.delete('f:' + id)
    removeFolder(book, id)
    show(parent ? 'f:' + parent : 'all')
  } else if (modal.value === '重命名文件夹') {
    book.folders.find(f => f.id === folder.value!.id)!.name = name
  } else {
    const id = crypto.randomUUID()
    book.folders.push({ id, name, parent: folderParent.value })
    book.foldersCollapsed = false
    revealFolder(id)
    show('f:' + id)
  }
  dialog.value!.close()
  save()
}
function revealFolder(id: string) {
  for (const parent of byId.value.get(id)!.ancestors) expanded.add('f:' + parent.id)
}
function toggleFolder(id: string, navigate = false) {
  if (id === 'private' && !unlocked.value) return openPrivate()
  if (id !== 'private' && unlocked.value) lock()
  if (expanded.has(id) && (!navigate || route.value === id)) expanded.delete(id)
  else expanded.add(id)
  if (navigate) show(id)
}
const duplicateName = computed(() => folderTaken(book.folders, draft.value.trim(), folderParent.value,
  modal.value === '重命名文件夹' ? folder.value?.id : undefined))
const { picked, marquee, begin, click: pickNote, clear: clearPicked } = useSidebarSelection()
watch([unlocked, sidebar, focusMode], clearPicked)
const noteMenu = ref<HTMLElement>()
const menuNote = ref<Note>()
const menuFromPinned = ref(false)
const menuPinned = computed(() => menuNote.value && noteScope(menuNote.value).pinnedIds?.includes(menuNote.value.id))
async function openNoteMenu(event: MouseEvent, item: Note, fromPinned = false) {
  closePopup()
  clearPicked()
  const row = event.currentTarget as HTMLElement
  const rect = row.getBoundingClientRect()
  const x = event.clientX || rect.left + 24
  const y = event.clientY || rect.bottom
  menuFromPinned.value = fromPinned
  menuNote.value = item
  await nextTick()
  const menu = noteMenu.value
  if (!menu || menuNote.value !== item) return
  menu.showPopover()
  menu.style.left = Math.max(6, Math.min(x, innerWidth - menu.offsetWidth - 6)) + 'px'
  menu.style.top = Math.max(6, Math.min(y, innerHeight - menu.offsetHeight - 6)) + 'px'
}
const noteDrag = ref<{
  item: Note; group?: Note[]; splitOnly: boolean; edge?: SplitEdge; splitTarget?: Note
  fromPinned?: boolean; overPinned?: boolean
  over?: string | null; anchor?: Note; tree?: boolean; after?: boolean
}>()
const previewRatio = computed(() => {
  const edge = noteDrag.value?.edge
  return peer.value && edge && stacked.value === isStacked(edge) ? ratio.value : 50
})
let dragPoint: { area: HTMLElement; x: number; y: number } | undefined
let dragFrame = 0
let lastFrame = 0
let hoverFolder: string | undefined
let hoverStart = 0
function stopDragAssist() {
  cancelAnimationFrame(dragFrame)
  dragFrame = 0
  dragPoint = undefined
  hoverFolder = undefined
}
function endNoteDrag() {
  stopDragAssist()
  noteDrag.value = undefined
}
function leaveDragArea(event: DragEvent) {
  const area = dragPoint?.area
  if (!area || area !== event.currentTarget) return
  if (event.relatedTarget instanceof Node && area.contains(event.relatedTarget)) return
  stopDragAssist()
}
function trackNoteDrag(event: DragEvent) {
  if (!noteDrag.value || noteDrag.value.splitOnly) return
  dragPoint = { area: event.currentTarget as HTMLElement, x: event.clientX, y: event.clientY }
  if (dragFrame) return
  lastFrame = 0
  dragFrame = requestAnimationFrame(advanceNoteDrag)
}
function advanceNoteDrag(now: number) {
  dragFrame = 0
  if (!dragPoint || !noteDrag.value) return
  const { area, x, y } = dragPoint
  const hit = document.elementFromPoint(x, y)
  if (!hit || !area.contains(hit)) return stopDragAssist()
  const elapsed = lastFrame ? Math.min(32, now - lastFrame) : 16
  lastFrame = now
  if (scrollAtEdge(area, y, elapsed)) {
    hoverFolder = undefined
    dragFrame = requestAnimationFrame(advanceNoteDrag)
    return
  }
  // Only expand once the same row has stayed under the pointer without scrolling.
  const id = hit.closest<HTMLElement>('[data-drag-folder]')?.dataset.dragFolder
  if (id !== hoverFolder) {
    hoverFolder = id
    hoverStart = now
  }
  if (!id || (id !== 'folders' && (expanded.has(id) || (id === 'private') !== !!unlocked.value))) return
  if (now - hoverStart < 500) dragFrame = requestAnimationFrame(advanceNoteDrag)
  else if (id === 'folders') toggleSidebarSection('foldersCollapsed')
  else expanded.add(id)
}
function startNoteDrag(event: DragEvent, item: Note, splitOnly = false) {
  stopDragAssist()
  event.dataTransfer!.effectAllowed = 'move'
  noteDrag.value = { item, splitOnly }
}
function startSidebarDrag(event: DragEvent, item: Note, fromPinned = false) {
  startNoteDrag(event, item)
  noteDrag.value!.fromPinned = fromPinned
  if (picked.value.size < 2 || !picked.value.has(item.id)) return
  const group = activeNotes.value.filter(n => picked.value.has(n.id))
  if (group.length !== picked.value.size || !group.includes(item)) {
    event.preventDefault()
    endNoteDrag()
    clearPicked()
    return
  }
  noteDrag.value!.group = group
  const badge = document.createElement('div')
  badge.className = 'block-drag-count'
  badge.textContent = `移动 ${group.length} 篇笔记`
  const row = event.currentTarget as HTMLElement
  row.closest('.library')!.append(badge)
  event.dataTransfer!.setDragImage(badge, 12, 12)
  requestAnimationFrame(() => badge.remove())
}
// A drag out of 常驻 only removes the shortcut, even over a folder, archive or editor.
function shortcutDrop(event: DragEvent) {
  const drag = noteDrag.value
  if (!drag || !(event.target instanceof Element)) return
  const inside = !!event.target.closest('.pinned-area')
  drag.overPinned = inside
  if (!inside && !drag.fromPinned) return
  event.stopPropagation()
  event.preventDefault()
  stopDragAssist()
  drag.anchor = drag.edge = drag.over = undefined
  if (event.dataTransfer) event.dataTransfer.dropEffect = inside && drag.fromPinned ? 'none' : 'move'
  if (event.type !== 'drop') return
  endNoteDrag()
  clearPicked()
  if (!inside || !drag.fromPinned) setPinned(drag.group ?? [drag.item], inside)
}
function splitDrop(event: DragEvent, target?: Note) {
  const drag = noteDrag.value
  if (!drag) return
  const other = target ?? (drag.item === note.value ? peer.value : note.value)
  const edge = other && other !== drag.item ? splitEdge(event, (event.currentTarget as HTMLElement).getBoundingClientRect()) : undefined
  drag.edge = edge
  drag.splitTarget = target
  drag.anchor = drag.over = undefined
  if (edge) event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = edge ? 'move' : 'none'
  if (event.type !== 'drop') return
  endNoteDrag()
  if (edge && other) {
    closePopup()
    splitNote(drag.item, other, edge)
  }
}
function leaveNoteTarget(event: DragEvent) {
  const drag = noteDrag.value
  if (!drag || (event.relatedTarget instanceof Node && (event.currentTarget as HTMLElement).contains(event.relatedTarget))) return
  drag.edge = undefined
  drag.anchor = undefined
}
function noteEdge(item: Note, tree: boolean) {
  const drag = noteDrag.value
  if (drag?.anchor === item && drag.tree === tree) return drag.after ? 'note-after' : 'note-before'
}
function sortNote(event: DragEvent, target: Note, treeId?: string) {
  const drag = noteDrag.value
  if (!drag || drag.splitOnly || drag.group || target === drag.item) return
  const id = treeId ?? section.value
  if (id !== (unlocked.value ? 'private' : 'f:' + drag.item.folder) || target.folder !== drag.item.folder) {
    // Folder sorting keeps its existing drop targets. Other collections can open a pair directly.
    if (!treeId) splitDrop(event, target)
    return
  }
  const items = folderFiles.value.get(id)!
  event.preventDefault()
  event.stopPropagation()
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const offset = !treeId && grid.value ? (event.clientX - box.left) / box.width : (event.clientY - box.top) / box.height
  drag.over = undefined
  drag.anchor = target
  drag.tree = !!treeId
  drag.after = Math.abs(offset - .5) < .05 ? items.indexOf(target) > items.indexOf(drag.item) : offset > .5
  if (event.type !== 'drop') return
  endNoteDrag()
  reorderNotes(items, drag.item, target, drag.after)
  delete book.folderSort?.[id]
  save()
}
function folderDrop(event: DragEvent, id: string | null) {
  const drag = noteDrag.value
  if (!drag) {
    if (id) sortFolder(event, byId.value.get(id)!)
    return
  }
  const items = drag.group ?? [drag.item]
  if (drag.splitOnly || items.every(n => id === (unlocked.value ? null : n.folder))) {
    drag.over = undefined
    return
  }
  event.preventDefault()
  drag.over = id
  if (event.type !== 'drop') return
  endNoteDrag()
  clearPicked()
  if (id === null || unlocked.value) {
    transferGroup.value = drag.group
    if (id === null) openPrivate(drag.item)
    else relocate(drag.item, id)
    return
  }
  const moved = items.filter(n => n.folder !== id)
  for (const n of moved) {
    delete n.folderOrder
    n.folder = id
  }
  const path = folderPath(byId.value.get(id)!)
  save().then(ok => {
    if (ok) notify((drag.group ? `已将 ${moved.length} 篇笔记移到` : '已移到') + '「' + path + '」')
  })
}
function leaveFolderTree(event: DragEvent) {
  if (event.relatedTarget instanceof Element && event.relatedTarget.closest('.folder-head, .folder-files')) return
  if (noteDrag.value) noteDrag.value.over = undefined
  if (folderDrag.value) folderDrag.value.over = undefined
}
const folderDrag = ref<{ from: string; over?: string; edge?: FolderDrop }>()
const archiveDrag = computed(() => {
  const drag = noteDrag.value
  if (drag) return !drag.fromPinned && !drag.splitOnly && !drag.group && live.value.includes(drag.item) && !isArchived(drag.item) ? drag.item : undefined
  if (folderDrag.value && !unlocked.value) return byId.value.get(folderDrag.value.from)
})
function dropArchive(event: DragEvent) {
  const entry = archiveDrag.value
  if (!entry) return
  event.preventDefault()
  if (event.type !== 'drop') return
  endNoteDrag()
  folderDrag.value = undefined
  setArchived(entry, true)
}
function startFolderDrag(event: DragEvent, id: string) {
  event.dataTransfer!.effectAllowed = 'move'
  folderDrag.value = { from: id }
}
function sortFolder(event: DragEvent, target: FolderPath) {
  const drag = folderDrag.value
  if (!drag || drag.from === target.id || target.ancestors.some(a => a.id === drag.from)) return
  event.preventDefault()
  const { top, height } = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const y = (event.clientY - top) / height
  drag.over = target.id
  drag.edge = y < .27 ? 'before' : y > .73 ? 'after' : 'inside'
  if (event.type !== 'drop') return
  folderDrag.value = undefined
  if (!moveFolder(book.folders, drag.from, target, drag.edge)) return notify('该位置已有同名文件夹')
  revealFolder(drag.from)
  save()
}
function runSearch() {
  const value = query.value.trim()
  if (value) {
    if (section.value !== 'search') {
      trail.value.splice(cursor.value + 1, Infinity, visit('q:' + value))
      cursor.value++
    } else trail.value[cursor.value].id = 'q:' + value
    if (scroll.value) scroll.value.scrollTop = 0
  } else if (section.value === 'search') {
    const keepSidebar = sidebar.value
    travel(-1)
    sidebar.value = keepSidebar
  }
}
function openSearch(library: boolean) {
  if (busy.value || document.querySelector('dialog[open]')) return
  closePopup()
  if (note.value && !library) return nextTick(() => writer.value?.find?.open())
  setFocusMode(false)
  if (listSearch.value) return listSearch.value.select()
  sidebar.value = true
  nextTick(() => search.value?.select())
}
function shortcut(e: KeyboardEvent) {
  if (e.isComposing) return
  if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key.toLowerCase() === 'f' || e.code === 'KeyF')) {
    e.preventDefault()
    return openSearch(e.shiftKey)
  }
  if (busy.value || document.querySelector('dialog[open], :popover-open')) return
  if (e.key === 'Escape' && (picked.value.size || marquee.value)) return clearPicked()
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') {
    e.preventDefault()
    create()
  }
  // ProseMirror cancels the browser default even when no editor popup handled Escape.
  if (e.key === 'Escape' && (!e.defaultPrevented || (focusMode.value && e.target === writer.value?.getEditor().view.dom))) {
    if (writer.value?.find?.close()) return
    if (focusMode.value) return setFocusMode(false)
    if (query.value) {
      query.value = ''
      runSearch()
    } else if (current.value.filter) current.value.filter = ''
    else if (activeTag.value) current.value.tag = ''
    else if (compact.value) sidebar.value = false
  }
}
function menuKey(e: KeyboardEvent) {
  const grid = (e.target as HTMLElement).closest('.cover-grid')
  const step = grid ? { ArrowDown: 3, ArrowUp: -3, ArrowRight: 1, ArrowLeft: -1 }[e.key]
    : { ArrowDown: 1, ArrowUp: -1 }[e.key]
  if (!step) return
  const rows = Array.from((e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button, input'))
  const i = rows.indexOf(document.activeElement as HTMLElement)
  e.preventDefault()
  rows[(i + step + rows.length) % rows.length]?.focus()
}
let timeout = 0
function notify(text: string) {
  message.value = text
  clearTimeout(timeout)
  timeout = window.setTimeout(() => message.value = '', 3600)
}
const { tasks: tagTasks, generate: generateTags, dismiss: dismissTag } = useTagTasks(book, busy, save)
const coverTasks = ref<InstanceType<typeof CoverTasks>>()
async function applyCover(item: Note, image: string) {
  if (item !== note.value || item.readOnly || item.deleted) throw Error('当前笔记已变化，请重新打开。')
  const src = await storePhoto(image, !!unlocked.value)
  if (item !== note.value || item.readOnly || item.deleted) throw Error('当前笔记已变化，请重新打开。')
  const previous = { cover: item.cover, paper: item.paper, changed: item.changed, editDays: item.editDays }
  update(item, { cover: src, paper: '随封面' })
  if (!await pending) {
    if (item.cover === src) {
      Object.assign(item, previous)
      save()
    }
    throw Error('封面保存失败，已保留原来的样式。')
  }
  notify('已应用封面与背景')
}
async function changeCover(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0], current = note.value
  if (!file || !current) return
  input.value = ''
  try {
    const src = await storePhoto(file, localEdition || !!unlocked.value)
    if (current === note.value && !current.readOnly && !current.deleted) update(current, { cover: src })
  } catch { notify('无法读取这张图片') }
}
function resize() {
  if (!focusMode.value) viewWidth.value = window.innerWidth
}
watch(compact, small => {
  if (focusMode.value) return
  libraryOpen.value = !small
  splitLibrary.value = false
})
onMounted(() => {
  if (!props.items.length) save()
  window.addEventListener('keydown', shortcut)
  window.addEventListener('keydown', activity)
  window.addEventListener('pointerdown', activity)
  window.addEventListener('resize', resize)
  if (localEdition) window.addEventListener('blur', lock)
})
onUnmounted(() => {
  stopDragAssist()
  clearTimeout(timeout)
  clearTimeout(idle)
  window.removeEventListener('keydown', shortcut)
  window.removeEventListener('keydown', activity)
  window.removeEventListener('pointerdown', activity)
  window.removeEventListener('resize', resize)
  if (localEdition) window.removeEventListener('blur', lock)
})
onWidget(({ action, id }) => {
  if (busy.value) return
  if (action === 'daily') daily()
  else if (action === 'new') create()
  else if (id && live.value.some(n => n.id === id)) show(id)
})
</script>

<template>
  <div class="notebook" :class="{ 'dragging-note': noteDrag, 'focus-mode': focusMode, 'floating-assistant': floatingAssistant }" @dragend.capture="endNoteDrag"
    @dragenter.capture="shortcutDrop" @dragover.capture="shortcutDrop" @drop.capture="stopDragAssist(); shortcutDrop($event)"
    @pointerdown.capture="begin">
    <div v-if="sidebar && !focusMode" class="shade" @click="sidebar = false"></div>
    <aside v-if="sidebar" v-show="!focusMode" class="library" :inert="busy" :style="{ width: libraryWidth + 'px' }">
      <div v-if="libraryMax > libraryMin" class="library-resize" role="separator" tabindex="0"
        aria-label="调整左侧栏宽度" aria-orientation="vertical" title="拖动调整宽度，双击恢复默认宽度"
        :aria-valuemin="libraryMin" :aria-valuemax="libraryMax" :aria-valuenow="libraryWidth"
        @pointerdown.left.prevent="resizeLibrary" @dblclick="saveWidth(0)"
        @keydown.left.prevent="saveWidth(libraryWidth - 16)" @keydown.right.prevent="saveWidth(libraryWidth + 16)"
        @keydown.home.prevent="saveWidth(0)" @keydown.end.prevent="saveWidth(libraryMax)" />
      <div class="r library-top">
        <img src="./icon.png" width="25" alt="" />
        <strong class="sp">笔记本</strong>
        <button title="新建文档" aria-label="新建文档" class="square blue" @click="create()"><I name="edit" :size="20" /></button>
      </div>
      <label class="r finder">
        <I name="search" :size="16" />
        <input :key="unlocked ? 'private' : 'public'" ref="search" v-model="query" :placeholder="unlocked ? '搜索加密文件夹' : '搜索全部文档'" aria-label="搜索笔记" @input="runSearch"
          @keydown.enter="!$event.isComposing && matches[0] && show(matches[0].id)" />
        <button v-if="query" title="清除搜索" @mousedown.prevent @click="query = ''; runSearch(); search?.focus()">
          <I name="close" :size="14" />
        </button>
      </label>
      <div class="library-body" @dragenter.capture="trackNoteDrag" @dragover.capture="trackNoteDrag" @dragleave="leaveDragArea">
        <GlassTrack class="links" aria-label="笔记导航">
          <button v-for="d in destinations" :key="d.id" :aria-pressed="section === d.id"
            :class="{ 'archive-target': d.id === 'archive' && archiveDrag }"
            @dragover="d.id === 'archive' && dropArchive($event)" @drop="d.id === 'archive' && dropArchive($event)"
            @click="d.id === 'daily' ? daily() : d.id === 'graph' ? openGraph() : show(d.id)">
            <I :name="d.icon" :style="{ color: d.color }" />{{ unlocked && d.id === 'archive' ? '加密文件夹 · 归档' : d.name }}
          </button>
        </GlassTrack>
        <div class="r shortcut-area folder-section">
          <button class="r sp subhead" :aria-expanded="!book.foldersCollapsed" aria-label="文件夹"
            :data-drag-folder="book.foldersCollapsed ? 'folders' : undefined" @click="toggleSidebarSection('foldersCollapsed')">
            <span class="sp">文件夹</span>
            <small v-if="picked.size" role="status">已选 {{ picked.size }} 篇</small>
            <I :name="book.foldersCollapsed ? 'right' : 'down'" :size="15" />
          </button>
          <button v-if="!unlocked" class="square" title="新建文件夹" @click="ask('新建文件夹')"><I name="plus" :size="16" /></button>
        </div>
        <GlassTrack v-if="!book.foldersCollapsed" class="links" aria-label="文件夹" @dragend="folderDrag = undefined" @dragleave="leaveFolderTree">
          <template v-for="row in folderRows" :key="row.id">
            <div class="r folder-head" :data-drag-folder="row.id" :style="{ marginLeft: Math.min(row.depth, 5) * 15 + 'px' }"
              :class="[{ 'folder-row': row.key !== null, 'drop-target': noteDrag?.over === row.key,
                dragging: folderDrag?.from === row.key }, folderDrag?.over === row.key && folderDrag.edge]"
              @dragenter="noteDrag && folderDrop($event, row.key)" @dragover="folderDrop($event, row.key)" @drop="folderDrop($event, row.key)">
              <button class="folder-toggle" :aria-expanded="expanded.has(row.id)"
                :aria-label="(expanded.has(row.id) ? '收起' : '展开') + row.label" @click="toggleFolder(row.id)">
                <I :name="expanded.has(row.id) ? 'down' : 'right'" :size="15" />
              </button>
              <button class="r sp" :aria-label="row.label" :aria-pressed="section === row.id" @click="toggleFolder(row.id, true)"
                :draggable="!!row.key"
                @dragstart="row.key && startFolderDrag($event, row.key)">
                <I v-if="row.key !== null" name="folder" class="blue" />
                <LockKeyholeOpen v-else-if="unlocked" :size="17" class="blue" />
                <FolderLock v-else :size="18" class="blue" />
                <span class="sp cut">{{ row.label }}</span>
                <small v-if="row.count !== undefined">{{ row.count }}</small>
              </button>
              <button v-if="row.key && !unlocked" class="folder-add square" title="新建笔记或子文件夹"
                :aria-label="'在「' + row.label + '」中新建'" popovertarget="folder-create"
                @click="newItemFolder = row.key">
                <I name="plus" :size="15" />
              </button>
            </div>
            <div v-if="expanded.has(row.id) && (row.items.length || !row.children)" class="folder-files" role="group"
              :style="{ '--branch': 32 + Math.min(row.depth, 5) * 15 + 'px' }" :aria-label="row.label + '中的文档'"
              @dragenter="noteDrag && folderDrop($event, row.key)"
              @dragover="noteDrag && folderDrop($event, row.key)" @drop="noteDrag && folderDrop($event, row.key)">
              <small v-if="!row.items.length">暂无文档</small>
              <button v-for="item in row.items" :key="item.id" class="r" :aria-current="note === item" :title="label(item)"
                aria-haspopup="menu" @contextmenu.prevent.stop="openNoteMenu($event, item)"
                @dragover="sortNote($event, item, row.id)" @drop="sortNote($event, item, row.id)"
                @dragleave="noteDrag && (noteDrag.anchor = undefined)"
                :data-sidebar-note="item.id" :class="[noteEdge(item, true), { 'note-picked': picked.has(item.id) }]"
                draggable="true" @dragstart="startSidebarDrag($event, item)" @click="pickNote($event, item.id) || show(item.id)">
                <img v-if="cover(item.cover)" :src="cover(item.cover)" alt="" loading="lazy" draggable="false" />
                <I v-else :name="item.day ? 'calendar' : 'file'" :size="16" />
                <span class="cut">{{ label(item) }}</span>
              </button>
            </div>
          </template>
        </GlassTrack>
        <div v-if="!unlocked" id="folder-create" class="menu-panel" popover @keydown="menuKey">
          <button autofocus @click="create(newItemFolder)"><I name="edit" :size="18" />新建笔记</button>
          <button @click="ask('新建子文件夹', undefined, newItemFolder)"><FolderPlus :size="18" />新建子文件夹</button>
        </div>
        <section v-for="list in shortcuts" :key="list.key" class="shortcut-area"
          :class="{ 'pinned-area': list.key === 'pinned', 'pin-target': list.key === 'pinned' && noteDrag?.overPinned && !noteDrag.fromPinned }">
          <button class="r subhead" :aria-expanded="!book[list.collapsed]" @click="toggleSidebarSection(list.collapsed)">
            <span class="sp cut">{{ unlocked ? '加密文件夹 · ' : '' }}{{ list.label }}</span>
            <I :name="book[list.collapsed] ? 'right' : 'down'" :size="15" />
          </button>
          <GlassTrack v-if="!book[list.collapsed]" class="links shortcuts" :class="list.key" :aria-label="list.label">
            <div v-if="list.key === 'pinned' && !list.items.length" class="pin-empty">拖入笔记即可常驻</div>
            <button v-for="item in list.items" :key="item.id" :aria-pressed="note === item" @click="pickNote($event, item.id) || show(item.id)"
              aria-haspopup="menu" @contextmenu.prevent.stop="openNoteMenu($event, item, list.key === 'pinned')"
              :data-sidebar-note="item.id" :class="{ 'note-picked': picked.has(item.id) }"
              :title="list.key === 'pinned' ? label(item) + ' · 拖出可取消常驻' : label(item)"
              draggable="true" @dragstart="startSidebarDrag($event, item, list.key === 'pinned')">
              <img v-if="cover(item.cover)" :src="cover(item.cover)" alt="" draggable="false" />
              <I v-else :name="item.day ? 'calendar' : 'file'" />
              <span class="cut">{{ label(item) }}</span>
            </button>
          </GlassTrack>
        </section>
      </div>
      <div ref="noteMenu" popover class="menu-panel sidebar-note-menu" role="menu" aria-label="笔记操作"
        @keydown="menuKey" @click="closePopup" @toggle="!noteMenu?.matches(':popover-open') && (menuNote = undefined)">
        <template v-if="menuNote">
          <button autofocus role="menuitem" @click="setPinned([menuNote], !menuPinned)">
            <component :is="menuPinned ? PinOff : Pin" :size="16" />{{ menuPinned ? '取消常驻' : '添加到常驻' }}
          </button>
          <button v-if="!menuFromPinned" role="menuitem" class="danger" title="移到最近删除" @click="trash(menuNote)">
            <I name="trash" :size="16" />删除笔记
          </button>
        </template>
      </div>
      <div v-if="marquee" class="note-marquee" :style="marquee" aria-hidden="true" />
      <button class="r bin" :aria-pressed="section === 'trash'" @click="show('trash')"><I name="trash" :size="16" />{{ trashLabel }}</button>
    </aside>
    <main :inert="busy" :data-paper="peer && !focusMode ? undefined : activePaper" :class="{ 'annual-page': section === 'annual', 'graph-page': section === 'graph' }">
      <div v-if="noteDrag && !noteDrag.fromPinned && !noteDrag.group && note && !focusMode" class="note-split-zone" aria-hidden="true"
        :data-split-edge="noteDrag.edge" :style="{ '--split': previewRatio + '%' }"
        @dragenter="splitDrop($event)" @dragover="splitDrop($event)" @dragleave="leaveNoteTarget" @drop="splitDrop($event)" />
      <button v-if="focusMode" class="square exit-focus" title="退出专注模式 (Esc)" aria-label="退出专注模式"
        @mousedown.prevent @click="setFocusMode(false)"><Minimize :size="18" /></button>
      <div v-show="!focusMode" class="r ribbon">
        <button class="square" :title="sidebar ? '收起侧栏' : '展开侧栏'" @click="sidebar = !sidebar"><I name="panel" /></button>
        <GlassTrack actions aria-label="浏览历史">
          <button title="后退" :disabled="!cursor" @click="travel(-1)"><I name="left" :size="16" /></button>
          <button title="前进" :disabled="cursor === trail.length - 1" @click="travel(1)"><I name="right" :size="16" /></button>
        </GlassTrack>
        <div class="r sp crumbs">
          <template v-if="inArchive && (note || folder)">
            <button class="cut" @click="show('archive')">归档</button>
            <I name="right" :size="13" />
          </template>
          <template v-for="part in crumbs" :key="part.id">
            <button class="cut" @click="show('f:' + part.id)">{{ folderLabel(part.name) }}</button>
            <I name="right" :size="13" />
          </template>
          <template v-if="note">
            <template v-if="unlocked">
              <button class="cut" @click="show('private')">加密文件夹</button>
              <I name="right" :size="13" />
            </template>
            <span class="cut">{{ label(note) }}</span>
          </template>
          <span v-else class="cut">{{ heading }}</span>
        </div>
        <div v-if="section === 'annual'" id="annual-tools"></div>
        <button v-if="status.startsWith('未')" class="danger" @click="save()">{{ status }}</button>
        <button v-if="unlocked" class="r lock-folder" title="锁定加密文件夹" @click="lock">
          <LockKeyhole :size="15" />锁定
        </button>
        <template v-if="note">
          <button class="square" title="专注模式" aria-label="专注模式" @mousedown.prevent @click="setFocusMode(true)">
            <Maximize :size="18" />
          </button>
          <button v-if="peer" class="square blue" title="退出并排阅读" @click="closePane(peer)"><Columns2 :size="18" /></button>
          <button v-else class="square" title="并排阅读" popovertarget="split-picker"><Columns2 :size="18" /></button>
          <div id="split-picker" class="menu-panel" popover @keydown="menuKey"
            @beforetoggle="splitOpen = $event.newState === 'open'; splitQuery = ''">
            <label class="r finder">
              <I name="search" :size="15" />
              <input v-model="splitQuery" autofocus aria-label="搜索并排文档" placeholder="搜索文档标题"
                @keydown.enter="!$event.isComposing && candidates[0] && choosePane(candidates[0])" />
            </label>
            <div v-if="splitOpen" class="pane-choices">
              <button v-for="item in candidates" :key="item.id" class="r" draggable="true"
                @dragstart="startNoteDrag($event, item, true)" @click="choosePane(item)">
                <img v-if="cover(item.cover)" :src="cover(item.cover)" alt="" draggable="false" />
                <I v-else name="file" />
                <span class="cut">{{ label(item) }}
                  <small class="cut">{{ unlocked ? '加密文件夹' : folderPath(byId.get(item.folder) ?? otherFolder) }}</small>
                </span>
              </button>
              <small v-if="!candidates.length">{{ splitQuery ? '未找到匹配的文档' : '没有其他文档' }}</small>
            </div>
          </div>
          <button class="r note-lock" :class="note.readOnly ? 'locked' : 'square'" :aria-pressed="!!note.readOnly"
            :title="note.readOnly ? '解除只读' : '锁定为只读'" :aria-label="note.readOnly ? '解除只读' : '锁定为只读'"
            @click="toggleReadOnly(note)">
            <FileLock2 :size="18" /><span v-if="note.readOnly">只读</span>
          </button>
          <NoteTags v-if="!note.readOnly" :key="note.id" :selected="note.tags ?? []" :names="tagNames"
            :ai="!localEdition && !unlocked" :task="tagTasks.get(note)" @generate="generateTags(note, live, tagNames)"
            @change="update(note, { tags: $event })" />
          <button class="square" :title="note.star ? '取消星标' : '添加星标'" :class="{ starred: note.star }"
            @click="toggleStar(note)"><I name="star" /></button>
          <button v-if="!note.readOnly" class="square" title="文档样式" popovertarget="appearance"><I name="brush" :size="19" /></button>
          <button class="square" title="更多操作" popovertarget="options"><I name="more" :size="20" /></button>
          <div id="options" class="menu-panel options" popover @keydown="menuKey" @click="closePopup">
            <button @click="writer?.find?.open(!note.readOnly)"><I name="search" />{{ note.readOnly ? '查找' : '查找与替换' }}</button>
            <button v-if="!inArchive" @click="setPinned([note], !pinned.includes(note))">
              <component :is="pinned.includes(note) ? PinOff : Pin" :size="18" />{{ pinned.includes(note) ? '取消常驻' : '添加到常驻' }}
            </button>
            <button v-if="!inArchive" @click="ask('移动到', note)"><I name="folder" />移动到</button>
            <button v-if="archiveRoot" @click="show('f:' + archiveRoot.id)"><I name="archive" />查看归档文件夹</button>
            <button v-else @click="setArchived(note, !note.archived)"><I name="archive" />{{ note.archived ? '取消归档' : '归档文档' }}</button>
            <button @click="duplicate(note)"><I name="copy" />创建副本</button>
            <button @click="ask('保存为模板', note)"><BookTemplate :size="18" />保存为模板</button>
            <button :disabled="exporting" @click="exportDocument('md')"><FileText :size="18" />导出为 Markdown</button>
            <button v-if="!localEdition" :disabled="exporting" @click="exportDocument('pdf')"><FileDown :size="18" />导出为 PDF</button>
            <button class="danger" @click="trash(note)"><I name="trash" />移到最近删除</button>
          </div>
          <div v-if="!note.readOnly" id="appearance" popover class="menu-panel appearance" @keydown="menuKey">
            <strong>文档样式</strong>
            <div class="r subhead cover-tools">
              <span class="sp">封面</span>
              <button v-if="!localEdition" class="blue" :title="coverTasks?.hasTask ? '查看「' + label(note) + '」的封面任务' : '根据笔记生成封面与背景'"
                @click="closePopup(); coverTasks?.open()"><Sparkles :size="14" />{{ coverTasks?.hasTask ? '查看任务' : 'AI 生成' }}</button>
              <button title="无封面" :aria-pressed="!note.cover" @click="update(note, { cover: '' })">无封面</button>
              <label title="上传封面"><Upload :size="13" />上传<input type="file" accept="image/png,image/jpeg,image/webp" aria-label="上传封面" @change="changeCover" /></label>
            </div>
            <div class="swatches cover-grid" role="group" aria-label="内置封面">
              <button v-for="(src, key) in covers" :key="key" :title="names[key]" :aria-pressed="note.cover === key"
                @click="update(note, { cover: key })"><img :src="src" alt="" loading="lazy" draggable="false" /></button>
            </div>
            <div class="r subhead">纸张</div>
            <div class="r swatches">
              <button class="match-cover" title="随封面" :aria-pressed="activePaper === '随封面'" @click="update(note, { paper: '随封面' })">
                <img v-if="noteCover" :src="noteCover" alt="" draggable="false" />
                随封面
              </button>
              <button v-for="paper in ['默认', '暖白', '薄荷', '晴蓝', '丁香']" :key="paper" :data-paper="paper"
                :title="paper === '默认' ? '素色' : paper" :aria-pressed="activePaper === paper" @click="update(note, { paper })">Aa</button>
            </div>
            <div class="r subhead">字体</div>
            <div class="r font-row">
              <GlassTrack class="viewtoggle" aria-label="字体">
                <button v-for="font in fontStyles" :key="font" :data-font="font"
                  :aria-pressed="(note.font || '默认') === font" @click="update(note, { font })">{{ font }}</button>
              </GlassTrack>
              <SystemFontPicker v-if="!localEdition" label="文档系统字体" placeholder="系统字体"
                :value="customFont" :fonts="fonts" @load="loadFonts"
                @choose="update(note, { font: $event })" />
            </div>
            <div class="r size-row">
              字号
              <FontSize class="sp" label="文档字号" :model-value="fontSize" reset="跟随默认" :can-reset="note.fontSize != null"
                @update:model-value="note.fontSize = $event" @commit="save(note)" @reset="update(note, { fontSize: undefined })" />
            </div>
            <button class="r" :aria-pressed="wide" @click="update(note, { wide: !wide })">
              <I name="expand" :size="16" /><span class="sp">宽版页面</span><I v-if="wide" name="check" />
            </button>
          </div>
        </template>
        <button v-if="!sidebar" class="square blue" title="新建文档" @click="create()"><I name="edit" /></button>
      </div>
      <AnnualReview v-if="section === 'annual'" v-model:year="year" :notes="book.notes" :folders="byId" @open="show" @create="create" />
      <NoteCalendar v-else-if="section === 'calendar'" v-model:date="current.date" v-model:mode="current.mode"
        :notes="live" :folders="byId" :encrypted="!!unlocked" @open="show" @daily="daily"
        @annual="year = $event; show('annual')" />
      <KnowledgeGraph v-else-if="section === 'graph'" :center="current.center"
        :previews="book.graphPreviews !== false" @update:previews="book.graphPreviews = $event; save()"
        :notes="live" :folders="byId" :encrypted="!!unlocked" @open="show" @create="create">
        <template v-if="!localEdition && !unlocked" #tools="{ graph, anchor }">
          <GraphSuggestions :graph="graph" :anchor="anchor" :connect="connectNotes" />
        </template>
      </KnowledgeGraph>
      <div v-else-if="note" class="note-pages" :class="{ 'side-by-side': peer && !focusMode, stacked: peer && stacked && !focusMode }"
        :style="{ '--split': ratio + '%' }">
        <NotePage v-for="(item, i) in panes" :key="(unlocked ? 'private:' : '') + item.id" ref="pages"
          v-show="!focusMode || item === note" :focus-mode="focusMode" :note="item" :notes="live" :selected="item === note"
          :encrypted="!!unlocked" :side="peer && !focusMode ? (stacked ? ['上', '下'] : ['左', '右'])[i] : undefined"
          :font-family="fontFamily(item)" :font-size="noteFontSize(item.fontSize, defaultSize)" :spellcheck="spellcheck"
          :outline-ruler="outlineRuler" :callouts="callouts" :default-cover="defaultCover" :auto-complete="autoComplete && !unlocked"
          @activate="activate(item)" @close="closePane(item)" @drag-pane="startNoteDrag($event, item, true)" @change="update(item, $event)"
          @open="show" @daily="daily" @tag="showTag" @notify="notify" @child="add" />
        <div v-if="peer && !focusMode" role="separator" :aria-label="stacked ? '调整分栏高度' : '调整并排宽度'"
          :aria-orientation="stacked ? 'horizontal' : 'vertical'" tabindex="0"
          class="pane-divider" aria-valuemin="30" aria-valuemax="70" :aria-valuenow="ratio"
          @pointerdown.prevent="($event.currentTarget as HTMLElement).setPointerCapture($event.pointerId)"
          @pointermove="resizePanes" @dblclick="ratio = 50" @keydown="dividerKey" />
      </div>
      <div v-else ref="scroll" class="page-scroll" @dragenter.capture="trackNoteDrag" @dragover.capture="trackNoteDrag"
        @dragleave="leaveDragArea">
        <section class="collection">
          <div class="r collection-head" :class="{ 'task-head': section === 'tasks' }">
            <h1 class="sp cut">{{ heading }}</h1>
            <button v-if="archiveRoot" class="btn" :title="'恢复「' + archiveRoot.name + '」及其内容'" @click="setArchived(archiveRoot, false)">
              <I name="undo" :size="16" />{{ folder === archiveRoot ? '恢复文件夹' : '恢复上级文件夹' }}
            </button>
            <template v-else-if="folder?.id">
              <button class="square" title="新建子文件夹" @click="ask('新建子文件夹', undefined, folder.id)"><FolderPlus :size="18" /></button>
              <button class="square" title="重命名文件夹" @click="ask('重命名文件夹')"><I name="edit" /></button>
              <button class="square" title="归档文件夹" @click="setArchived(folder, true)"><I name="archive" /></button>
              <button class="square" title="删除文件夹" @click="ask('删除文件夹')"><I name="trash" /></button>
            </template>
            <label v-if="section !== 'trash' && section !== 'search'" class="r finder">
              <I name="search" :size="16" />
              <input :key="current.position" ref="listSearch" v-model="current.filter"
                :aria-label="section === 'tasks' ? '搜索任务' : '搜索当前列表'"
                :placeholder="section === 'tasks' ? '搜索任务或笔记标题' : inArchive ? '搜索归档' : folder || unlocked ? '搜索此文件夹' : '搜索标题、正文或标签'"
                @keydown.enter="section !== 'tasks' && !$event.isComposing && matches[0] && show(matches[0].id)" />
              <button v-if="current.filter" title="清除筛选" @mousedown.prevent @click="current.filter = ''; listSearch?.focus()">
                <I name="close" :size="14" />
              </button>
            </label>
            <template v-if="section !== 'tasks' && section !== 'trash'">
              <button class="r time-order" :title="hasOrder ? '切换手动排序和时间排序' : '按最后编辑时间排序'" @click="cycleSort">
                <GripVertical v-if="sortMode === 'manual'" :size="16" />
                <ArrowUpNarrowWide v-else-if="sortMode === 'oldest'" :size="16" />
                <ArrowDownWideNarrow v-else :size="16" />
                {{ sortMode === 'manual' ? '手动排序' : sortMode === 'oldest' ? '最早在前' : '最新在前' }}
              </button>
              <GlassTrack v-if="!inArchive" class="viewtoggle" aria-label="文档布局">
                <button title="卡片" :aria-pressed="grid" @click="grid = true"><I name="grid" :size="16" /></button>
                <button title="列表" :aria-pressed="!grid" @click="grid = false"><I name="list" :size="16" /></button>
              </GlassTrack>
              <button v-if="!inArchive" class="btn primary" @click="create()"><I name="plus" :size="16" />新建</button>
            </template>
          </div>
          <div v-if="(section === 'all' || section === 'private') && tagNames.length" class="note-tags tag-filters" role="group" aria-label="按标签筛选">
            <button class="tag-chip" :aria-pressed="!activeTag" @click="current.tag = ''">全部</button>
            <button v-for="tag in tagNames" :key="tag" class="tag-chip cut" :aria-pressed="activeTag === tag"
              @click="current.tag = activeTag === tag ? '' : tag">#{{ tag }}</button>
          </div>
          <NoteTasks v-if="section === 'tasks'" v-model:status="current.taskStatus" v-model:folder="current.taskFolder"
            v-model:page="current.taskPage" :notes="activeNotes" :folders="folders" :folder-path="folderPath" :keyword="keyword"
            @open="show" @locate="openBlock" @change="save" @top="scroll?.scrollTo(0, 0)" />
          <div v-else-if="section === 'private' && !keyword && !matches.length" class="vacant private-empty">
            <FolderLock :size="42" :stroke-width="1.4" />
            <p>这里还没有加密文档</p>
            <button class="blue" @click="create()">新建加密文档</button>
          </div>
          <div v-else-if="inArchive" class="archive-list">
            <div v-for="f in archiveFolders" :key="f.id" class="r removed">
              <button class="r sp archive-entry" :title="folderPath(f)" @click="show('f:' + f.id)">
                <I name="folder" class="blue" :size="21" />
                <span class="cut">{{ folderLabel(f.name) }}</span>
                <small v-if="f.parent && (!folder || keyword)" class="cut">{{ f.ancestors.map(a => folderLabel(a.name)).join(' / ') }}</small>
                <I name="right" :size="14" />
              </button>
              <button v-if="archiveRoots.get(f.id) === f" class="blue" @click="setArchived(f, false)">恢复</button>
            </div>
            <div v-for="row in matches" :key="row.id" class="r removed">
              <button class="r sp archive-entry" :title="label(row)" @click="show(row.id)">
                <I :name="row.day ? 'calendar' : 'file'" :size="21" />
                <span class="cut">{{ label(row) }}</span>
                <small v-if="!unlocked" class="cut">{{ folderPath(byId.get(row.folder) ?? otherFolder) }}</small>
              </button>
              <small>{{ formatDate.format(row.changed) }}</small>
              <button v-if="unlocked || !archiveRoots.has(row.folder)" class="blue" @click="setArchived(row, false)">恢复</button>
            </div>
            <p v-if="!archiveFolders.length && !matches.length" class="vacant">
              {{ keyword ? '没有匹配的归档' : folder ? '此文件夹为空' : unlocked ? '暂无归档的加密文档' : '暂无归档。可将文档或文件夹拖到左侧「归档」。' }}
            </p>
          </div>
          <p v-else-if="!matches.length" class="vacant">{{ keyword || activeTag ? '没有匹配的文档' : '暂无文档' }}</p>
          <TrashList v-else-if="section === 'trash'" :key="unlocked ? 'private' : 'public'" :notes="matches"
            @restore="restore" @purge="askPurge" />
          <div v-else :class="grid ? 'gallery' : 'rows'">
            <button v-for="row in matches" :key="row.id" class="preview" :class="noteEdge(row, false)" :data-paper="row.paper" @click="show(row.id)"
              :data-split-edge="noteDrag?.splitTarget === row ? noteDrag.edge : undefined"
              @dragover="sortNote($event, row)" @drop="sortNote($event, row)" @dragleave="leaveNoteTarget"
              draggable="true" @dragstart="startNoteDrag($event, row)">
              <img v-if="cover(row.cover)" :src="cover(row.cover)" alt="" draggable="false" />
              <div class="sp">
                <div class="r"><strong class="cut">{{ label(row) }}</strong><I v-if="row.star" class="starred" name="star" :size="14" /></div>
                <p>{{ plain(row.body) }}</p>
                <div v-if="row.tags?.length" class="preview-tags cut">#{{ row.tags.join('　#') }}</div>
              </div>
              <small>{{ formatDate.format(row.changed) }}</small>
            </button>
          </div>
        </section>
      </div>
      <footer v-if="localEdition && note && !focusMode" class="note-stats" aria-label="文档统计">
        <span>共 {{ writer?.characters ?? 0 }} 字</span>
        <span>选中 {{ writer?.selectedCharacters ?? 0 }} 字</span>
        <time :datetime="new Date(note.changed).toISOString()">最后编辑 {{ formatDate.format(note.changed) }}</time>
      </footer>
    </main>
    <CoverTasks v-if="!localEdition" ref="coverTasks" :current="note" :notes="book.notes"
      :private-notes="unlocked?.notes" :apply="applyCover" :tag-tasks="[...tagTasks.values()]"
      @dismiss-tag="dismissTag" @navigate="show" />
    <dialog ref="dialog" :class="{ 'template-dialog': modal === '新建文档' || modal === '保存为模板' }" @close="resetDialog" @cancel="busy && $event.preventDefault()">
      <h3 class="r"><FolderLock v-if="passwordPrompt" class="blue" :size="20" />{{ modal }}</h3>
      <TemplatePicker v-if="modal === '保存为模板' || modal === '新建文档'" :source="target" :templates="templates"
        :encrypted="!!unlocked" :error="error" :busy="busy" @close="dialog?.close()" @save="saveTemplate"
        @pick="createFrom($event, folderParent)" @remove="item => changeTemplates(templates.filter(t => t.id !== item.id))" />
      <div v-else-if="modal === '移动到' && target" class="places">
        <button v-if="!unlocked" class="r" @click="openPrivate(target)">
          <FolderLock class="blue" :size="18" />加密文件夹
        </button>
        <button v-for="f in folders" :key="f.id" class="r" :title="folderPath(f)" @click="relocate(target!, f.id)">
          <I name="folder" /><span class="sp cut">{{ folderPath(f) }}</span><I v-if="!unlocked && f.id === target.folder" name="check" />
        </button>
      </div>
      <form v-else-if="modal === '导出为 Markdown' || modal === '导出为 PDF'" @submit.prevent="exportDocument(modal === '导出为 PDF' ? 'pdf' : 'md', true)">
        <p>导出的文件不受加密文件夹密码保护，请妥善保管。</p>
        <div class="r">
          <button type="button" class="btn" autofocus @click="dialog?.close()">取消</button>
          <button class="btn primary">确认导出</button>
        </div>
      </form>
      <form v-else-if="passwordPrompt || modal === '移出加密文件夹'" class="folder-password" @submit.prevent="enterPrivate">
        <template v-if="passwordPrompt">
          <p v-if="transferGroup">将 {{ transferGroup.length }} 篇笔记移入加密文件夹。</p>
          <p v-if="target?.day || transferGroup?.some(n => n.day)">移入后将不再作为每日笔记。</p>
          <input v-model="password" type="password" aria-label="文件夹密码" placeholder="文件夹密码" autofocus
            autocomplete="off" required :disabled="busy" />
          <template v-if="modal === '设置文件夹密码'">
            <input v-model="repeat" type="password" aria-label="确认密码" placeholder="确认密码" autocomplete="off" required :disabled="busy" />
            <small>密码至少 12 个字符，忘记后无法恢复。</small>
          </template>
        </template>
        <p v-else-if="target">将{{ transferGroup ? transferGroup.length + ' 篇笔记' : '「' + label(target) + '」' }}移到「{{ folderPath(byId.get(draft)!) }}」后，文档将以明文保存。</p>
        <small v-if="error" role="alert" class="danger">{{ error }}</small>
        <div class="r">
          <button type="button" class="btn" :disabled="busy" @click="dialog?.close()">取消</button>
          <button class="btn primary" :disabled="busy">{{ busy ? '处理中…' : folderAction }}</button>
        </div>
      </form>
      <form v-else @submit.prevent="confirm">
        <template v-if="modal === '永久删除'">
          <p v-if="deletion.length === 1">永久删除「{{ label(deletion[0]) }}」后无法恢复。</p>
          <template v-else>
            <p>永久删除所选的 {{ deletion.length }} 篇文档后无法恢复。</p>
            <ul class="purge-list scroll">
              <li v-for="row in deletion" :key="row.id">{{ label(row) }}</li>
            </ul>
          </template>
          <small v-if="error" class="danger" role="alert">{{ error }}</small>
        </template>
        <p v-else-if="modal === '删除文件夹'">删除「{{ folder?.name }}」后，直属文档将移入「其他」，子文件夹将移至上一级。</p>
        <template v-else>
          <input v-model="draft" aria-label="文件夹名称" placeholder="文件夹名称" autofocus />
          <small v-if="duplicateName" class="danger">该文件夹已存在</small>
        </template>
        <div class="r">
          <button type="button" class="btn" :disabled="busy" @click="dialog?.close()">取消</button>
          <button v-if="modal === '永久删除' || modal === '删除文件夹'" class="btn danger" :disabled="busy">{{ busy ? '删除中…' : '确认删除' }}</button>
          <button v-else class="btn primary" :disabled="!draft.trim() || duplicateName">确定</button>
        </div>
      </form>
    </dialog>
    <div v-if="message" role="status" class="toast">{{ message }}</div>
  </div>
</template>
