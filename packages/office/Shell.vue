<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { ArrowLeft, Check, Copy, Download, FilePlus2, FileSpreadsheet, FileText, FolderOpen, Pin, PinOff, Printer, Save, Search, Trash2 } from 'lucide-vue-next'
import type { Draft, EditorApi, Office } from './index'
import { confirmAction, copyOf, fail, notify, status, uid } from '../sdk/desk'
import type { LibraryFile } from '../shared/agent'
import { checkSize, documentApp } from '../shared/office'
import { documentSource } from '../sdk/openDocument'
import GlassTrack from '../ui/GlassTrack.vue'
import DeskDialog from '../ui/DeskDialog.vue'

const { office, data } = defineProps<{ office: Office; data: { drafts: Draft[] } }>()
const word = office.id === 'word'
const kind = word ? '文档' : '工作簿'
const format = word ? 'docx' : 'xlsx'
const plain = word ? 'txt' : 'csv'
const icon = word ? FileText : FileSpreadsheet
const fileInput = ref<HTMLInputElement>()
const editor = shallowRef<EditorApi>()
const current = shallowRef<Draft>()
const title = ref('')
const duplicate = shallowRef<Draft>()
const copyTitle = ref('')
const library = ref<LibraryFile[]>([])
const listing = ref('工作空间')
const query = ref('')
const busy = ref(false)
const saved = computed(() => data.drafts.some(d => d.id === current.value?.id))
const drafts = computed(() => data.drafts.filter(d => match(d.title)).sort((a,b) => Number(!!b.pinned)-Number(!!a.pinned) || b.modified - a.modified))
const files = computed(() => library.value.filter(f => match(f.name)))
function match(name: string) {
  return name.toLowerCase().includes(query.value.trim().toLowerCase())
}
async function refresh() {
  try { library.value = await window.awh.builtin('officeList', null) }
  catch (e) { fail(e) }
}
function store(model?: object) {
  const doc = current.value
  if (!doc) return
  title.value = title.value.trim() || doc.title
  const item = { ...doc, title: title.value, model: model ?? doc.model, modified: Date.now() }
  const index = data.drafts.findIndex(d => d.id === doc.id)
  if (index >= 0) data.drafts[index] = item
  else data.drafts.push(item)
  current.value = item
}
function select(doc?: Draft) {
  if (editor.value?.commit() === false) return false
  duplicate.value = undefined
  current.value = doc
  title.value = doc?.title ?? ''
  query.value = ''
  if (!doc) {
    listing.value = '工作空间'
    void refresh()
  }
  return true
}
function copyDialog(doc?: Draft) {
  if (editor.value?.commit() === false) return
  const source = doc ?? current.value
  if (!source) return
  const base = source.title.slice(0,88)+' - 副本'
  let i = 1
  let name = base
  while (data.drafts.some(d => d.title === name)) name = base+' '+ ++i
  copyTitle.value = name
  duplicate.value = source
}
function makeCopy() {
  const source = duplicate.value
  if (!source || !copyTitle.value.trim()) return
  const doc = { id:uid(), title:copyTitle.value.trim(), modified:Date.now(), model:copyOf(source.model) }
  if (select(doc)) store()
}
function create() {
  let i = 1
  while (data.drafts.some(d => d.title === kind + i)) i++
  if (select({ id: uid(), title: kind + i, model: office.blank(), modified: Date.now() })) store()
}
async function remove(doc: Draft) {
  if (await confirmAction('删除' + kind, '从工作空间删除「' + doc.title + '」？原文件不受影响。'))
    data.drafts = data.drafts.filter(d => d.id !== doc.id)
}
let visible = false
let pending = ''
let run = 0
async function open(input: File | string) {
  if (editor.value?.commit() === false) return
  const token = ++run
  busy.value = true
  try {
    if (input instanceof File) checkSize(input.size)
    const { name, bytes } = typeof input === 'string' ? await window.awh.builtin('officeFile', input) :
      { name: input.name, bytes: new Uint8Array(await input.arrayBuffer()) }
    if (documentApp(name) !== office.id) throw Error('请选择支持的文件格式')
    const source = await documentSource(typeof input === 'string' ? input : name, bytes)
    const existing = data.drafts.find(d => d.source === source)
    const doc = existing ?? {
      id: uid(), source, title: name.replace(/\.[^.]+$/, '') || kind,
      model: await office.openFile(name, bytes), modified: Date.now(),
    }
    if (run !== token) return
    if (!existing && JSON.stringify(doc).length > 30 * 1024 ** 2) throw Error('文档内容过大，请拆分文件后再打开。')
    if (!select(doc)) return
    if (existing) notify('已打开工作空间中的编辑副本')
    else if (word && /\.doc$/i.test(name)) notify('已打开 DOC，复杂排版可能有变化。编辑后可另存为 DOCX。')
  } catch (e) { if (token === run) fail(e) }
  finally { if (token === run) busy.value = false }
}
function pick() {
  const input = fileInput.value!
  if (input.files?.length) void open(input.files[0])
  input.value = ''
}
function drop(e: DragEvent) {
  const file = e.dataTransfer?.files[0]
  if (!file) return
  e.preventDefault()
  if (!busy.value) void open(file)
}
async function output(ext: string) {
  if (!editor.value || busy.value) return
  const api = editor.value
  const printing = ext === 'pdf' || ext === 'print'
  try {
    if (api.commit() === false) return
    busy.value = true
    if (printing) {
      api.prepare(true)
      await nextTick()
      if (ext === 'print') {
        await window.awh.builtin('print', null)
        return
      }
    }
    const base = title.value.trim().replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '').slice(0, 102)
    const content = printing ? null : await api.output(ext === plain)
    if (await window.awh.exportFile((base || kind) + '.' + ext, content)) notify('已导出 ' + ext.toUpperCase())
  } catch (e) { fail(e) }
  finally {
    if (printing) api.prepare(false)
    busy.value = false
  }
}
function save() {
  if (editor.value?.commit() !== false) store()
}
function keys(e: KeyboardEvent) {
  if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing || e.keyCode===229 || document.querySelector('dialog[open]')) return
  const key = e.key.toLowerCase()
  if (!['s','p','o','n'].includes(key) || (e.shiftKey && key!=='s')) return
  e.preventDefault()
  if (busy.value) return
  if (key === 's' && current.value) e.shiftKey ? void output(format) : save()
  if (key === 'p') void output('print')
  if (key === 'o') fileInput.value?.click()
  if (key === 'n') create()
}
onMounted(() => window.addEventListener('keydown', keys))
onUnmounted(() => window.removeEventListener('keydown', keys))
onUnmounted(window.awh.listen(({ type, payload }) => {
  if (type === office.id + '-open') pending = payload
  else if (type === 'app-visibility') visible = payload
  else return
  if (!visible || (busy.value && !pending)) return
  if (pending) {
    void open(pending)
    pending = ''
  } else if (!current.value) void refresh()
}))
</script>
<template>
  <main class="office" :class="office.id" @dragover.prevent @drop="drop">
    <input ref="fileInput" hidden type="file" :accept="word ? '.doc,.docx,.txt' : '.xlsx,.csv,.tsv'" @change="pick" />
    <section v-if="!current" class="office-home">
      <div class="home-body">
        <div class="home-head">
          <div class="office-logo">{{ word ? 'W' : 'X' }}</div>
          <div><h1>{{ word ? 'Word' : 'Excel' }}</h1><small>{{ word ? 'DOC · DOCX · TXT' : 'XLSX · CSV · TSV' }}</small></div>
          <span class="grow"></span>
          <button class="action" @click="fileInput?.click()"><FolderOpen />打开本机文件</button>
          <button class="action solid" @click="create"><FilePlus2 />新建{{ kind }}</button>
        </div>
        <div class="shelf-bar">
          <GlassTrack aria-label="文件来源">
            <button v-for="t of ['工作空间','文件中心']" :key="t" :aria-pressed="listing === t" @click="listing = t">{{ t }}</button>
          </GlassTrack>
          <span class="grow"></span>
          <label class="office-search"><Search /><input v-model="query" :placeholder="'搜索' + kind" /></label>
        </div>
        <template v-if="listing === '工作空间'">
          <div v-for="d of drafts" :key="d.id" class="office-entry">
            <button @click="select(d)"><component :is="icon"/><b>{{ d.title }}</b><small>{{ new Date(d.modified).toLocaleString() }}</small></button>
            <button class="icon-btn" :title="d.pinned ? '取消置顶' : '置顶'" :aria-pressed="!!d.pinned" @click="d.pinned = !d.pinned"><PinOff v-if="d.pinned"/><Pin v-else /></button>
            <button class="icon-btn" title="创建工作空间副本" @click="copyDialog(d)"><Copy /></button>
            <button class="icon-btn" :title="'删除' + kind" @click="remove(d)"><Trash2 /></button>
          </div>
          <p v-if="!drafts.length" class="office-empty">{{ query ? '没有匹配的文件' : '暂无' + kind + '，可将文件拖到这里打开' }}</p>
        </template>
        <template v-else>
          <div v-for="f of files" :key="f.id" class="office-entry">
            <button @click="open(f.id)"><component :is="icon"/><b>{{ f.name }}</b><small>{{ new Date(f.created).toLocaleDateString() }}</small></button>
          </div>
          <p v-if="!files.length" class="office-empty">没有匹配的文件</p>
        </template>
      </div>
    </section>
    <template v-else>
      <header class="office-head">
        <button class="icon-btn" title="返回首页" @click="select()"><ArrowLeft /></button>
        <span class="office-logo">{{ word ? 'W' : 'X' }}</span>
        <input v-model="title" :aria-label="kind + '名称'" maxlength="100" @change="store()" @keydown.enter="($event.target as HTMLInputElement).blur()" />
        <small v-if="!status.saveError"><Check v-if="saved && !status.saving"/>{{ status.saving ? '保存中' : saved ? '已保存到工作空间' : '编辑后保存副本' }}</small>
        <span class="grow"></span>
        <button class="icon-btn" title="新建 (Ctrl+N)" @click="create"><FilePlus2 /></button>
        <button class="icon-btn" title="打开 (Ctrl+O)" @click="fileInput?.click()"><FolderOpen /></button>
        <button class="icon-btn" title="保存到工作空间 (Ctrl+S)" @click="save"><Save /></button>
        <button class="icon-btn" title="打印 (Ctrl+P)" @click="output('print')"><Printer /></button>
        <button class="action solid" title="另存为 (Ctrl+Shift+S)" popovertarget="exports"><Download />另存为</button>
        <div id="exports" popover @click="($event.currentTarget as HTMLElement).matches(':popover-open') && ($event.currentTarget as HTMLElement).hidePopover()">
          <button @click="copyDialog()">创建工作空间副本</button>
          <button @click="output(format)">{{ word ? 'Word 文档 (.docx)' : 'Excel 工作簿 (.xlsx)' }}</button>
          <button @click="output(plain)">{{ word ? '纯文本 (.txt)' : '当前表格 (.csv)' }}</button>
          <button @click="output('pdf')">{{ word ? 'PDF 文档' : '当前表格 PDF' }}</button>
        </div>
      </header>
      <component :is="office.editor" :key="current.id" ref="editor" :model="current.model" @change="store" />
    </template>
    <DeskDialog v-if="duplicate" title="创建工作空间副本" :width="380" submit="创建副本" :disabled="!copyTitle.trim()"
      @submit="makeCopy" @close="duplicate=undefined">
      <label>副本名称<input v-model="copyTitle" autofocus required maxlength="100" @focus="($event.target as HTMLInputElement).select()" /></label>
    </DeskDialog>
    <div v-if="busy" class="office-busy" role="status">正在处理文件…</div>
  </main>
</template>
