<script setup lang="ts">
import { useNavigation } from '../../packages/sdk/navigation'
import { onWidget } from '../../packages/sdk/widget'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { ArrowDownWideNarrow, ArrowUpNarrowWide, Columns2, FolderLock, FolderPlus, GripVertical, LockKeyhole, LockKeyholeOpen, Upload } from 'lucide-vue-next'
import { notebookStorage, unlockFolder, type PrivateFolder } from './privateFolder'
import { dayKey } from '../../packages/shared/model'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import SystemFontPicker from '../../packages/ui/SystemFontPicker.vue'
import { folderTaken, folderTree, fontSizes, label, moveFolder, newNote, noteFontSize, otherFolder, plain, readBook,
  removeFolder, reorderNotes, tasks, type Book, type FolderDrop, type FolderPath, type Note, type SavedBook } from './book'
import FontSize from './FontSize.vue'
import NoteTags from './NoteTags.vue'
import type { CalloutStyle } from './callouts'
import { cover, covers, names, noteImage, readPhoto } from './art'
import { notebookContent, pictureCount } from './context'
import { assistantNote } from './assistantNote'
import { titlePageSize, type NotebookQuery, type ReadingPreview } from '../../packages/shared/agent'
import I from './NoteIcon.vue'
import NotePage from './NotePage.vue'
import AnnualReview from './AnnualReview.vue'
import './notebook.css'

const props = defineProps<{ items: SavedBook[]; save: (rows: Book[]) => Promise<boolean> }>()
const book = reactive(readBook(props.items[0]))
const storage = notebookStorage(book, props.save)
const unlocked = ref<PrivateFolder>()
const notes = computed(() => unlocked.value?.notes ?? book.notes)
const live = computed(() => notes.value.filter(n => !n.deleted).sort((a, b) => b.changed - a.changed))
const ordered = computed(() => book.oldestFirst ? live.value.toReversed() : live.value)
const recent = computed(() => live.value.slice(0, 8))
const destinations = [
  { id: 'all', name: '全部文档', icon: 'cards', color: '#4985ef' },
  { id: 'daily', name: '每日笔记', icon: 'calendar', color: '#e16068' },
  { id: 'annual', name: '年度笔记', icon: 'spark', color: '#9b70de' },
  { id: 'tasks', name: '任务', icon: 'tasks', color: '#23a58d' },
  { id: 'stars', name: '星标文档', icon: 'star', color: '#eaaa2b' },
]
let position = 0
const visit = (id: string) => ({ id, position: position++, filter: '', tag: '' })
const trail = ref([visit('all')])
if (book.notes.some(n => n.id === book.current && !n.deleted)) trail.value.push(visit(book.current))
const cursor = ref(trail.value.length - 1)
const current = computed(() => trail.value[cursor.value])
const route = computed(() => current.value.id)
const year = ref(new Date().getFullYear())
const autoComplete = ref(false)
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
  if (type === 'notebook-find') openSearch(payload === true)
  if (type === 'notebook-fonts') fonts.value = payload
  if (type === 'notebook-settings') {
    autoComplete.value = payload.autoComplete === true
    defaultCover.value = payload.cover ?? 'ink'
    defaultFont.value = payload.font
    defaultSize.value = noteFontSize(payload.fontSize)
    preferredWidth.value = payload.sidebarWidth || 0
    callouts.value = payload.callouts ?? []
  }
}))
const note = computed(() => live.value.find(n => n.id === route.value))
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
const folders = computed(() => [...folderTree(book.folders), otherFolder])
const byId = computed(() => new Map(folders.value.map(f => [f.id, f])))
const folder = computed(() => route.value.startsWith('f:') ? byId.value.get(route.value.slice(2)) : undefined)
const folderScope = computed(() => {
  const id = folder.value?.id
  if (id === undefined) return
  return new Set(folders.value.filter(f => f.id === id || f.ancestors.some(a => a.id === id)).map(f => f.id))
})
const crumbs = computed(() => {
  if (unlocked.value) return []
  if (!note.value) return folder.value?.ancestors ?? []
  const parent = byId.value.get(note.value.folder) ?? otherFolder
  return [...parent.ancestors, parent]
})
const section = computed(() => {
  if (note.value) return note.value.day ? 'daily' : ''
  if (route.value.startsWith('q:')) return 'search'
  return ['private', 'trash', 'stars', 'tasks', 'annual'].includes(route.value) || folder.value ? route.value : 'all'
})
const trashLabel = computed(() => unlocked.value ? '加密文件夹 · 最近删除' : '最近删除')
const folderLabel = (name: string) => name === '加密文件夹' ? '加密文件夹（普通）' : name
const folderPath = (f: FolderPath) => [...f.ancestors, f].map(a => folderLabel(a.name)).join(' / ')
const expanded = reactive(new Set<string>())
const folderFiles = computed(() => {
  const files = new Map<string, Note[]>(folders.value.map(f => ['f:' + f.id, []]))
  for (const item of unlocked.value ? book.notes : ordered.value) {
    if (!item.deleted) files.get('f:' + item.folder)?.push(item)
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
  const parents = new Set(book.folders.map(f => f.parent))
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
  : section.value === 'trash' ? trashLabel.value : section.value === 'search' ? '搜索结果'
  : destinations.find(d => d.id === section.value)?.name ?? folderLabel(folder.value?.name ?? '全部文档'))
const query = ref('')
const listSearch = ref<HTMLInputElement>()
const keyword = computed(() => (section.value === 'search' ? query.value : current.value.filter).trim().toLowerCase())
const tagNames = computed(() => [...new Set(notes.value.flatMap(n => n.deleted ? [] : n.tags ?? []))]
  .sort((a, b) => a.localeCompare(b, 'zh-CN')))
const activeTag = computed(() => current.value.tag && tagNames.value.includes(current.value.tag) ? current.value.tag : '')
const matches = computed(() => {
  if (section.value === 'trash') return notes.value.filter(n => n.deleted)
  let rows = ordered.value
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
const taskGroups = computed(() => live.value.map(n => ({ note: n, rows: tasks(n.body) })).filter(g => g.rows.length))
const search = ref<HTMLInputElement>()
const scroll = ref<HTMLElement>()
const pages = ref<InstanceType<typeof NotePage>[]>([])
const activePage = computed(() => pages.value.find(p => p.id === route.value))
const writer = computed(() => activePage.value?.writer)
const dialog = ref<HTMLDialogElement>()
const modal = ref<'新建文件夹' | '新建子文件夹' | '重命名文件夹' | '删除文件夹' | '永久删除' | '移动到' | '设置文件夹密码' | '解锁加密文件夹' | '移出加密文件夹'>()
const folderParent = ref<string>()
const password = ref('')
const repeat = ref('')
const busy = ref(false)
const error = ref('')
const passwordPrompt = computed(() => modal.value === '设置文件夹密码' || modal.value === '解锁加密文件夹')
const draft = ref('')
const target = ref<Note>()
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
const rightActive = ref(false)
const panes = computed(() => !note.value ? [] : !peer.value ? [note.value]
  : rightActive.value ? [peer.value, note.value] : [note.value, peer.value])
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
  return live.value.filter(n => !panes.value.includes(n) && label(n).toLowerCase().includes(key))
})
function activate(item: Note) {
  if (item !== peer.value) return
  // Changing focus keeps both editors mounted and doesn't add a history entry.
  peerId.value = route.value
  rightActive.value = !rightActive.value
  current.value.id = item.id
  if (!unlocked.value) book.current = item.id
}
function choosePane(item: Note) {
  if (!peer.value) {
    ratio.value = 50
    splitLibrary.value = false
    rightActive.value = true
    peerId.value = route.value
  }
  show(item.id)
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
  ratio.value = Math.min(70, Math.max(30, Math.round((event.clientX - box.left) * 100 / box.width)))
}
watch([note, unlocked], ([item, folder], [, previous]) => {
  if (!item || folder !== previous) peerId.value = ''
  if (!item) {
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
  if (ids) return live.value.filter(n => ids.has(n.folder))
  return route.value === 'all' ? live.value : []
})
const reading = computed<ReadingPreview | null>(() => {
  if (!scope.value.length) return null
  const item = note.value
  return {
    id: route.value, version: crypto.randomUUID(), title: item ? label(item) : heading.value,
    count: item ? undefined : scope.value.length,
    pictures: item ? pictureCount(item.body) + Number(!!item.cover?.startsWith('data:')) : 0,
    selection: item ? writer.value?.selection.slice(0, 180) ?? '' : '',
  }
})
watch(reading, value => window.awh.request('notebook-context', value), { immediate: true })
onUnmounted(window.awh.listen(async ({ type, payload }) => {
  if (type === 'notebook-clear-selection') return writer.value?.clearSelection()
  if (type === 'notebook-open-source') {
    if (!busy.value && !note.value && scope.value.some(n => n.id === payload)) show(payload)
    else notify('这篇笔记已不在当前范围内')
  }
  if (type !== 'notebook-question') return
  const { id, version, query }: { id: string; version: string; query: NotebookQuery } = payload
  const preview = reading.value
  const current = () => reading.value?.version === version
  const reply = (data?: unknown) => window.awh.request('notebook-content', { id, data })
  if (!preview || !current()) return reply()
  if ('offset' in query) {
    if (note.value) return reply()
    return reply(scope.value.slice(query.offset, query.offset + titlePageSize).map(label))
  }
  try {
    const links = new Map((note.value ? live.value : scope.value).map(n => [n.id, label(n)]))
    const data = await notebookContent(preview.title, writer.value?.selection ?? '', scope.value, links,
      note.value ? undefined : query, noteImage, current)
    reply(current() ? data : undefined)
  } catch {
    reply()
  }
}))
const formatDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })

let pending = Promise.resolve(true)
function save(changed?: Note) {
  if (changed) changed.changed = Date.now()
  status.value = '正在保存'
  const result = storage.save(unlocked.value).catch(() => false)
  pending = result
  result.then(ok => {
    if (result === pending) status.value = ok ? '' : '未保存，点击重试'
  })
}

onUnmounted(window.awh.listen(async ({ type, payload }) => {
  if (type !== 'assistant-tool' || payload.tool !== 'notebook_create') return
  const { id, args } = payload
  try {
    if (!await pending || busy.value || unlocked.value) throw Error('请先完成笔记本中的操作并退出加密文件夹。')
    const title = args.title.trim()
    const body = args.body.trim()
    if (!title || title.length > 100 || !body || body.length > 3000) throw Error('请检查笔记标题和正文。')
    const item = newNote('', undefined, defaultCover.value)
    item.title = title
    item.body = assistantNote(title, body)
    book.notes.push(item)
    save(item)
    if (!await pending) {
      book.notes = book.notes.filter(n => n.id !== item.id)
      throw Error('笔记保存失败。')
    }
    window.awh.request('assistant-result', { id, text: '已新建笔记「' + title + '」' })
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
  closePopup()
  noteDrag.value = undefined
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
  const leaving = modal.value === '移出加密文件夹'
  busy.value = true
  error.value = ''
  try {
    if (!await pending && (item || book.encrypted === undefined)) throw Error('请先重试保存未完成的更改')
    if (version !== epoch) return
    const folder = unlocked.value ?? await unlockFolder(password.value, book.encrypted)
    if (version !== epoch) return
    if (item || book.encrypted === undefined) await storage.transfer(folder, item, leaving ? draft.value : undefined)
    if (version !== epoch) return
    dialog.value?.close()
    if (leaving) {
      lock()
      show(item!.id)
    } else {
      unlocked.value = folder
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
function show(id: string, push = true) {
  if (unlocked.value && id !== 'private' && id !== 'trash' && !id.startsWith('q:') &&
      !unlocked.value.notes.some(n => n.id === id)) lock()
  closePopup()
  if (!push) peerId.value = ''
  if (compact.value) sidebar.value = false
  if (peer.value?.id === id) return activate(peer.value)
  query.value = id.startsWith('q:') ? id.slice(2) : ''
  if (push && note.value && id === 'all' && trail.value[cursor.value - 1]?.id === id) {
    cursor.value--
  } else if (push && route.value !== id) {
    trail.value.splice(cursor.value + 1, Infinity, visit(id))
    cursor.value++
  }
  if (!unlocked.value && note.value && book.current !== id) {
    book.current = id
    save()
  }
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
  if (unlocked.value) save()
  show(item.id)
  if (focus) nextTick(() => activePage.value?.title?.focus())
}
function create() {
  add(newNote(note.value?.folder ?? folder.value?.id, undefined, defaultCover.value))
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
  Object.assign(n, patch)
  save(n)
}
function duplicate(n: Note) {
  const item = { ...JSON.parse(JSON.stringify(n)), id: crypto.randomUUID(), day: undefined, folderOrder: undefined,
    title: label(n) + ' 副本', star: false, changed: Date.now() }
  add(item, false)
}
function trash(n: Note) {
  if (peer.value) {
    activate(peer.value)
    peerId.value = ''
    n.deleted = true
    return save(n)
  }
  n.deleted = true
  if (!unlocked.value) book.current = ''
  show(unlocked.value ? 'private' : 'f:' + n.folder)
  save(n)
}
function restore(n: Note) {
  n.deleted = false
  if (unlocked.value) save()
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
function confirm() {
  const name = draft.value.trim()
  if (modal.value === '永久删除') notes.value.splice(notes.value.indexOf(target.value!), 1)
  else if (modal.value === '删除文件夹') {
    const { id, parent } = folder.value!
    expanded.delete('f:' + id)
    removeFolder(book, id)
    show(parent ? 'f:' + parent : 'all')
  } else if (modal.value === '重命名文件夹') {
    book.folders.find(f => f.id === folder.value!.id)!.name = name
  } else {
    const id = crypto.randomUUID()
    book.folders.push({ id, name, parent: folderParent.value })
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
const noteDrag = ref<{ item: Note; over?: string | null; anchor?: Note; tree?: boolean; after?: boolean }>()
function startNoteDrag(event: DragEvent, item: Note) {
  event.dataTransfer!.effectAllowed = 'move'
  noteDrag.value = { item }
}
function noteEdge(item: Note, tree: boolean) {
  const drag = noteDrag.value
  if (drag?.anchor === item && drag.tree === tree) return drag.after ? 'note-after' : 'note-before'
}
function sortNote(event: DragEvent, target: Note, treeId?: string) {
  const drag = noteDrag.value
  if (!drag || target === drag.item) return
  const id = treeId ?? section.value
  if (id !== (unlocked.value ? 'private' : 'f:' + drag.item.folder) || target.folder !== drag.item.folder) return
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
  noteDrag.value = undefined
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
  if (id === (unlocked.value ? null : drag.item.folder)) return
  event.preventDefault()
  drag.over = id
  if (event.type !== 'drop') return
  noteDrag.value = undefined
  if (id === null) openPrivate(drag.item)
  else {
    relocate(drag.item, id)
    if (!unlocked.value) notify('已移到「' + folderPath(byId.value.get(id)!) + '」')
  }
}
const folderDrag = ref<{ from: string; over?: string; edge?: FolderDrop }>()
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
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') {
    e.preventDefault()
    create()
  }
  if (e.key === 'Escape' && !e.defaultPrevented) {
    if (writer.value?.find?.close()) return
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
function roomFor(src: string) {
  const extra = unlocked.value ? Math.ceil(src.length / 3) * 4 : src.length
  if (JSON.stringify(book).length + extra < 1999000) return true
  notify('笔记本剩余空间不足，请换一张较小的图片。')
  return false
}
async function changeCover(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0], current = note.value
  if (!file || !current) return
  input.value = ''
  try {
    const src = await readPhoto(file)
    if (roomFor(src)) update(current, { cover: src })
  } catch { notify('无法读取这张图片') }
}
function resize() {
  viewWidth.value = window.innerWidth
}
watch(compact, small => {
  libraryOpen.value = !small
  splitLibrary.value = false
})
onMounted(() => {
  if (!props.items.length) save()
  window.addEventListener('keydown', shortcut)
  window.addEventListener('keydown', activity)
  window.addEventListener('pointerdown', activity)
  window.addEventListener('resize', resize)
})
onUnmounted(() => {
  clearTimeout(timeout)
  clearTimeout(idle)
  window.removeEventListener('keydown', shortcut)
  window.removeEventListener('keydown', activity)
  window.removeEventListener('pointerdown', activity)
  window.removeEventListener('resize', resize)
})
onWidget(({ action, id }) => {
  if (busy.value) return
  if (action === 'daily') daily()
  else if (action === 'new') create()
  else if (id && live.value.some(n => n.id === id)) show(id)
})
</script>

<template>
  <div class="notebook" @dragend="noteDrag = undefined">
    <div v-if="sidebar" class="shade" @click="sidebar = false"></div>
    <aside v-if="sidebar" class="library" :inert="busy" :style="{ width: libraryWidth + 'px' }">
      <div v-if="libraryMax > libraryMin" class="library-resize" role="separator" tabindex="0"
        aria-label="调整左侧栏宽度" aria-orientation="vertical" title="拖动调整宽度，双击恢复默认宽度"
        :aria-valuemin="libraryMin" :aria-valuemax="libraryMax" :aria-valuenow="libraryWidth"
        @pointerdown.left.prevent="resizeLibrary" @dblclick="saveWidth(0)"
        @keydown.left.prevent="saveWidth(libraryWidth - 16)" @keydown.right.prevent="saveWidth(libraryWidth + 16)"
        @keydown.home.prevent="saveWidth(0)" @keydown.end.prevent="saveWidth(libraryMax)" />
      <div class="r library-top">
        <img src="./icon.png" width="25" alt="" />
        <strong class="sp">笔记本</strong>
        <button title="新建文档" aria-label="新建文档" class="square blue" @click="create"><I name="edit" :size="20" /></button>
      </div>
      <label class="r finder">
        <I name="search" :size="16" />
        <input :key="unlocked ? 'private' : 'public'" ref="search" v-model="query" :placeholder="unlocked ? '搜索加密文件夹' : '搜索全部文档'" aria-label="搜索笔记" @input="runSearch"
          @keydown.enter="!$event.isComposing && matches[0] && show(matches[0].id)" />
        <button v-if="query" title="清除搜索" @mousedown.prevent @click="query = ''; runSearch(); search?.focus()">
          <I name="close" :size="14" />
        </button>
      </label>
      <div class="library-body">
        <GlassTrack class="links" aria-label="笔记导航">
          <button v-for="d in destinations" :key="d.id" :aria-pressed="section === d.id"
            @click="d.id === 'daily' ? daily() : show(d.id)">
            <I :name="d.icon" :style="{ color: d.color }" />{{ d.name }}
          </button>
        </GlassTrack>
        <div class="r subhead">
          <span class="sp">文件夹</span>
          <button v-if="!unlocked" class="square" title="新建文件夹" @click="ask('新建文件夹')"><I name="plus" :size="16" /></button>
        </div>
        <GlassTrack class="links" aria-label="文件夹" @dragend="folderDrag = undefined"
          @dragleave="noteDrag && (noteDrag.over = undefined); folderDrag && (folderDrag.over = undefined)">
          <template v-for="row in folderRows" :key="row.id">
            <div class="r folder-head" :style="{ marginLeft: Math.min(row.depth, 5) * 15 + 'px' }"
              :class="[{ 'folder-row': row.key !== null, 'drop-target': noteDrag?.over === row.key,
                dragging: folderDrag?.from === row.key }, folderDrag?.over === row.key && folderDrag.edge]"
              @dragover="folderDrop($event, row.key)" @drop="folderDrop($event, row.key)">
              <button class="folder-toggle" :aria-expanded="expanded.has(row.id)"
                :aria-label="(expanded.has(row.id) ? '收起' : '展开') + row.label" @click="toggleFolder(row.id)">
                <I :name="expanded.has(row.id) ? 'down' : 'right'" :size="15" />
              </button>
              <button class="r sp" :aria-label="row.label" :aria-pressed="section === row.id" @click="toggleFolder(row.id, true)"
                :draggable="!!row.key && book.folders.length > 1"
                @dragstart="row.key && startFolderDrag($event, row.key)">
                <I v-if="row.key !== null" name="folder" class="blue" />
                <LockKeyholeOpen v-else-if="unlocked" :size="17" class="blue" />
                <FolderLock v-else :size="18" class="blue" />
                <span class="sp cut">{{ row.label }}</span>
                <small v-if="row.count !== undefined">{{ row.count }}</small>
              </button>
              <button v-if="row.key && !unlocked" class="folder-add square" title="新建子文件夹"
                :aria-label="'在「' + row.label + '」中新建子文件夹'" @click="ask('新建子文件夹', undefined, row.key)">
                <I name="plus" :size="15" />
              </button>
            </div>
            <div v-if="expanded.has(row.id) && (row.items.length || !row.children)" class="folder-files" role="group"
              :style="{ '--branch': 32 + Math.min(row.depth, 5) * 15 + 'px' }" :aria-label="row.label + '中的文档'"
              @dragover="noteDrag && folderDrop($event, row.key)" @drop="noteDrag && folderDrop($event, row.key)">
              <small v-if="!row.items.length">暂无文档</small>
              <button v-for="item in row.items" :key="item.id" class="r" :class="noteEdge(item, true)" :aria-current="note === item" :title="label(item)"
                @dragover="sortNote($event, item, row.id)" @drop="sortNote($event, item, row.id)"
                @dragleave="noteDrag && (noteDrag.anchor = undefined)"
                draggable="true" @dragstart="startNoteDrag($event, item)" @click="show(item.id)">
                <img v-if="cover(item.cover)" :src="cover(item.cover)" alt="" loading="lazy" draggable="false" />
                <I v-else :name="item.day ? 'calendar' : 'file'" :size="16" />
                <span class="cut">{{ label(item) }}</span>
              </button>
            </div>
          </template>
        </GlassTrack>
        <div class="r subhead">{{ unlocked ? '加密文件夹 · 最近编辑' : '最近编辑' }}</div>
        <GlassTrack class="links recent" aria-label="最近编辑">
          <button v-for="item in recent" :key="item.id" :aria-pressed="note === item" @click="show(item.id)"
            draggable="true" @dragstart="startNoteDrag($event, item)">
            <img v-if="cover(item.cover)" :src="cover(item.cover)" alt="" draggable="false" />
            <I v-else :name="item.day ? 'calendar' : 'file'" />
            <span class="cut">{{ label(item) }}</span>
          </button>
        </GlassTrack>
      </div>
      <button class="r bin" :aria-pressed="section === 'trash'" @click="show('trash')"><I name="trash" :size="16" />{{ trashLabel }}</button>
    </aside>
    <main :inert="busy" :data-paper="peer ? undefined : activePaper" :class="{ 'annual-page': section === 'annual' }">
      <div class="r ribbon">
        <button class="square" :title="sidebar ? '收起侧栏' : '展开侧栏'" @click="sidebar = !sidebar"><I name="panel" /></button>
        <GlassTrack actions aria-label="浏览历史">
          <button title="后退" :disabled="!cursor" @click="travel(-1)"><I name="left" :size="16" /></button>
          <button title="前进" :disabled="cursor === trail.length - 1" @click="travel(1)"><I name="right" :size="16" /></button>
        </GlassTrack>
        <div class="r sp crumbs">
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
              <button v-for="item in candidates" :key="item.id" class="r" @click="choosePane(item)">
                <img v-if="cover(item.cover)" :src="cover(item.cover)" alt="" draggable="false" />
                <I v-else name="file" />
                <span class="cut">{{ label(item) }}
                  <small class="cut">{{ unlocked ? '加密文件夹' : folderPath(byId.get(item.folder) ?? otherFolder) }}</small>
                </span>
              </button>
              <small v-if="!candidates.length">{{ splitQuery ? '未找到匹配的文档' : '没有其他文档' }}</small>
            </div>
          </div>
          <NoteTags :key="note.id" :selected="note.tags ?? []" :names="tagNames" @change="update(note, { tags: $event })" />
          <button class="square" :title="note.star ? '取消星标' : '添加星标'" :class="{ starred: note.star }"
            @click="update(note, { star: !note.star })"><I name="star" /></button>
          <button class="square" title="文档样式" popovertarget="appearance"><I name="brush" :size="19" /></button>
          <button class="square" title="更多操作" popovertarget="options"><I name="more" :size="20" /></button>
          <div id="options" class="menu-panel options" popover @keydown="menuKey" @click="closePopup">
            <button @click="writer?.find?.open(true)"><I name="search" />查找与替换</button>
            <button @click="ask('移动到', note)"><I name="folder" />移动到</button>
            <button @click="duplicate(note)"><I name="copy" />创建副本</button>
            <button class="danger" @click="trash(note)"><I name="trash" />移到最近删除</button>
          </div>
          <div id="appearance" popover class="menu-panel appearance" @keydown="menuKey">
            <strong>文档样式</strong>
            <div class="r subhead cover-tools">
              <span class="sp">封面</span>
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
              <SystemFontPicker label="文档系统字体" placeholder="系统字体"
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
        <button v-if="!sidebar" class="square blue" title="新建文档" @click="create"><I name="edit" /></button>
      </div>
      <AnnualReview v-if="section === 'annual'" v-model:year="year" :notes="book.notes" :folders="byId" @open="show" @create="create" />
      <div v-else-if="note" class="note-pages" :class="{ 'side-by-side': peer }" :style="{ '--split': ratio + '%' }">
        <NotePage v-for="(item, i) in panes" :key="(unlocked ? 'private:' : '') + item.id" ref="pages"
          :note="item" :notes="live" :selected="item === note" :side="peer ? (i ? '右' : '左') : undefined"
          :font-family="fontFamily(item)" :font-size="noteFontSize(item.fontSize, defaultSize)"
          :room-for="roomFor" :callouts="callouts" :default-cover="defaultCover" :auto-complete="autoComplete && !unlocked"
          @activate="activate(item)" @close="closePane(item)" @change="update(item, $event)"
          @open="show" @daily="daily" @tag="showTag" @notify="notify" @child="add" />
        <div v-if="peer" role="separator" aria-label="调整并排宽度" aria-orientation="vertical" tabindex="0"
          class="pane-divider" aria-valuemin="30" aria-valuemax="70" :aria-valuenow="ratio"
          @pointerdown.prevent="($event.currentTarget as HTMLElement).setPointerCapture($event.pointerId)"
          @pointermove="resizePanes" @dblclick="ratio = 50" @keydown.left.prevent="ratio = Math.max(30, ratio - 5)"
          @keydown.right.prevent="ratio = Math.min(70, ratio + 5)" />
      </div>
      <div v-else ref="scroll" class="page-scroll">
        <section class="collection">
          <div class="r collection-head">
            <h1 class="sp cut">{{ heading }}</h1>
            <template v-if="folder?.id">
              <button class="square" title="新建子文件夹" @click="ask('新建子文件夹', undefined, folder.id)"><FolderPlus :size="18" /></button>
              <button class="square" title="重命名文件夹" @click="ask('重命名文件夹')"><I name="edit" /></button>
              <button class="square" title="删除文件夹" @click="ask('删除文件夹')"><I name="trash" /></button>
            </template>
            <template v-if="section !== 'tasks' && section !== 'trash'">
              <label v-if="section !== 'search'" class="r finder">
                <I name="search" :size="16" />
                <input :key="current.position" ref="listSearch" v-model="current.filter" aria-label="搜索当前列表"
                  :placeholder="folder || unlocked ? '搜索此文件夹' : '搜索标题、正文或标签'"
                  @keydown.enter="!$event.isComposing && matches[0] && show(matches[0].id)" />
                <button v-if="current.filter" title="清除筛选" @mousedown.prevent @click="current.filter = ''; listSearch?.focus()">
                  <I name="close" :size="14" />
                </button>
              </label>
              <button class="r time-order" :title="hasOrder ? '切换手动排序和时间排序' : '按最后编辑时间排序'" @click="cycleSort">
                <GripVertical v-if="sortMode === 'manual'" :size="16" />
                <ArrowUpNarrowWide v-else-if="sortMode === 'oldest'" :size="16" />
                <ArrowDownWideNarrow v-else :size="16" />
                {{ sortMode === 'manual' ? '手动排序' : sortMode === 'oldest' ? '最早在前' : '最新在前' }}
              </button>
              <GlassTrack class="viewtoggle" aria-label="文档布局">
                <button title="卡片" :aria-pressed="grid" @click="grid = true"><I name="grid" :size="16" /></button>
                <button title="列表" :aria-pressed="!grid" @click="grid = false"><I name="list" :size="16" /></button>
              </GlassTrack>
              <button class="btn primary" @click="create"><I name="plus" :size="16" />新建</button>
            </template>
          </div>
          <div v-if="(section === 'all' || section === 'private') && tagNames.length" class="note-tags tag-filters" role="group" aria-label="按标签筛选">
            <button class="tag-chip" :aria-pressed="!activeTag" @click="current.tag = ''">全部</button>
            <button v-for="tag in tagNames" :key="tag" class="tag-chip cut" :aria-pressed="activeTag === tag"
              @click="current.tag = activeTag === tag ? '' : tag">#{{ tag }}</button>
          </div>
          <template v-if="section === 'tasks'">
            <p v-if="!taskGroups.length" class="vacant">暂无任务</p>
            <div v-for="g in taskGroups" :key="g.note.id" class="group-tasks">
              <button class="r" @click="show(g.note.id)">{{ label(g.note) }} <I name="right" :size="14" /></button>
              <label v-for="(row, index) in g.rows" :key="index" class="r">
                <input v-model="row.attrs!.checked" type="checkbox" @change="save(g.note)" />
                <span>{{ plain(row.content![0]) || '未命名任务' }}</span>
              </label>
            </div>
          </template>
          <div v-else-if="section === 'private' && !keyword && !matches.length" class="vacant private-empty">
            <FolderLock :size="42" :stroke-width="1.4" />
            <p>这里还没有加密文档</p>
            <button class="blue" @click="create">新建加密文档</button>
          </div>
          <p v-else-if="!matches.length" class="vacant">{{ keyword || activeTag ? '没有匹配的文档' : '暂无文档' }}</p>
          <div v-else-if="section === 'trash'">
            <div v-for="row in matches" :key="row.id" class="r removed">
              <I name="file" /><span class="cut sp">{{ label(row) }}</span>
              <button class="blue" @click="restore(row)">恢复</button>
              <button class="danger" @click="ask('永久删除', row)">永久删除</button>
            </div>
          </div>
          <div v-else :class="grid ? 'gallery' : 'rows'">
            <button v-for="row in matches" :key="row.id" class="preview" :class="noteEdge(row, false)" :data-paper="row.paper" @click="show(row.id)"
              @dragover="sortNote($event, row)" @drop="sortNote($event, row)" @dragleave="noteDrag && (noteDrag.anchor = undefined)"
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
    </main>
    <dialog ref="dialog" @close="resetDialog" @cancel="busy && $event.preventDefault()">
      <h3 class="r"><FolderLock v-if="passwordPrompt" class="blue" :size="20" />{{ modal }}</h3>
      <div v-if="modal === '移动到' && target" class="places">
        <button v-if="!unlocked" class="r" @click="openPrivate(target)">
          <FolderLock class="blue" :size="18" />加密文件夹
        </button>
        <button v-for="f in folders" :key="f.id" class="r" :title="folderPath(f)" @click="relocate(target!, f.id)">
          <I name="folder" /><span class="sp cut">{{ folderPath(f) }}</span><I v-if="!unlocked && f.id === target.folder" name="check" />
        </button>
      </div>
      <form v-else-if="passwordPrompt || modal === '移出加密文件夹'" class="folder-password" @submit.prevent="enterPrivate">
        <template v-if="passwordPrompt">
          <p v-if="target?.day">移入后将不再作为每日笔记。</p>
          <input v-model="password" type="password" aria-label="文件夹密码" placeholder="文件夹密码" autofocus
            autocomplete="off" required :disabled="busy" />
          <template v-if="modal === '设置文件夹密码'">
            <input v-model="repeat" type="password" aria-label="确认密码" placeholder="确认密码" autocomplete="off" required :disabled="busy" />
            <small>密码至少 12 个字符，忘记后无法恢复。</small>
          </template>
        </template>
        <p v-else-if="target">将「{{ label(target) }}」移到「{{ folderPath(byId.get(draft)!) }}」后，文档将以明文保存。</p>
        <small v-if="error" role="alert" class="danger">{{ error }}</small>
        <div class="r">
          <button type="button" class="btn" :disabled="busy" @click="dialog?.close()">取消</button>
          <button class="btn primary" :disabled="busy">{{ busy ? '处理中…' : folderAction }}</button>
        </div>
      </form>
      <form v-else @submit.prevent="confirm">
        <p v-if="modal === '永久删除' && target">永久删除「{{ label(target) }}」后无法恢复。</p>
        <p v-else-if="modal === '删除文件夹'">删除「{{ folder?.name }}」后，直属文档将移入「其他」，子文件夹将移至上一级。</p>
        <template v-else>
          <input v-model="draft" aria-label="文件夹名称" placeholder="文件夹名称" autofocus />
          <small v-if="duplicateName" class="danger">该文件夹已存在</small>
        </template>
        <div class="r">
          <button type="button" class="btn" @click="dialog?.close()">取消</button>
          <button v-if="modal === '永久删除' || modal === '删除文件夹'" class="btn danger">确认删除</button>
          <button v-else class="btn primary" :disabled="!draft.trim() || duplicateName">确定</button>
        </div>
      </form>
    </dialog>
    <div v-if="message" role="status" class="toast">{{ message }}</div>
  </div>
</template>
