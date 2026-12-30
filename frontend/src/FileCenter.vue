<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import {
  ArrowDown, ArrowLeft, ArrowUp, Download, Ellipsis, File, FileImage, FileSpreadsheet, FileText,
  FolderOpen, FolderPlus, LayoutGrid, List, Pencil, Presentation, Search, Trash2, Upload,
} from 'lucide-vue-next'
import I from '../../packages/ui/Icon.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { type LibraryFile, type LinkedFiles, type LinkedFolder, type Source, selectionLines, sourceName, sourceSize } from '../../packages/shared/agent'
import { useHub, call } from './store'
import { confirmReference, errorText, useAgent } from './agent'
import ConfirmDialog from './ConfirmDialog.vue'
import { documentApp } from '../../packages/shared/office'
import FileThumbnail from './FileThumbnail.vue'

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
const filter = ref('')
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
const area = ref<HTMLTextAreaElement>()
const renameInput = ref<HTMLInputElement>()
const selecting = ref(false)
const checked = computed(() => new Set(selected.value.map(f => f.id)))
const name = ref('')
const error = ref('')
const notice = ref('')
const busy = ref(false)
const dragging = ref(false)
const viewKey = 'awh:fileView:' + s.root
const grid = ref(localStorage.getItem(viewKey) !== 'list')
const categories = ['全部', '文档', '表格', '演示', 'PDF', '图片', '其他']
const category = ref('全部')
const columns = { name: '名称', type: '类型', size: '大小', get created() { return folders.value.length ? '时间' : '上传时间' } }
const sort = ref<keyof typeof columns>('created')
const ascending = ref(false)
const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
const rows = computed(() => {
  const term = query.value.trim().toLowerCase()
  return files.value.filter(f => (!filter.value || f.id.startsWith('local:' + filter.value + ':')) &&
      (f.name.toLowerCase().includes(term) || f.folder?.toLowerCase().includes(term)))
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
  if (/\.(jpe?g|png|webp|gif|bmp|avif|svg)$/i.test(name)) return { type: '图片', icon: FileImage, color: '#9060dc' }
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

async function show(file?: LibraryFile, forReference = false) {
  const app = file && documentApp(file.name)
  if (file && !forReference && app) {
    try {
      if (!s.find(app)?.builtin) throw Error('对应的内置应用不可用')
      await call('open', app)
      if (props.picker) emit('close')
      s.navigate(app)
      await call('tell', app, app + '-open', file.id)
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
  if (forReference || (props.picker && kind(file.name).type !== '图片')) await reference(file)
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
    files.value = await call('files')
    const linked: LinkedFiles = await call('linkedFiles')
    folders.value = linked.folders
    files.value = files.value.concat(linked.files)
    if (!folders.value.some(f => f.id === filter.value)) filter.value = ''
    visible.value = 200
    notice.value = folders.value.filter(f => f.warning).map(f => f.name + ' · ' + f.warning).join('，')
    const attachment = !props.picker && s.noteFileId
    const id = attachment || focus?.id || current.value?.id
    const file = files.value.find(f => f.id === id)
    await show(file, !!focus || readingText.value)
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
onMounted(() => {
  agent.fileQuery = ''
  const focus = props.picker ? props.focus : agent.reveal
  if (!props.picker) agent.reveal = undefined
  return load(focus)
})

function filterFolder(id = '') {
  filter.value = id
  query.value = ''
  category.value = '全部'
  results.value?.scrollTo(0, 0)
}
async function linkFolder() {
  busy.value = true
  try {
    const id = await call('linkFolder')
    if (!id) return
    filterFolder(id)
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
  transfer.dropEffect = busy.value ? 'none' : 'copy'
  dragging.value = !busy.value
}

function leave(event: DragEvent) {
  if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) dragging.value = false
}

function drop(event: DragEvent) {
  dragging.value = false
  const files = event.dataTransfer?.files
  if (!files?.length) return
  event.preventDefault()
  if (!busy.value) void upload(Array.from(files))
}

async function upload(dropped?: File[]) {
  busy.value = true
  try {
    const result: { added: LibraryFile[]; failed: string[] } | undefined = dropped
      ? await call('dropFiles', dropped)
      : await call('uploadFiles')
    if (!result) return
    if (result.added.length) {
      filterFolder()
      files.value.unshift(...result.added.reverse())
      await show()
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
  <section class="files" :class="{ picker }" @keydown.esc.stop="current ? show() : emit('close')"
    @dragenter="drag" @dragover="drag" @dragleave="leave" @drop="drop">
    <div v-if="dragging" class="drop-hint" role="status" @pointermove="dragging = false">
      <Upload :size="32" />
      <b>松开即可上传到文件中心</b>
    </div>
    <ConfirmDialog ref="confirmation" />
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
        <span class="sp muted">{{ rows.length }} 个文件</span>
        <label class="r find">
          <Search :size="16" />
          <input v-model="query" ref="search" type="search" aria-label="搜索文件名" placeholder="搜索文件名" />
        </label>
        <button class="tool" title="刷新文件" :disabled="busy" @click="load()"><I name="refresh" :size="16" /></button>
        <button class="btn" title="只读关联本机文件夹及子文件夹，不复制文件。对话中输入 $ 引用。" :disabled="busy" @click="linkFolder">
          <FolderPlus :size="16" />关联文件夹
        </button>
        <button class="btn primary" :disabled="busy" @click="upload()"><Upload :size="16" />上传文件</button>
        <button v-if="picker" class="tool" title="关闭文件选择" @click="emit('close')"><I name="close" /></button>
      </div>
      <div v-if="folders.length" class="r folders scroll">
        <button :aria-pressed="!filter" @click="filterFolder()">全部来源</button>
        <div v-for="folder in folders" :key="folder.id" class="r folder" :class="{ active: filter === folder.id }">
          <button class="r" :title="folder.path" :aria-pressed="filter === folder.id" @click="filterFolder(folder.id)">
            <FolderOpen :size="15" /><span class="cut">{{ folder.name }}</span>
          </button>
          <button v-if="!picker" :title="'取消关联 ' + folder.name" :disabled="busy" @click="unlinkFolder(folder)">
            <I name="close" :size="14" />
          </button>
        </div>
        <span class="muted">本机文件夹只读，输入 $ 引用</span>
      </div>
      <div v-if="files.length" class="r toolbar">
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
      <div v-if="!files.length || (filter && !rows.length && !query && category === '全部')" class="empty">
        <FolderOpen :size="45" :stroke-width="1.4" />
        <b>{{ busy ? '正在读取文件…' : folders.length ? '暂无可引用的文件' : '还没有文件' }}</b>
        <span v-if="!busy">{{ folders.length ? '请检查文件夹位置和文件格式，或刷新文件列表。' : '关联本机文件夹可直接引用原件，拖入或上传文件会保存副本。' }}</span>
      </div>
      <div v-else-if="!rows.length" class="empty">
        <Search :size="30" /><b>没有找到文件</b>
        <button class="blue" @click="query = ''; category = '全部'">清除筛选</button>
      </div>
      <div v-else ref="results" class="results scroll" :class="grid ? 'tiles' : 'listing'">
        <div v-if="!grid" class="columns">
          <button v-for="(label, key) in columns" :key="key" class="r" :class="key" @click="order(key)">
            {{ label }}<component :is="ascending ? ArrowUp : ArrowDown" v-if="key === sort" class="blue" :size="13" />
          </button>
        </div>
        <div v-for="{ file, type, icon, color } in rows.slice(0, visible)" :key="file.id" class="entry" :style="{ '--file-color': color }"
          :class="{ chosen: checked.has(file.id) }">
          <input type="checkbox" title="引用文件" :disabled="selecting" :aria-label="file.name" :checked="checked.has(file.id)"
            @change="select(file, false, $event)" />
          <button class="open-file" :title="file.folder ? file.folder + '/' + file.name : file.name" @click="show(file)" :aria-pressed="current?.id === file.id">
            <FileThumbnail v-if="grid" :key="file.name" :file="file" :type="type">
              <component :is="icon" :size="42" :stroke-width="1.5" />
            </FileThumbnail>
            <span class="r filename">
              <component :is="icon" :size="20" />
              <span class="cut">{{ file.name }}<small v-if="file.folder" class="cut muted">本机 · {{ file.folder }}</small></span>
            </span>
            <span v-if="!grid" class="type">{{ type }}</span>
            <span class="size">{{ size(file.size) }}</span>
            <span class="created">
              {{ new Date(file.created).toLocaleDateString() }}
              <span v-if="!grid" class="time">{{ new Date(file.created).toTimeString().slice(0, 5) }}</span>
            </span>
          </button>
          <button v-if="documentApp(file.name) && (picker || file.folder)" title="选择引用片段" class="tool more" @click="show(file, true)">
            <FileText :size="16" />
          </button>
          <span v-else-if="!picker && file.folder && !grid" class="tool muted" title="本机只读"><FolderOpen :size="16" /></span>
          <button v-if="!picker && !file.folder" title="更多操作" class="tool more" popovertarget="library-menu" @click="menuFile = file">
            <Ellipsis :size="18" />
          </button>
        </div>
        <button v-if="rows.length > visible" class="btn more-files" @click="visible += 200">显示更多文件</button>
      </div>
      <div v-if="!picker" id="library-menu" popover class="menu-panel" @keydown.esc.stop
        @click="($event.currentTarget as HTMLElement).hidePopover()">
        <template v-if="menuFile">
          <button v-if="kind(menuFile.name).type !== '图片'" class="r" @click="show(menuFile, true)"><FileText :size="15" />选择引用片段</button>
          <button class="r" @click="edit(menuFile)"><Pencil :size="15" />重命名</button>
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
        <button v-if="!readingText && kind(current.name).type !== '图片'" class="btn" @click="reference(current)">选择引用片段</button>
        <button v-if="picker" class="tool" title="关闭文件选择" @click="emit('close')"><I name="close" /></button>
        <template v-else-if="!current.folder">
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
.folders { flex: none; gap: 8px; margin-bottom: 14px; padding-bottom: 3px; white-space: nowrap; font-size: 13px }
.folders > * { flex: none }
.folders > span { margin-left: auto; font-size: 12px }
.folder, .folders > button { background: var(--bar); border-radius: 9px }
.folders button { gap: 6px; padding: 6px 10px; border-radius: 9px }
.folder button + button { padding: 6px; display: grid; place-items: center }
.folders button:hover, .folders .active, .folders > [aria-pressed=true] { background: var(--tint); color: var(--blue) }
.folder .cut { max-width: 14em }
.filename small { display: block; font-size: 12px; font-weight: 400 }
.more-files { grid-column: 1 / -1; margin: 12px auto; display: block }
.heading .muted, .toolbar, .preview > .r, .bottom { font-size: 13px }
.find { position: relative; color: var(--muted); width: clamp(180px, 26cqw, 340px) }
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
#library-menu {
  position-area: bottom span-left;
  position-try-fallbacks: flip-block;
  inset: auto;
  margin: 4px 0;
  width: 146px;
}
#library-menu button { width: 100%; gap: 10px }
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
  .heading { gap: 6px; padding-block: 14px }
  .heading b { font-size: 16px }
  .categories button { padding-inline: 8px }
  .listing { --cols: minmax(0, 1fr) 19% 26% }
  .listing .type { display: none }
}
@container (max-width: 590px) {
  .find { width: 100%; order: 1 }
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
