<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef } from 'vue'
import { FileText, FolderOpen, RefreshCw, Search, X } from 'lucide-vue-next'
import { getDocument, GlobalWorkerOptions, PasswordResponses, type PDFDocumentProxy } from 'pdfjs-dist'
import type { LibraryFile } from '../../packages/shared/agent'
import { fail } from '../../packages/sdk/desk'
import type { Progress } from './document'
import Reader from './Reader.vue'

GlobalWorkerOptions.workerSrc = 'awh://app/pdf.worker.js'
const props = defineProps<{ data: { records: Record<string, Progress> } }>()
const input = ref<HTMLInputElement>()
const library = ref<LibraryFile[]>([])
const query = ref('')
const filtered = computed(() => library.value.filter(item => item.name.toLowerCase().includes(query.value.trim().toLowerCase())))
let visible = false
let pending = ''
const loading = ref(false)
const password = ref('')
const prompt = ref<HTMLDialogElement>()
const incorrect = ref(false)
const current = shallowRef<{ pdf: PDFDocumentProxy; bytes: Uint8Array; name: string; key: string }>()
let generation = 0
let task: ReturnType<typeof getDocument> | undefined
let unlock: ((value: string) => void) | undefined

async function refresh() {
  try {
    library.value = await window.awh.builtin('pdfList', null)
  } catch (e) { fail(e) }
}
function close() {
  generation++
  current.value = undefined
  window.awh.request('pdf-context', null)
  prompt.value?.close()
  unlock = undefined
  password.value = ''
  loading.value = false
  void task?.destroy()
  task = undefined
}
async function open(source: File | string) {
  close()
  const run = generation
  loading.value = true
  try {
    if (typeof source !== 'string' && (!/\.pdf$/i.test(source.name) || source.size > 96 * 1024 ** 2))
      throw Error('请选择不超过 96 MiB 的 PDF 文件')
    const { name, bytes } = typeof source === 'string' ? await window.awh.builtin('pdfFile', source) :
      { name: source.name, bytes: new Uint8Array(await source.arrayBuffer()) }
    if (run !== generation) return
    const digest = await crypto.subtle.digest('SHA-256', bytes.slice())
    if (run !== generation) return
    const key = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('')
    task = getDocument({
      data: bytes.slice(), cMapUrl: 'awh://app/cmaps/', standardFontDataUrl: 'awh://app/standard_fonts/',
      wasmUrl: 'awh://app/wasm/', useWorkerFetch: true, useSystemFonts: true,
    })
    task.onPassword = (update: (value: string) => void, reason: number) => {
      if (run !== generation) return
      incorrect.value = reason === PasswordResponses.INCORRECT_PASSWORD
      unlock = update
      prompt.value?.showModal()
    }
    const pdf = await task.promise
    if (run !== generation) return
    props.data.records[key] ??= { page: 1, marks: [], bookmarks: [] }
    current.value = { pdf, bytes, name, key }
    loading.value = false
    const reference = typeof source === 'string' ? source :
      await window.awh.builtin('pdfReference', { file: source, digest: key }).catch(() => '')
    if (run === generation) window.awh.request('pdf-session', reference)
  } catch (e) {
    if (run !== generation) return
    home()
    fail(e)
  }
}
function choose(file?: File) {
  if (file) void open(file)
  if (input.value) input.value.value = ''
}
function submitPassword() {
  prompt.value?.close()
  unlock?.(password.value)
  password.value = ''
}
function home() {
  close()
  window.awh.request('pdf-session', '')
  void refresh()
}
onUnmounted(window.awh.listen(({ type, payload }) => {
  if (type === 'pdf-open') pending = payload
  else if (type === 'pdf-restore' && !pending && !current.value && !loading.value) pending = payload
  else if (type === 'app-visibility') visible = payload
  else return
  if (!visible) return
  if (pending) {
    void open(pending)
    pending = ''
  } else if (!current.value && !loading.value) void refresh()
}))
onUnmounted(close)
</script>
<template>
  <main class="pdf" @dragover.prevent @drop.prevent="choose($event.dataTransfer?.files[0])">
    <input ref="input" type="file" accept=".pdf,application/pdf" hidden @change="choose(input?.files?.[0])" />
    <Reader v-if="current" :key="current.key" :doc="current" :record="data.records[current.key]"
      @home="home" @open="input?.click()" />
    <div v-else-if="loading" class="loading">正在打开 PDF… <button class="btn" @click="home">取消</button></div>
    <div v-else class="shelf">
      <section>
        <div class="welcome">
          <div class="symbol"><FileText /><b>PDF</b></div>
          <div><h1>PDF 阅读器</h1><p>拖入 PDF，或从本机打开</p></div>
          <button class="solid" @click="input?.click()"><FolderOpen />打开文件</button>
        </div>
        <div class="shelf-tools">
          <h2>文件中心</h2><small>{{ library.length }} 份</small>
          <label><Search /><input v-model="query" placeholder="搜索 PDF" /></label>
          <button class="tool" title="刷新" @click="refresh"><RefreshCw /></button>
        </div>
        <button v-for="f in filtered"
          :key="f.id" class="file" @click="open(f.id)">
          <FileText /><b>{{ f.name }}</b><small>{{ (f.size / 1024 ** 2).toFixed(2) }} MB</small>
          <small>{{ new Date(f.created).toLocaleDateString() }}</small>
        </button>
        <p v-if="!library.length" class="blank">文件中心暂无 PDF</p>
        <p v-else-if="!filtered.length" class="blank">没有匹配的文件</p>
      </section>
    </div>
    <dialog ref="prompt" @cancel="home">
      <form @submit.prevent="submitPassword">
        <button type="button" title="关闭" class="tool" @click="home"><X /></button>
        <h2>打开加密 PDF</h2>
        <input v-model="password" type="password" placeholder="文档密码" autofocus autocomplete="off" />
        <p v-if="incorrect" role="alert">密码错误，请重试。</p>
        <button class="solid">打开</button>
      </form>
    </dialog>
  </main>
</template>
