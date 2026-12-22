<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { Download, File, FileImage, FileSpreadsheet, FileText, FolderOpen, Pencil, Trash2, Upload } from 'lucide-vue-next'
import I from '../../packages/ui/Icon.vue'
import { type LibraryFile, type Source, sourceName, sourceSize } from '../../packages/shared/agent'
import { useHub, call } from './store'
import { errorText, useAgent } from './agent'
import ConfirmDialog from './ConfirmDialog.vue'

const props = defineProps<{ picker?: boolean; focus?: Source; workshop?: Source[] }>()
const emit = defineEmits<{ close: []; attach: [files: Source[]] }>()
const s = useHub(),
  agent = useAgent()
const chat = agent.selected
const initial = props.workshop ?? chat.files
const search = ref<HTMLInputElement>()
const confirmation = ref<InstanceType<typeof ConfirmDialog>>()
const files = ref<LibraryFile[]>([])
const query = ref(props.picker ? agent.fileQuery : '')
const selected = ref<Source[]>(props.picker ? initial.map(f => ({ ...f })) : [])
const pinned = ref(selected.value.length > 0 && selected.value.every(f => f.pinned))
const current = ref<LibraryFile>()
const preview = ref<{ text: string; image: string; version: string }>()
const area = ref<HTMLTextAreaElement>()
const renameInput = ref<HTMLInputElement>()
const editing = ref(false)
const name = ref('')
const error = ref('')
const notice = ref('')
const busy = ref(false)
const rows = computed(() => files.value.filter(f => f.name.toLowerCase().includes(query.value.trim().toLowerCase())))

function icon(name: string) {
  if (/\.(jpe?g|png|webp|gif|svg)$/i.test(name)) return FileImage
  if (/\.(csv|tsv|xlsx?)$/i.test(name)) return FileSpreadsheet
  if (/\.(txt|md|docx?|pptx?|pdf)$/i.test(name)) return FileText
  return File
}
function size(bytes: number) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 ** 2) return (bytes / 1024).toFixed(1) + ' KiB'
  return (bytes / 1024 ** 2).toFixed(1) + ' MiB'
}

async function show(file?: LibraryFile) {
  current.value = file
  preview.value = undefined
  error.value = ''
  editing.value = false
  if (!file) return
  try {
    const data = await call('previewFile', file.id)
    if (file.id === current.value?.id) preview.value = data
  } catch (e) {
    if (file.id === current.value?.id) error.value = errorText(e)
  }
}

async function load(focus?: Source) {
  busy.value = true
  notice.value = ''
  try {
    files.value = await call('files')
    const file = files.value.find(f => f.id === (focus?.id ?? current.value?.id))
    await show(file)
    if (!focus) return
    if (!focus.id) notice.value = '旧版引用已失效，请上传文件并重新选择。'
    else if (!file) notice.value = '文件已删除。'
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

async function upload() {
  busy.value = true
  try {
    const result: { added: LibraryFile[]; failed: string[] } | undefined = await call('uploadFiles')
    if (!result) return
    if (result.added.length) {
      query.value = ''
      files.value.unshift(...result.added.reverse())
      await show(files.value[0])
    }
    notice.value = result.failed.length ? '未上传 · ' + result.failed.join('、') : ''
  } catch (e) {
    notice.value = errorText(e)
  } finally {
    busy.value = false
  }
}
async function edit(file: LibraryFile) {
  editing.value = true
  name.value = file.name
  await nextTick()
  renameInput.value?.focus()
  const dot = file.name.lastIndexOf('.')
  renameInput.value?.setSelectionRange(0, dot > 0 ? dot : file.name.length)
}
async function rename(file: LibraryFile) {
  try {
    file.name = await call('renameFile', file.id, name.value)
    agent.updateFile(file.id, file.name)
    for (const f of selected.value) if (f.id === file.id) f.path = file.name
    query.value = notice.value = ''
    editing.value = false
  } catch (e) {
    notice.value = errorText(e)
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
  if (event) (event.target as HTMLInputElement).checked = !!old
  if (!part && old) return remove(old)
  if (current.value?.id !== file.id || !preview.value) await show(file)
  const data = preview.value
  if (current.value?.id !== file.id || !data) return
  const start = part ? area.value!.selectionStart : 0
  const end = part ? area.value!.selectionEnd : data.text.length
  if (!data.image && start === end) {
    error.value = '请先在预览中选中要引用的文字。'
    return
  }
  if (
    /^\.env|密钥|密码|secret|credential|password/i.test(file.name) &&
    !(await confirmation.value?.ask('添加引用', '此文件可能包含敏感信息，请核对选中内容。仍要添加吗？'))
  ) return
  if (old) remove(old)
  error.value = ''
  selected.value.push({
    id: file.id, path: file.name, image: !!data.image, version: data.version, start, end, pinned: pinned.value,
  })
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
  <section class="files" :class="{ picker }" @keydown.esc.stop="emit('close')">
    <ConfirmDialog ref="confirmation" />
    <div class="r heading">
      <I class="blue" name="folder" :size="21" />
      <b>{{ picker ? '从文件中心引用' : '文件中心' }}</b>
      <span class="sp muted">{{ files.length }} 个文件</span>
      <button title="刷新文件" :disabled="busy" @click="load()"><I name="refresh" :size="16" /></button>
      <button class="btn primary" :disabled="busy" @click="upload"><Upload :size="16" />上传文件</button>
      <button v-if="picker" title="关闭文件选择" @click="emit('close')"><I name="close" /></button>
    </div>
    <div v-if="notice" class="r notice" role="alert">
      <span class="sp scroll">{{ notice }}</span>
      <button title="关闭提示" @click="notice = ''"><I name="close" :size="15" /></button>
    </div>
    <div v-if="!files.length" class="empty">
      <FolderOpen :size="45" :stroke-width="1.4" />
      <b>{{ busy ? '正在读取文件…' : '还没有文件' }}</b>
      <span>上传的文件保存在当前工作空间，引用并发送后才会交给模型。</span>
    </div>
    <div v-else class="panes">
      <div class="tree">
        <input ref="search" v-model="query" type="search" aria-label="搜索文件名" placeholder="搜索文件名" />
        <div class="scroll sp">
          <div v-for="file in rows" :key="file.id" class="r entry" :class="{ chosen: file.id === current?.id }">
            <input
              type="checkbox"
              :aria-label="file.name"
              :checked="selected.some(f => f.id === file.id)"
              @change="select(file, false, $event)"
            />
            <button class="r" :title="file.name" @click="show(file)">
              <component :is="icon(file.name)" :size="18" class="blue" />
              <span class="sp cut">{{ file.name }}</span>
              <small class="muted">{{ size(file.size) }}</small>
            </button>
          </div>
          <p v-if="!rows.length" class="muted">没有找到文件</p>
        </div>
      </div>
      <div class="preview">
        <template v-if="current">
          <form v-if="editing" class="r actions" @submit.prevent="rename(current)" @keydown.esc.stop="editing = false">
            <input ref="renameInput" v-model="name" class="sp" aria-label="文件名" maxlength="255" />
            <button type="button" @click="editing = false">取消</button>
            <button class="btn primary" :disabled="!name.trim()">保存</button>
          </form>
          <div v-else class="r actions">
            <div class="sp cut">
              <b>{{ current.name }}</b>
              <div class="muted">{{ size(current.size) }} · {{ new Date(current.created).toLocaleDateString() }} 上传</div>
            </div>
            <template v-if="!picker">
              <button title="重命名" @click="edit(current)"><Pencil :size="16" /></button>
              <button title="另存为" @click="saveAs(current)"><Download :size="17" /></button>
              <button title="删除文件" class="danger" @click="deleteFile(current)"><Trash2 :size="16" /></button>
            </template>
          </div>
          <p v-if="error" role="alert">{{ error }}</p>
          <template v-if="preview?.text">
            <textarea ref="area" aria-label="文件预览" readonly :value="preview.text"></textarea>
            <div class="r">
              <span class="muted">正文 · {{ preview.text.length }} 字符</span><span class="sp"></span>
              <button class="blue" @mousedown.prevent @click="select(current, true)">选择片段</button>
            </div>
          </template>
          <template v-else-if="preview?.image">
            <img :src="preview.image" :alt="current.name" />
            <small class="muted">引用时将发送原图，需要支持图片输入的第三方 API。</small>
          </template>
          <div v-else-if="!error" class="empty">正在读取文件…</div>
        </template>
        <div v-else class="empty">选择文件以预览</div>
      </div>
    </div>
    <div v-if="files.length || selected.length || (picker && initial.length)" class="bottom">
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
.tree,
.preview {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.files {
  flex: 1;
  overflow: hidden;
  font-size: 14px;
  background: var(--paper);
}
.picker {
  border: 1px solid var(--border);
  border-radius: 18px;
  box-shadow: 0 5px 20px #2238640b;
  margin: 10px 0 16px;
  max-height: 600px;
}
.heading,
.buttons,
.refs {
  padding: 14px 20px;
  gap: 14px;
  flex-wrap: wrap;
}
.heading b {
  font-size: 17px;
}
.heading span,
.preview > .r,
.bottom {
  font-size: 13px;
}
.panes {
  display: grid;
  grid-template-columns: minmax(220px, 36%) minmax(0, 1fr);
  flex: 1;
  min-height: 0;
  border-block: 1px solid var(--border);
}
.tree {
  padding: 14px;
  background: color-mix(in srgb, var(--bar) 58%, var(--paper));
  border-right: 1px solid var(--border);
  gap: 10px;
}
.tree input[type='checkbox'],
.buttons input {
  accent-color: var(--blue);
  width: 16px;
  height: 16px;
  flex: none;
  margin: 0;
}
.entry {
  gap: 9px;
  padding: 0 10px;
  min-height: 42px;
  border-radius: 8px;
}
.entry small {
  white-space: nowrap;
}
.entry button {
  gap: 8px;
  flex: 1;
  min-width: 0;
  height: 36px;
}
.entry:hover,
.chosen {
  background: var(--tint);
}
.chosen {
  color: var(--blue);
}
.preview {
  padding: 20px;
  gap: 14px;
}
.actions {
  gap: 10px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--border);
}
.actions b {
  font-size: 16px;
}
.actions button[title] {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 8px;
}
.actions button[title]:hover {
  background: var(--tint);
}
.preview img {
  flex: 1;
  min-height: 0;
  width: 100%;
  object-fit: contain;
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
