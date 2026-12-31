<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import {
  ArrowDown, ArrowLeft, ArrowUp, Download, Ellipsis, Eye, File, FileImage, FileSpreadsheet, FileText, FileVideo, Info,
  ChevronRight, Folder, FolderInput, FolderOpen, FolderPlus, LayoutGrid, Link2, List, Pencil, Presentation, Search, Trash2, Unlink, Upload,
} from 'lucide-vue-next'
import I from '../../packages/ui/Icon.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { type LibraryFile, type LibraryFolder, type LinkedFiles, type LinkedFolder, type Source, selectionLines, sourceName, sourceSize } from '../../packages/shared/agent'
import { useHub, call } from './store'
import { confirmReference, errorText, useAgent } from './agent'
import ConfirmDialog from './ConfirmDialog.vue'
import { documentApp, pictureFile, supportsReference } from '../../packages/shared/office'
import { videoMime } from '../../packages/shared/video'
import FileThumbnail from './FileThumbnail.vue'
import LibraryFolderDialog from './LibraryFolderDialog.vue'
import { folderPaths, folderTrail } from './libraryFolders'
import PhotoViewer from '../../packages/ui/PhotoViewer.vue'

const props = defineProps<{ picker?: boolean; focus?: Source; workshop?: Source[] }>()
const emit = defineEmits<{ close: []; attach: [files: Source[]] }>()
const s = useHub(),
  agent = useAgent()
const chat = agent.selected
const initial = props.workshop ?? chat.files
const search = ref<HTMLInputElement>()
const confirmation = ref<InstanceType<typeof ConfirmDialog>>()
const files = ref<LibraryFile[]>([])
const folders = ref<LinkedFolder[]>([])
const internal = ref<LibraryFolder[]>([])
const external = ref<LibraryFolder[]>([])
const folderDialog = ref<InstanceType<typeof LibraryFolderDialog>>()
const menuFolder = ref<LibraryFolder>()
const directoryMap = computed(() => new Map([...internal.value, ...external.value].map(f => [f.id, f])))
const paths = computed(() => folderPaths(directoryMap.value))
const linkedRoots = computed(() => new Map(folders.value.map(f => ['local:' + f.id, f])))
const filter = ref('')
const trail = computed(() => folderTrail(directoryMap.value, filter.value))
const readOnly = computed(() => filter.value.startsWith('local:'))
const searching = computed(() => !!query.value.trim() || category.value !== '全部')
const counts = computed(() => {
  const totals = new Map<string, number>()
  function add(id = '') { totals.set(id, (totals.get(id) ?? 0) + 1) }
  for (const folder of directoryMap.value.values()) add(folder.parent)
  for (const file of files.value) add(file.directory)
  return totals
})
const visible = ref(200)
const query = ref(props.picker ? agent.fileQuery : '')
const selected = ref<Source[]>(props.picker ? initial.map(f => ({ ...f })) : [])
const pinned = ref(selected.value.length > 0 && selected.value.every(f => f.pinned))
const current = ref<LibraryFile>()
const readingText = ref(false)
const backButton = ref<HTMLButtonElement>()
let opener: HTMLElement | null
const results = ref<HTMLElement>()
const menuFile = ref<LibraryFile>()
const renaming = ref<LibraryFile>()
const renameDialog = ref<HTMLDialogElement>()
const renameError = ref('')
const preview = ref<{ text: string; image: string; version: string }>()
const gallery = ref<{ files: LibraryFile[]; start: number }>()
function previewPicture(file: LibraryFile) {
  const files = rows.value.filter(row => canPreview(row.file)).map(row => row.file)
  gallery.value = { files, start: files.findIndex(f => f.id === file.id) }
}
function canPreview(file: LibraryFile) {
  return /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name) && file.size <= 32 * 1024 ** 2
}
const pictures = computed(() => gallery.value?.files.map(file => ({
  name: file.name, src: '',
  async load() {
    const data = await call('viewFile', file.id)
    if (data.format !== 'image') throw Error('无法读取图片')
    return data.image
  },
})) ?? [])
const area = ref<HTMLTextAreaElement>()
const renameInput = ref<HTMLInputElement>()
const selecting = ref(false)
const checked = computed(() => new Set(selected.value.map(f => f.id)))
const name = ref('')
const error = ref('')
const notice = ref('')
const busy = ref(false)
const dragging = ref(false)
const moving = ref<LibraryFile>()
const dropTarget = ref<string>()
const viewKey = 'awh:fileView:' + s.root
const grid = ref(localStorage.getItem(viewKey) !== 'list')
const categories = ['全部', '文档', '表格', '演示', 'PDF', '图片', '视频', '其他']
const category = ref('全部')
const columns = { name: '名称', type: '类型', size: '大小', get created() { return folders.value.length ? '时间' : '上传时间' } }
const sort = ref<keyof typeof columns>('created')
const ascending = ref(false)
const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
const scope = computed(() => {
  const ids = new Set([filter.value])
  if (searching.value) {
    const children = new Map<string, string[]>()
    for (const { id, parent } of directoryMap.value.values()) {
      if (!children.has(parent)) children.set(parent, [])
      children.get(parent)!.push(id)
    }
    for (const id of ids) for (const child of children.get(id) ?? []) ids.add(child)
  }
  return ids
})
const directories = computed(() => {
  if (category.value !== '全部') return []
  const term = query.value.trim().toLowerCase()
  return [...directoryMap.value.values()]
    .filter(f => scope.value.has(f.parent) && f.name.toLowerCase().includes(term))
    .sort((a, b) => collator.compare(a.name, b.name) * (sort.value === 'name' && !ascending.value ? -1 : 1))
})
function location(file: LibraryFile) {
  return file.folder || paths.value.get(file.directory ?? '')
}
const rows = computed(() => {
  const term = query.value.trim().toLowerCase()
  return files.value.filter(f => scope.value.has(f.directory ?? '') &&
      (f.name.toLowerCase().includes(term) || location(f)?.toLowerCase().includes(term)))
    .map(file => ({ file, ...kind(file.name) }))
    .filter(row => category.value === '全部' || row.type === category.value)
    .sort((a, b) => {
      const key = sort.value
      const diff = key === 'type' ? collator.compare(a.type, b.type)
        : key === 'name' ? collator.compare(a.file.name, b.file.name) : a.file[key] - b.file[key]
      return ascending.value ? diff : -diff
    })
})

function kind(name: string) {
  if (pictureFile.test(name)) return { type: '图片', icon: FileImage, color: '#9060dc' }
  if (videoMime(name)) return { type: '视频', icon: FileVideo, color: '#087f97' }
  if (/\.(csv|tsv|xlsx?)$/i.test(name)) return { type: '表格', icon: FileSpreadsheet, color: '#15976b' }
  if (/\.pptx?$/i.test(name)) return { type: '演示', icon: Presentation, color: '#e7752b' }
  if (/\.pdf$/i.test(name)) return { type: 'PDF', icon: FileText, color: '#e05157' }
  if (/\.(txt|md|markdown|docx?|rtf)$/i.test(name)) return { type: '文档', icon: FileText, color: '#3979e9' }
  return { type: '其他', icon: File, color: '#75859e' }
}
function switchView(value: boolean) {
  grid.value = value
  localStorage.setItem(viewKey, value ? 'grid' : 'list')
}
function order(key: keyof typeof columns) {
  ascending.value = key === sort.value ? !ascending.value : key === 'name' || key === 'type'
  sort.value = key
  results.value?.scrollTo(0, 0)
}
function size(bytes: number) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 ** 2) return (bytes / 1024).toFixed(1) + ' KiB'
  return (bytes / 1024 ** 2).toFixed(1) + ' MiB'
}

function canSelectText(file: LibraryFile) {
  return supportsReference(file.name) && kind(file.name).type !== '图片'
}

async function show(file?: LibraryFile, mode: 'open' | 'reference' | 'details' = 'open') {
  const app = file && documentApp(file.name)
  if (file && mode === 'open' && app) {
    try {
      if (!s.find(app)?.builtin || !s.find(app)?.enabled) throw Error('对应的内置应用不可用')
      await call('open', app)
      const media = app === 'image-editor' || app === 'video-player'
        ? rows.value.filter(row => documentApp(row.file.name) === app).map(({ file: { id, name, size } }) => ({ id, name, size }))
        : []
      if (media.length && !props.picker) s.mediaReturn = {
        query: query.value, category: category.value, filter: filter.value, sort: sort.value,
        ascending: ascending.value, visible: visible.value, top: results.value?.scrollTop ?? 0, id: file.id,
      }
      if (props.picker) emit('close')
      s.navigate(app)
      if (app === 'image-editor') await s.openImages(media.map(item => item.id), file.id)
      else if (app === 'video-player') {
        const index = media.findIndex(item => item.id === file.id)
        await call('tell', app, 'video-player-open', index >= 0 ? { files: media, index } : { files: [file], index: 0 })
      }
      else await call('tell', app, app + '-open', file.id)
    } catch (e) {
      s.fail(e)
    }
    return
  }
  if (file && !current.value) opener = document.activeElement as HTMLElement
  current.value = file
  readingText.value = false
  preview.value = undefined
  error.value = ''
  if (!file) {
    await nextTick()
    opener?.focus({ preventScroll: true })
    opener = null
    return
  }
  if (mode === 'reference' || (props.picker && mode === 'open' && canSelectText(file))) await reference(file)
  else nextTick(() => backButton.value?.focus())
}

async function reference(file: LibraryFile) {
  try {
    const data = preview.value ?? await call('previewFile', file.id)
    if (file.id !== current.value?.id) return
    preview.value = data
    if (!data.text) throw Error('没有可供选择的正文，请勾选文件进行引用。')
    readingText.value = true
    error.value = ''
  } catch (e) {
    if (file.id === current.value?.id) error.value = errorText(e)
  }
}

onUnmounted(window.desktop.listen(({ type, payload }) => {
  if (type === 'sync-applied' && payload.keys.some((key: string) => key.startsWith('file:')))
    void load()
}))
async function load(focus?: Source) {
  busy.value = true
  notice.value = ''
  try {
    const [copies, stored, linked]: [LibraryFile[], LibraryFolder[], LinkedFiles] =
      await Promise.all([call('files'), call('libraryFolders'), call('linkedFiles', 'open')])
    internal.value = stored
    external.value = linked.directories
    folders.value = linked.folders
    files.value = copies.concat(linked.files)
    if (!directoryMap.value.has(filter.value)) filter.value = ''
    visible.value = 200
    notice.value = folders.value.filter(f => f.warning).map(f => f.name + ' · ' + f.warning).join('，')
    const attachment = !props.picker && s.noteFileId
    const id = attachment || focus?.id || current.value?.id
    const file = files.value.find(f => f.id === id)
    if (file && (focus || attachment)) filter.value = file.directory ?? ''
    await show(file, attachment ? 'open' : focus || readingText.value ? 'reference' : 'details')
    if (attachment) {
      s.noteFileId = ''
      if (!file) notice.value = '附件已从文件中心删除。'
      return
    }
    if (!focus) return
    if (!focus.id) notice.value = '旧版引用已失效，请上传文件并重新选择。'
    else if (!file) notice.value = focus.id.startsWith('local:') ? '本机文件不可用或文件夹已取消关联。' : '文件已删除。'
    else if (preview.value && preview.value.version !== focus.version) notice.value = '文件已更新，请核对当前内容。'
    else {
      await nextTick()
      area.value?.focus()
      area.value?.setSelectionRange(focus.start, focus.end)
    }
  } catch (e) {
    notice.value = errorText(e)
  } finally {
    busy.value = false
    if (props.picker && !focus) nextTick(() => search.value?.focus())
  }
}
onMounted(async () => {
  agent.fileQuery = ''
  const focus = props.picker ? props.focus : agent.reveal
  const previous = !props.picker && !focus && !s.noteFileId && s.mediaReturn
  if (!props.picker) s.mediaReturn = undefined
  if (!props.picker) agent.reveal = undefined
  await load(focus)
  if (previous) {
    query.value = previous.query
    category.value = previous.category
    if (directoryMap.value.has(previous.filter)) filter.value = previous.filter
    sort.value = previous.sort
    ascending.value = previous.ascending
    visible.value = previous.visible
    await nextTick()
    results.value?.scrollTo(0, previous.top)
    const index = rows.value.findIndex(row => row.file.id === previous.id)
    results.value?.querySelectorAll<HTMLButtonElement>('.open-file')[index]?.focus({ preventScroll: true })
  }
})

function filterFolder(id = '') {
  if (current.value) void show()
  filter.value = id
  query.value = ''
  category.value = '全部'
  visible.value = 200
  results.value?.scrollTo(0, 0)
}
async function refreshInternal() {
  try {
    const [copies, stored] = await Promise.all([call('files'), call('libraryFolders')])
    internal.value = stored
    files.value = copies.concat(files.value.filter(f => f.folder))
    if (current.value) await show()
    notice.value = ''
  } catch (e) {
    notice.value = errorText(e)
  }
}
async function removeDirectory(folder: LibraryFolder) {
  if (counts.value.has(folder.id)) {
    notice.value = '请先移出其中的文件和子文件夹，再删除空文件夹。'
    return
  }
  if (!await confirmation.value?.ask('删除文件夹', '确定删除空文件夹「' + folder.name + '」？')) return
  try {
    await call('removeLibraryFolder', folder.id)
    await refreshInternal()
  } catch (e) {
    notice.value = errorText(e)
  }
}
function startMove(event: DragEvent, file: LibraryFile) {
  if (!event.dataTransfer || file.folder || props.picker || busy.value) return
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('application/x-awh-library-file', file.id)
  moving.value = file
}
function overFolder(event: DragEvent, id: string) {
  if (!moving.value || !event.dataTransfer || id.startsWith('local:') || id === (moving.value.directory ?? '')) return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'move'
  dropTarget.value = id
}
function endMove() {
  moving.value = undefined
  dropTarget.value = undefined
}
async function dropInto(event: DragEvent, id: string) {
  if (!moving.value || dropTarget.value !== id) return
  event.preventDefault()
  const file = moving.value
  endMove()
  try {
    await call('moveLibraryFile', file.id, id)
    await refreshInternal()
    s.toast('已移至' + (paths.value.get(id) || '根目录'))
  } catch (e) {
    notice.value = errorText(e)
  }
}
async function linkFolder() {
  busy.value = true
  try {
    const id = await call('linkFolder')
    if (!id) return
    filterFolder()
    await load()
  } catch (e) {
    notice.value = errorText(e)
  } finally {
    busy.value = false
  }
}
async function unlinkFolder(folder: LinkedFolder) {
  if (!await confirmation.value?.ask('取消关联', '移除「' + folder.name + '」及其草稿引用？本机文件不会被删除。')) return
  try {
    await call('unlinkFolder', folder.id)
    const prefix = 'local:' + folder.id + ':'
    selected.value = selected.value.filter(f => !f.id?.startsWith(prefix))
    agent.updateFile(f => !!f.id?.startsWith(prefix))
    await load()
  } catch (e) {
    notice.value = errorText(e)
  }
}

function drag(event: DragEvent) {
  const transfer = event.dataTransfer
  if (!transfer?.types.includes('Files')) return
  event.preventDefault()
  transfer.dropEffect = busy.value || readOnly.value ? 'none' : 'copy'
  dragging.value = !busy.value && !readOnly.value
}

function leave(event: DragEvent) {
  if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) dragging.value = false
}

function drop(event: DragEvent) {
  dragging.value = false
  const files = event.dataTransfer?.files
  if (!files?.length) return
  event.preventDefault()
  if (!busy.value && !readOnly.value) void upload(Array.from(files))
}

async function upload(dropped?: File[]) {
  const destination = filter.value
  if (readOnly.value) return
  busy.value = true
  try {
    const result: { added: LibraryFile[]; failed: string[] } | undefined = dropped
      ? await call('dropFiles', dropped, destination)
      : await call('uploadFiles', destination)
    if (!result) return
    if (result.added.length) {
      filterFolder(destination)
      files.value.unshift(...result.added.reverse())
      results.value?.scrollTo(0, 0)
    }
    notice.value = result.failed.length ? '未上传 · ' + result.failed.join('、') : ''
  } catch (e) {
    notice.value = errorText(e)
  } finally {
    busy.value = false
  }
}
async function edit(file: LibraryFile) {
  renaming.value = file
  renameError.value = ''
  name.value = file.name
  await nextTick()
  renameDialog.value?.showModal()
  const dot = file.name.lastIndexOf('.')
  renameInput.value?.setSelectionRange(0, dot > 0 ? dot : file.name.length)
}
async function rename(file: LibraryFile) {
  try {
    file.name = await call('renameFile', file.id, name.value)
    agent.updateFile(file.id, file.name)
    for (const f of selected.value) if (f.id === file.id) f.path = file.name
    notice.value = ''
    renameDialog.value?.close()
  } catch (e) {
    renameError.value = errorText(e)
  }
}
async function saveAs(file: LibraryFile) {
  try {
    if (await call('saveFileAs', file.id)) s.toast('文件已另存')
  } catch (e) {
    notice.value = errorText(e)
  }
}
async function deleteFile(file: LibraryFile) {
  if (!(await confirmation.value?.ask('删除文件', '将永久删除文件中心的「' + file.name + '」。上传前的原文件不受影响。'))) return
  try {
    await call('deleteFile', file.id)
    files.value = files.value.filter(f => f.id !== file.id)
    selected.value = selected.value.filter(f => f.id !== file.id)
    agent.updateFile(file.id)
    notice.value = ''
    await show()
  } catch (e) {
    notice.value = errorText(e)
  }
}

function remove(file: Source) {
  selected.value = selected.value.filter(f => f !== file)
}
async function select(file: LibraryFile, part = false, event?: Event) {
  const old = selected.value.find(f => f.id === file.id)
  // Keep the checkbox tied to the confirmed selection while preview and consent are pending.
  const checkbox = event?.target as HTMLInputElement | undefined
  if (checkbox) checkbox.checked = !!old
  if (selecting.value) return
  if (!part && old) return remove(old)
  selecting.value = true
  notice.value = ''
  try {
    const data = (current.value?.id === file.id && preview.value) || await call('previewFile', file.id)
    if (!files.value.some(f => f.id === file.id)) return
    const start = part ? area.value!.selectionStart : 0
    const end = part ? area.value!.selectionEnd : data.text.length
    if (!data.image && start === end) {
      error.value = '请先在预览中选中要引用的文字。'
      return
    }
    if (!(await confirmReference(file.name, confirmation.value!.ask))) return
    if (old) remove(old)
    error.value = ''
    selected.value.push({
      id: file.id, path: file.name, image: !!data.image, version: data.version, start, end, pinned: pinned.value,
      selectedLines: part ? selectionLines(data.text.slice(start, end)) : undefined,
    })
    await nextTick()
    checkbox?.closest('.entry')?.scrollIntoView({ block: 'nearest' })
  } catch (e) {
    notice.value = errorText(e)
  } finally {
    selecting.value = false
  }
}
function apply(fresh = false) {
  if (props.workshop) {
    emit('attach', selected.value)
    emit('close')
    return
  }
  const target = fresh ? agent.start() : chat
  const prior = props.picker ? [] : target.files.filter(f => !selected.value.some(p => p.id === f.id))
  target.files = [...prior, ...selected.value]
  target.warning = ''
  if (!props.picker) agent.enter(target)
  emit('close')
}
</script>

<template>
  <section class="files" :class="{ picker, moving: !!moving }" @keydown.esc.stop="current ? show() : emit('close')"
    @dragenter="drag" @dragover="drag" @dragleave="leave" @drop="drop">
    <div v-if="dragging" class="drop-hint" role="status" @pointermove="dragging = false">
      <Upload :size="32" />
      <b>松开即可上传到文件中心</b>
    </div>
    <ConfirmDialog ref="confirmation" />
    <LibraryFolderDialog ref="folderDialog" :folders="internal" @changed="refreshInternal" />
    <PhotoViewer v-if="gallery" :items="pictures" :start="gallery.start" @close="gallery = undefined">
      <template #thumbnail="{ index }">
        <FileThumbnail class="film-thumb" :file="gallery.files[index]" type="图片"><FileImage :size="16" /></FileThumbnail>
      </template>
    </PhotoViewer>
    <dialog ref="renameDialog" aria-label="重命名" @keydown.stop>
      <form v-if="renaming" class="modal" @submit.prevent="rename(renaming)">
        <h2>重命名</h2>
        <input ref="renameInput" v-model="name" aria-label="文件名" maxlength="255" autofocus />
        <span v-if="renameError" role="alert">{{ renameError }}</span>
        <div class="r fields">
          <span class="sp"></span>
          <button class="btn" type="button" @click="renameDialog?.close()">取消</button>
          <button class="btn primary" :disabled="!name.trim()">保存</button>
        </div>
      </form>
    </dialog>
    <div v-if="notice" class="r notice" role="alert">
      <span class="sp scroll">{{ notice }}</span>
      <button title="关闭提示" @click="notice = ''"><I name="close" :size="15" /></button>
    </div>
    <div v-show="!readingText" class="library">
      <div class="r heading">
        <FolderOpen class="blue" :size="23" />
        <b>{{ picker ? '从文件中心引用' : '文件中心' }}</b>
        <span class="sp muted"><template v-if="directories.length">{{ directories.length }} 个文件夹 · </template>{{ rows.length }} 个文件</span>
        <label class="r find">
          <Search :size="16" />
          <input v-model="query" ref="search" type="search" aria-label="搜索文件名" placeholder="搜索文件名" />
        </label>
        <button class="tool" title="刷新文件" :disabled="busy" @click="load()"><I name="refresh" :size="16" /></button>
        <button v-if="!readOnly" class="btn" :disabled="busy" @click="folderDialog?.create(filter)">
          <FolderPlus :size="16" />新建文件夹
        </button>
        <button v-if="!filter" class="btn" title="只读关联本机文件夹及子文件夹，不复制文件。对话中输入 $ 引用。" :disabled="busy" @click="linkFolder">
          <Link2 :size="16" />关联文件夹
        </button>
        <button v-if="!readOnly" class="btn primary" :disabled="busy" @click="upload()"><Upload :size="16" />上传文件</button>
        <button v-if="picker" class="tool" title="关闭文件选择" @click="emit('close')"><I name="close" /></button>
      </div>
      <nav v-if="trail.length" class="r breadcrumbs" aria-label="文件夹路径">
        <button class="tool" title="返回上一级" @click="filterFolder(trail.at(-1)?.parent)"><ArrowLeft :size="17" /></button>
        <div class="r scroll sp">
          <button :class="{ destination: dropTarget === '' }" @click="filterFolder()"
            @dragover="overFolder($event, '')" @dragleave="dropTarget = undefined" @drop="dropInto($event, '')">根目录</button>
          <template v-for="folder in trail" :key="folder.id">
            <ChevronRight :size="14" class="muted" />
            <button class="cut" :title="folder.name" :aria-current="folder.id === filter ? 'page' : undefined"
              :class="{ destination: dropTarget === folder.id }" @dragover="overFolder($event, folder.id)"
              @dragleave="dropTarget = undefined" @drop="dropInto($event, folder.id)"
              @click="filterFolder(folder.id)">{{ folder.name }}</button>
          </template>
        </div>
        <span v-if="readOnly" class="r muted"><Link2 :size="14" />本机只读</span>
      </nav>
      <div v-if="files.length || directoryMap.size" class="r toolbar">
        <GlassTrack class="categories" aria-label="筛选文件类型">
          <button v-for="item in categories" :key="item" :aria-pressed="category === item" @click="category = item">
            {{ item }}
          </button>
        </GlassTrack>
        <select v-model="category" class="filter" aria-label="文件类型">
          <option v-for="item in categories" :key="item">{{ item }}</option>
        </select>
        <div class="r views">
          <select :value="sort" aria-label="排序方式" @change="order(($event.target as HTMLSelectElement).value as keyof typeof columns)">
            <option v-for="(label, key) in columns" :key="key" :value="key">{{ label }}</option>
          </select>
          <button class="tool" :title="ascending ? '切换为降序' : '切换为升序'" @click="order(sort)">
            <component :is="ascending ? ArrowUp : ArrowDown" :size="16" />
          </button>
          <GlassTrack aria-label="文件展示方式">
            <button class="tool" title="列表视图" :aria-pressed="!grid" @click="switchView(false)"><List :size="17" /></button>
            <button class="tool" title="内容块视图" :aria-pressed="grid" @click="switchView(true)"><LayoutGrid :size="16" /></button>
          </GlassTrack>
        </div>
      </div>
      <div v-if="!rows.length && !directories.length && !searching" class="empty">
        <FolderOpen :size="45" :stroke-width="1.4" />
        <b>{{ busy ? '正在读取文件…' : readOnly ? '暂无可显示的文件' : filter ? '此文件夹为空' : '还没有文件' }}</b>
        <span v-if="!busy">{{ readOnly ? '仅显示可打开或引用的文件。' : filter ? '拖入文件或点击「上传文件」，也可以新建子文件夹。' : '关联本机文件夹可直接引用原件，拖入或上传文件会保存副本。' }}</span>
      </div>
      <div v-else-if="!rows.length && !directories.length" class="empty">
        <Search :size="30" /><b>没有找到文件</b>
        <button class="blue" @click="query = ''; category = '全部'">清除筛选</button>
      </div>
      <div v-else ref="results" class="results scroll" :class="grid ? 'tiles' : 'listing'">
        <div v-if="!grid" class="columns">
          <button v-for="(label, key) in columns" :key="key" class="r" :class="key" @click="order(key)">
            {{ label }}<component :is="ascending ? ArrowUp : ArrowDown" v-if="key === sort" class="blue" :size="13" />
          </button>
        </div>
        <div v-for="folder in directories.slice(0, visible)" :key="folder.id" class="r directory"
          :class="{ linked: folder.id.startsWith('local:'), destination: dropTarget === folder.id }"
          @dragover="overFolder($event, folder.id)" @dragleave="dropTarget = undefined" @drop="dropInto($event, folder.id)">
          <button class="r enter-folder" :title="linkedRoots.get(folder.id)?.path || paths.get(folder.id)"
            :aria-label="'打开文件夹 ' + folder.name" @click="filterFolder(folder.id)">
            <span class="folder-icon">
              <Folder :size="30" :stroke-width="1.5" />
              <Link2 v-if="folder.id.startsWith('local:')" class="badge" :size="14" />
            </span>
            <span class="sp cut">
              <b class="cut">{{ folder.name }}</b>
              <small class="cut muted">
                <template v-if="searching && folder.parent">{{ paths.get(folder.parent) }} · </template>
                <template v-if="folder.id.startsWith('local:')">本机只读 · </template>
                {{ linkedRoots.get(folder.id)?.warning || (counts.get(folder.id) ?? 0) + ' 项' }}
              </small>
            </span>
          </button>
          <button v-if="!picker && linkedRoots.has(folder.id)" class="tool muted" :title="'取消关联 ' + folder.name"
            :disabled="busy" @click="unlinkFolder(linkedRoots.get(folder.id)!)"><Unlink :size="16" /></button>
          <button v-else-if="!picker && !folder.id.startsWith('local:')" class="tool muted" title="文件夹操作"
            popovertarget="directory-menu" @click="menuFolder = folder"><Ellipsis :size="18" /></button>
        </div>
        <div v-for="{ file, type, icon, color } in rows.slice(0, visible)" :key="file.id" class="entry" :style="{ '--file-color': color }"
          :class="{ chosen: checked.has(file.id) }">
          <input type="checkbox" title="引用文件" :disabled="selecting || !supportsReference(file.name)" :aria-label="file.name" :checked="checked.has(file.id)"
            @change="select(file, false, $event)" />
          <button class="open-file" :title="location(file) ? location(file) + '/' + file.name : file.name" @click="show(file)" :aria-pressed="current?.id === file.id"
            :draggable="!picker && !file.folder && !busy" @dragstart="startMove($event, file)" @dragend="endMove">
            <FileThumbnail v-if="grid" :key="file.name" :file="file" :type="type">
              <component :is="icon" :size="42" :stroke-width="1.5" />
            </FileThumbnail>
            <span class="r filename">
              <component :is="icon" :size="20" />
              <span class="cut">{{ file.name }}<small v-if="searching && location(file)" class="cut muted">{{ file.folder ? '本机 · ' : '' }}{{ location(file) }}</small></span>
            </span>
            <span v-if="!grid" class="type">{{ type }}</span>
            <span class="size">{{ size(file.size) }}</span>
            <span class="created">
              {{ new Date(file.created).toLocaleDateString() }}
              <span v-if="!grid" class="time">{{ new Date(file.created).toTimeString().slice(0, 5) }}</span>
            </span>
          </button>
          <button v-if="canPreview(file)" title="预览图片" class="tool preview-picture" @click="previewPicture(file)"><Eye :size="17" /></button>
          <button v-else-if="documentApp(file.name) && canSelectText(file) && (picker || file.folder)" title="选择引用片段" class="tool more" @click="show(file, 'reference')">
            <FileText :size="16" />
          </button>
          <span v-else-if="!picker && file.folder && !grid" class="tool muted" title="本机只读"><FolderOpen :size="16" /></span>
          <button v-if="!picker && !file.folder" title="更多操作" class="tool more" popovertarget="library-menu" @click="menuFile = file">
            <Ellipsis :size="18" />
          </button>
        </div>
        <button v-if="rows.length > visible || directories.length > visible" class="btn more-files" @click="visible += 200">显示更多</button>
      </div>
      <div v-if="!picker" id="directory-menu" popover class="menu-panel" @keydown.esc.stop
        @click="($event.currentTarget as HTMLElement).hidePopover()">
        <template v-if="menuFolder">
          <button class="r" @click="folderDialog?.rename(menuFolder)"><Pencil :size="15" />重命名</button>
          <button class="r" @click="folderDialog?.move(menuFolder)"><FolderInput :size="16" />移动到</button>
          <button class="r danger" @click="removeDirectory(menuFolder)"><Trash2 :size="15" />删除文件夹</button>
        </template>
      </div>
      <div v-if="!picker" id="library-menu" popover class="menu-panel" @keydown.esc.stop
        @click="($event.currentTarget as HTMLElement).hidePopover()">
        <template v-if="menuFile">
          <button class="r" @click="show(menuFile, 'details')"><Info :size="15" />文件详情</button>
          <button v-if="canSelectText(menuFile)" class="r" @click="show(menuFile, 'reference')"><FileText :size="15" />选择引用片段</button>
          <button class="r" @click="edit(menuFile)"><Pencil :size="15" />重命名</button>
          <button class="r" @click="folderDialog?.move(menuFile)"><FolderInput :size="16" />移动到</button>
          <button class="r" @click="saveAs(menuFile)"><Download :size="16" />另存为</button>
          <button class="r danger" @click="deleteFile(menuFile)"><Trash2 :size="15" />删除文件</button>
        </template>
      </div>
    </div>
    <div v-if="current" :class="readingText ? 'preview' : 'file-details'" tabindex="-1">
      <div class="r actions">
        <button ref="backButton" :title="readingText ? '返回文件中心' : '关闭文件详情'" class="tool" @click="show()"><ArrowLeft v-if="readingText" :size="19" /><I v-else name="close" /></button>
        <input v-if="readingText" type="checkbox" title="引用文件" :disabled="selecting" :aria-label="current.name" :checked="checked.has(current.id)"
          @change="select(current, false, $event)" />
        <div class="sp cut">
          <b>{{ current.name }}</b>
          <div class="muted cut">{{ size(current.size) }} · {{ new Date(current.created).toLocaleDateString() }} {{ current.folder ? '修改 · 本机只读 · ' + current.folder : '上传' }}</div>
        </div>
        <button v-if="!readingText && canSelectText(current)" class="btn" @click="reference(current)">选择引用片段</button>
        <button v-if="picker" class="tool" title="关闭文件选择" @click="emit('close')"><I name="close" /></button>
        <template v-else-if="!current.folder">
          <button class="tool" title="移动到" @click="folderDialog?.move(current)"><FolderInput :size="16" /></button>
          <button class="tool" title="重命名" @click="edit(current)"><Pencil :size="16" /></button>
          <button class="tool" title="另存为" @click="saveAs(current)"><Download :size="17" /></button>
          <button class="tool danger" title="删除文件" @click="deleteFile(current)"><Trash2 :size="16" /></button>
        </template>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
      <template v-if="preview?.text && readingText">
        <textarea ref="area" aria-label="引用正文" readonly :value="preview.text"></textarea>
        <div class="r">
          <span class="muted">正文 · {{ preview.text.length }} 字符</span><span class="sp"></span>
          <button class="blue" @mousedown.prevent @click="select(current, true)">选择片段</button>
        </div>
      </template>

    </div>
    <div v-if="selected.length || (picker && initial.length)" class="bottom">
      <div v-if="selected.length" class="r refs scroll">
        已选 {{ selected.length }} 个文件
        <button v-for="f in selected" :key="f.id || f.path" :title="f.path" class="r" @click="remove(f)">
          <I name="file" :size="15" class="blue" />{{ sourceName(f, selected) }} ·
          {{ sourceSize(f) }}<I name="close" :size="13" />
        </button>
      </div>
      <div class="r buttons">
        <label class="r"
          ><input
            type="checkbox"
            v-model="pinned"
            @change="selected.forEach((f) => (f.pinned = pinned))"
          />固定到本对话</label
        >
        <span class="sp"></span>
        <button v-if="picker" @click="emit('close')">取消</button>
        <button v-else :disabled="!selected.length" @click="apply(true)">新建对话</button>
        <button
          class="btn primary"
          :disabled="!selected.length && (!picker || !initial.length)"
          @click="apply()"
        >
          {{ picker ? '添加到对话' : '添加到智能体' }}
        </button>
      </div>
    </div>
  </section>
</template>
<style scoped>
.files,
.library,
.preview {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.files {
  --inset: clamp(14px, 2vw, 32px);
  container-type: inline-size;
  position: relative;
  flex: 1;
  overflow: hidden;
  font-size: 14px;
  background: var(--paper);
}
.drop-hint {
  position: absolute;
  inset: 12px;
  z-index: 2;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 10px;
  border: 2px dashed color-mix(in srgb, var(--blue) 70%, transparent);
  border-radius: 14px;
  color: var(--blue);
  background: color-mix(in srgb, var(--paper) 78%, transparent);
  backdrop-filter: blur(8px);
}
.picker {
  border: 1px solid var(--border);
  border-radius: 18px;
  box-shadow: 0 5px 20px #2238640b;
  margin: 10px 0 16px;
  max-height: 600px;
}
.buttons,
.refs {
  padding: 14px 20px;
  gap: 14px;
  flex-wrap: wrap;
}
.library, .preview, .results { flex: 1; min-height: 0 }
.library { padding: 0 var(--inset) }
.heading { gap: 10px; padding: 24px 0 18px; flex-wrap: wrap }
.heading b { font-size: 20px }
.breadcrumbs { gap: 6px; margin: -6px 0 12px; font-size: 13px }
.breadcrumbs .scroll { min-width: 0; white-space: nowrap }
.breadcrumbs .scroll > * { flex: none }
.breadcrumbs .scroll button { max-width: 16em; padding: 6px; border-radius: 7px }
.breadcrumbs button:hover { color: var(--blue); background: var(--tint) }
.breadcrumbs [aria-current] { font-weight: 600 }
.breadcrumbs > span { gap: 5px; font-size: 12px; flex: none }
.directory { min-width: 0; padding-right: 8px; align-self: start }
.tiles .directory {
  border: 1px solid var(--border); border-radius: 13px;
  background: color-mix(in srgb, var(--paper) 86%, transparent);
}
.listing .directory { border-bottom: 1px solid var(--border) }
.tiles .directory + .entry { grid-column-start: 1 }
.files .destination { outline: 2px solid var(--blue); outline-offset: -2px; background: var(--tint) }
.files.moving .directory > * { pointer-events: none }
.directory:hover, .directory:focus-within { background: var(--tint) }
.enter-folder { min-width: 0; flex: 1; gap: 12px; text-align: left; padding: 14px; border-radius: inherit }
.listing .enter-folder { padding: 8px 12px }
.enter-folder b, .enter-folder small { display: block; font-weight: 500 }
.enter-folder small { font-size: 12px; margin-top: 3px; font-weight: 400 }
.folder-icon { position: relative; display: flex; flex: none; color: #c38a23 }
.folder-icon > svg:first-child { fill: #ffd474 }
.linked .folder-icon { color: var(--blue) }
.linked .folder-icon > svg:first-child { fill: color-mix(in srgb, var(--blue) 20%, var(--paper)) }
.folder-icon .badge { position: absolute; right: -3px; bottom: 0; border-radius: 5px; background: var(--paper) }
.filename small { display: block; font-size: 12px; font-weight: 400 }
.more-files { grid-column: 1 / -1; margin: 12px auto; display: block }
.heading .muted, .toolbar, .preview > .r, .bottom { font-size: 13px }
.find { position: relative; color: var(--muted); width: clamp(150px, 21cqw, 340px) }
.find svg { position: absolute; left: 12px }
.find input { width: 100%; padding: 8px 12px 8px 36px; color: var(--secondary); height: 36px }
.toolbar { justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 16px }
.filter { display: none; min-width: 6.5em; padding: 4px 8px }
.views { margin-left: auto }
.views select { min-width: 8.5em; padding: 4px 8px; border: 0; background: transparent; box-shadow: none }
.views .glass-track { margin-left: 12px }
.tool { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 8px; flex: none }
.tool:not([aria-pressed]):hover { background: var(--tint) }
.glass-track {
  background: color-mix(in srgb, var(--muted) 9%, transparent);
  border-radius: 12px;
  padding: 3px;
}
.glass-track button { white-space: nowrap; padding: 5px 11px; height: 29px }
.glass-track .tool { width: 36px; padding: 0 }
.glass-track [aria-pressed='true'] { color: var(--blue); font-weight: 600 }
input[type='checkbox'] {
  appearance: none;
  border: 1px solid color-mix(in srgb, var(--muted) 48%, transparent);
  border-radius: 5px;
  background: color-mix(in srgb, var(--paper) 80%, transparent);
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  flex: none;
  margin: 0;
  cursor: pointer;
}
input[type='checkbox']:hover { border-color: var(--blue) }
input[type='checkbox']:checked { border-color: transparent; background: var(--blue) }
input[type='checkbox']:checked::after {
  content: '';
  width: 4px;
  height: 8px;
  margin-top: -2px;
  border: solid white;
  border-width: 0 2px 2px 0;
  transform: rotate(45deg);
}
.results { margin-inline: -6px; padding: 0 6px 18px }
.entry, .open-file { min-width: 0; position: relative }
.open-file { width: 100%; text-align: left; color: inherit }
.filename { min-width: 0; gap: 10px; font-size: 14px; font-weight: 500 }
.filename svg { color: var(--file-color) }
.size, .created, .type, .more, .columns { color: var(--muted); font-size: 13px }
.listing { --cols: minmax(0, 1fr) 15% 15% 19% }
.listing .entry { display: flex; align-items: center; padding: 0 10px; gap: 16px;
  border-bottom: 1px solid var(--border);
  background: color-mix(in srgb, var(--paper) 45%, transparent);
}
.columns, .listing .open-file {
  display: grid;
  grid-template-columns: var(--cols);
  align-items: center;
  column-gap: 12px;
}
.columns {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 0 58px 0 42px;
  border-radius: 8px;
  background: var(--bar);
}
.columns button { gap: 4px; height: 38px }
.listing .open-file { height: 54px; flex: 1 }
.picker .columns { padding-right: 10px }
.listing .entry:hover, .listing .chosen { background: color-mix(in srgb, var(--tint) 80%, var(--paper)) }
.time { margin-left: 4px; font-variant-numeric: tabular-nums }
.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 216px), 1fr));
  align-content: start;
  gap: 16px;
}
.tiles .entry {
  border: 1px solid var(--border);
  border-radius: 14px;
  background: color-mix(in srgb, var(--paper) 88%, transparent);
  box-shadow: 0 2px 4px #23366206;
}
.tiles .entry:hover, .tiles .entry:focus-within {
  border-color: color-mix(in srgb, var(--blue) 40%, var(--border));
  box-shadow: 0 4px 12px #2336620c;
}
.tiles .entry.chosen { border-color: var(--blue); box-shadow: 0 0 0 1px var(--blue) }
.files:not(.picker) .tiles:not(:has(.chosen)) .entry:not(:hover, :focus-within) input { opacity: 0 }
.tiles input { position: absolute; top: 14px; left: 14px; z-index: 1 }
.tiles .open-file { padding: 6px 6px 12px; border-radius: inherit }
.tiles .filename { margin: 11px 36px 3px 7px; gap: 7px }
.picker .tiles { --thumbnail-height: 96px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 182px), 1fr)); gap: 12px }
.picker .tiles .filename { margin-right: 6px; margin-top: 7px }
.picker .buttons, .picker .refs { padding: 8px 12px; gap: 6px }
.picker .refs { padding-bottom: 0; max-height: 52px }
.tiles .size, .tiles .created { font-size: 12px }
.tiles .size { margin-left: 34px }
.tiles .created::before { content: '·'; margin-inline: 6px }
.tiles .more { position: absolute; right: 6px; bottom: 19px }
.tiles .preview-picture { position: absolute; right: 10px; top: 10px; background: var(--paper); color: var(--secondary) }
.film-thumb { --thumbnail-height: 52px; width: 100%; --file-color: #aaa }
#library-menu, #directory-menu {
  position-area: bottom span-left;
  position-try-fallbacks: flip-block;
  inset: auto;
  margin: 4px 0;
  width: 146px;
}
#library-menu button, #directory-menu button { width: 100%; gap: 10px }
.bottom { border-top: 1px solid var(--border) }
.file-details { padding: 12px var(--inset) 0; border-top: 1px solid var(--border) }
.file-details .actions { border: 0 }
.file-details [role="alert"] { padding-bottom: 8px }
.open-file[aria-pressed="true"] { background: var(--tint) }
.preview { padding: 20px; gap: 10px }
.actions { gap: 10px; padding-bottom: 12px; border-bottom: 1px solid var(--border) }
.actions b { font-size: 16px }
@container (max-width: 880px) {
  .time { display: none }
}
@container (max-width: 720px) {
  .find { width: 100%; order: 1 }
  .heading { gap: 6px; padding-block: 14px }
  .heading b { font-size: 16px }
  .categories button { padding-inline: 8px }
  .listing { --cols: minmax(0, 1fr) 19% 26% }
  .listing .type { display: none }
}
@container (max-width: 590px) {
  .categories { display: none }
  .filter { display: flex }
  .heading { padding: 8px 0 }
  .toolbar { margin-bottom: 8px; gap: 6px }
  .picker .tiles { --thumbnail-height: 78px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 130px), 1fr)) }
  .picker .tiles .created, .picker .tiles .filename svg { display: none }
  .picker .tiles .size { margin-left: 7px }
  .picker .tiles .filename { font-size: 13px }
  .views .glass-track { margin-left: 3px }
  .listing { --cols: minmax(0, 1fr) 75px }
  .listing .created { display: none }
  .actions { gap: 5px; flex-wrap: wrap }
  .actions .glass-track { order: 1; margin: auto }
  .actions .cut { min-width: 40% }
  .heading .muted { font-size: 0 }
  .heading .btn { padding-inline: 9px }
}
@container (max-width: 390px) {
  .library { padding-inline: 12px }
  .heading > svg, .heading .btn svg { display: none }
  .heading b { font-size: 14px }
  .views select, .filter { padding-inline: 4px }
  .preview { padding: 12px }
}
.notice {
  padding: 8px 20px;
  gap: 12px;
  background: var(--tint);
}
.notice span {
  max-height: 70px;
}
.preview textarea {
  flex: 1;
  min-height: 0;
  border: 0;
  resize: none;
  line-height: 1.8;
  padding: 0;
  font-size: 15px;
}
.empty {
  flex: 1;
  display: grid;
  place-content: center;
  justify-items: center;
  color: var(--muted);
  text-align: center;
  gap: 10px;
}
.empty b {
  font-size: 17px;
  color: var(--secondary);
}
.refs {
  padding-bottom: 0;
  gap: 7px;
  max-height: 85px;
}
.refs button {
  gap: 5px;
  padding: 4px 8px;
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow-wrap: anywhere;
}
label {
  gap: 7px;
}
[role='alert'] {
  color: var(--secondary);
  overflow-wrap: anywhere;
}
</style>
