<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { AlignCenter, AlignLeft, AlignRight, File, Upload } from 'lucide-vue-next'
import type { Editor } from '@tiptap/core'
import type { LibraryFile } from '../../packages/shared/agent'
import { diagramWidth, renderSource, sources, type SourceType } from './richBlocks'
import { webLink } from './markdownTable'
import type { BlockChoice } from './blockConversion'

const props = defineProps<{ editor: Editor; encrypted: boolean }>()
type Action = SourceType | 'link' | 'photo' | 'attachment'
const titles = { ...sources, link: '网页链接', photo: '图片题注', attachment: '插入附件' }
const examples = {
  流程图: 'flowchart LR\n  A[收集资料] --> B{需要整理?}\n  B -->|是| C[归档]\n  B -->|否| D[完成]',
  时序图: 'sequenceDiagram\n  用户->>应用: 提交请求\n  应用->>服务: 查询\n  服务-->>应用: 返回结果\n  应用-->>用户: 显示结果',
  架构图: 'architecture-beta\n  group api(cloud)[API]\n  service server(server)[Server] in api\n  service db(database)[Database] in api\n  server:R -- L:db',
}
const modal = ref<HTMLDialogElement>()
const preview = ref<HTMLElement>()
const type = ref<Action>('link')
const value = ref('')
const label = ref('')
const alignment = ref('center')
const width = ref(100)
const error = ref('')
const files = shallowRef<LibraryFile[]>([])
const busy = ref(false)
const filtered = computed(() => files.value.filter(f => f.name.toLowerCase().includes(value.value.trim().toLowerCase())))
const isSource = computed(() => Object.hasOwn(sources, type.value))
let position: number | undefined
let conversion: BlockChoice | undefined
let session = 0

async function open(action: Action, pos?: number, choice?: BlockChoice) {
  const e = props.editor
  if (!e.isEditable || modal.value?.open) return
  session++
  position = pos
  conversion = choice
  type.value = action
  const attrs = pos === undefined ? {} : e.state.doc.nodeAt(pos)?.attrs ?? {}
  if (!choice && action === 'link' && e.isActive('link')) e.commands.extendMarkRange('link')
  const { from, to } = e.state.selection
  label.value = choice?.text ?? e.state.doc.textBetween(from, to)
  alignment.value = attrs.align || 'center'
  width.value = diagramWidth(attrs.width)
  value.value = action === 'photo' ? attrs.caption ?? '' : action === 'link' ?
    e.getAttributes('link').href || (webLink(label.value) ? label.value : '') :
    action === 'attachment' ? '' : attrs.source ?? (label.value || (action === 'mermaid' ? examples.流程图 : ''))
  error.value = ''
  files.value = []
  await nextTick()
  modal.value?.showModal()
  if (action === 'attachment') void load('list')
}

watch([value, type], ([text, kind], _, cleanup) => {
  error.value = ''
  if (!isSource.value) return
  let stale = false
  const timer = window.setTimeout(async () => {
    const dom = document.createElement('div')
    if (text.trim()) {
      try { await renderSource(dom, kind as SourceType, text.trim()) }
      catch (e) { if (!stale) error.value = String(e).slice(0, 220) }
    }
    if (!stale) preview.value?.replaceChildren(dom)
  }, 220)
  cleanup(() => { stale = true; clearTimeout(timer) })
}, { flush: 'post' })

async function load(request: 'list' | 'upload') {
  const current = session
  error.value = ''
  busy.value = true
  try {
    const result = await window.awh.builtin('noteFiles', request)
    if (session !== current) return
    if (request === 'list') files.value = result
    else if (result.length) insertFiles(result)
  } catch (e) { if (current === session) error.value = String(e) }
  finally { if (current === session) busy.value = false }
}
function insertFiles(items: LibraryFile[]) {
  if (!props.editor.isEditable) return
  const nodes = items.map(({ id, name }) => ({ type: 'attachment', attrs: { fileId: id, name } }))
  if (conversion) conversion.accept(nodes)
  else props.editor.commands.insertContent(nodes)
  modal.value?.close()
}
function save() {
  const e = props.editor
  const kind = type.value
  if (!e.isEditable || kind === 'attachment') return
  const text = value.value.trim()
  if (kind === 'link') {
    const href = /^https?:\/\//i.test(text) ? text : 'https://' + text
    if (!text || /\s/.test(text) || !webLink(href) || (!/^https?:\/\//i.test(text) && /^[a-z]+:/i.test(text)))
      return void (error.value = '请输入有效的 HTTP 或 HTTPS 网址')
    if (conversion) {
      conversion.accept([{ type: 'text', text: label.value.trim() || href, marks: [{ type: 'link', attrs: { href } }] }])
      modal.value?.close()
      return
    }
    const { from, to } = e.state.selection
    const chain = e.chain()
    if (from === to || label.value !== e.state.doc.textBetween(from, to))
      chain.insertContent({ type: 'text', text: label.value.trim() || href, marks: [{ type: 'link', attrs: { href } }] })
    else chain.setLink({ href })
    chain.command(({ tr, state }) => { tr.removeStoredMark(state.schema.marks.link); return true }).run()
  } else {
    if (kind !== 'photo' && !text) return
    const attrs = kind === 'photo' ? { caption: text, align: alignment.value }
      : kind === 'mermaid' ? { source: text, width: width.value } : { source: text }
    if (conversion) conversion.accept([{ type: kind, attrs }])
    else if (position !== undefined) {
      const node = e.state.doc.nodeAt(position)
      if (node?.type.name !== kind) return
      e.view.dispatch(e.state.tr.setNodeMarkup(position, undefined, { ...node.attrs, ...attrs }))
    } else e.commands.insertContent({ type: kind, attrs })
  }
  modal.value?.close()
}
function close() {
  session++
  conversion = undefined
  files.value = []
  if (!props.editor.isDestroyed) props.editor.commands.focus(undefined, { scrollIntoView: false })
}
defineExpose({ open })
</script>

<template>
  <dialog ref="modal" class="rich-dialog" @close="close" @keydown.esc.stop @keydown.ctrl.enter.prevent="save">
    <h3>{{ titles[type] }}</h3>
    <template v-if="type === 'attachment'">
      <input v-model="value" autofocus placeholder="搜索文件中心" />
      <div class="places">
        <button v-for="f in filtered" :key="f.id" class="r" @click="insertFiles([f])">
          <File :size="16" /><span class="sp cut">{{ f.name }}</span>
          <small>{{ Math.ceil(f.size / 1024).toLocaleString() }} KB</small>
        </button>
        <p v-if="!filtered.length" class="muted">{{ busy ? '正在读取…' : '未找到文件' }}</p>
      </div>
      <small class="muted">{{ encrypted ? '附件保存在文件中心，不随笔记加密。' : '从文件中心删除文件后，附件将无法打开。' }}</small>
    </template>
    <template v-else-if="type === 'link'">
      <input v-model="value" autofocus placeholder="https://example.com" aria-label="网址" @keydown.enter.prevent="save" />
      <input v-model="label" placeholder="显示文字" aria-label="显示文字" @keydown.enter.prevent="save" />
    </template>
    <template v-else-if="type === 'photo'">
      <input v-model="value" autofocus placeholder="添加图片说明…" aria-label="图片说明" @keydown.enter.prevent="save" />
      <div class="r">
        <button v-for="(icon, key) in { left: AlignLeft, center: AlignCenter, right: AlignRight }" :key="key"
          class="btn" :class="{ primary: alignment === key }" :title="({left:'左对齐',center:'居中',right:'右对齐'})[key]"
          @click="alignment = key"><component :is="icon" :size="16" /></button>
      </div>
    </template>
    <template v-else>
      <div v-if="type === 'mermaid'" class="r">
        <button v-for="(sample, name) in examples" :key="name" class="btn" @click="value = sample">{{ name }}</button>
      </div>
      <textarea v-model="value" autofocus :rows="type === 'mermaid' ? 7 : 3" spellcheck="false"
        :aria-label="titles[type] + '源码'" :placeholder="type === 'mermaid' ? '输入 Mermaid 源码' : '输入 LaTeX，例如 \\frac{a}{b}'" />
      <label v-if="type === 'mermaid'" class="r diagram-width">
        图表宽度
        <input v-model.number="width" type="range" min="20" max="100" aria-label="图表宽度" />
        <output>{{ width }}%</output>
      </label>
      <div ref="preview" class="source-preview" v-show="!error" :class="{ diagram: type === 'mermaid' }"
        :style="type === 'mermaid' ? { width: width + '%', marginInline: 'auto' } : undefined"></div>
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
    <div class="r controls">
      <button v-if="type === 'link' && editor.isActive('link')" class="btn" @click="editor.commands.unsetLink(); modal?.close()">移除链接</button>
      <span class="sp"></span>
      <button class="btn" @click="modal?.close()">取消</button>
      <button v-if="type === 'attachment'" class="btn primary" :disabled="busy" @click="load('upload')"><Upload :size="16" />上传并插入</button>
      <button v-else class="btn primary" :disabled="isSource && !value.trim()" @click="save">确定</button>
    </div>
  </dialog>
</template>
