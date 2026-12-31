<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import { Check, Link2, Sparkles, X } from 'lucide-vue-next'
import { label, type Note } from './book'
import type { Graph } from './graph'
import { modelLabels } from './modelLabels'
import { canConnect, parseSuggestions, shortlist, suggestionRequest, type Suggestion } from './graphSuggestions'

const props = defineProps<{
  graph: Graph
  anchor?: Note
  connect: (source: Note, target: Note) => Promise<boolean>
}>()
const panel = ref<HTMLDialogElement>()
const selected = ref('')
const source = computed(() => props.graph.notes.find(n => n.id === selected.value))
const candidates = computed(() => source.value ? shortlist(props.graph, source.value) : [])
const results = shallowRef<Suggestion[]>()
const pending = ref('')
const saving = ref(false)
const error = ref('')
function reset() {
  if (pending.value) void window.awh.builtin('notebookAI', { cancel: pending.value }).catch(() => {})
  pending.value = ''
  results.value = undefined
  error.value = ''
}
onBeforeUnmount(reset)
function open() {
  if (!props.anchor) return
  reset()
  selected.value = props.anchor.id
  panel.value?.showModal()
}

async function suggest() {
  const note = source.value
  const list = candidates.value
  if (!note || note.readOnly || !list.length || pending.value) return
  reset()
  const id = pending.value = crypto.randomUUID()
  try {
    const response = await window.awh.builtin('notebookAI', { id, ...suggestionRequest(note, list) })
    if (pending.value === id && source.value === note) results.value = parseSuggestions(response, list)
  } catch (e) {
    if (pending.value === id) error.value = (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
  } finally {
    if (pending.value === id) pending.value = ''
  }
}
async function accept(target: Note) {
  if (!source.value || saving.value) return
  saving.value = true
  error.value = ''
  try {
    if (!await props.connect(source.value, target)) error.value = '建立链接失败，请检查文档状态或剩余空间后重试。'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <button class="graph-ai" :disabled="!anchor" @click="open">
    <Sparkles :size="16" />AI 关联建议
  </button>
  <dialog ref="panel" class="graph-suggestions" aria-label="AI 关联建议" @close="reset" @cancel="saving && $event.preventDefault()">
    <h3 class="r"><Sparkles :size="19" />AI 关联建议
      <button class="square" aria-label="关闭" :disabled="saving" @click="panel?.close()"><X :size="17" /></button>
    </h3>
    <label>来源笔记
      <select v-model="selected" :disabled="!!pending || saving" @change="reset">
        <option v-for="note in graph.notes" :key="note.id" :value="note.id">{{ label(note) }}{{ note.readOnly ? '（只读）' : '' }}</option>
      </select>
    </label>
    <p v-if="source?.readOnly">这篇笔记已锁定，请选择可编辑的来源笔记。</p>
    <template v-else-if="source">
      <template v-if="results">
        <p v-if="!results.length">暂时没有找到值得关联的笔记。</p>
        <p v-else>确认后，链接会添加到《{{ label(source) }}》末尾。</p>
        <div class="suggestions">
          <div v-for="{ note, reason } in results" :key="note.id" class="proposal">
            <div><strong>{{ label(note) }}</strong><small>{{ reason }}</small></div>
            <button v-if="canConnect(source, note)" class="btn primary" :disabled="saving" @click="accept(note)">
              <Link2 :size="15" />建立链接
            </button>
            <span v-else><Check :size="16" />已关联</span>
          </div>
        </div>
      </template>
      <p v-else-if="!candidates.length">没有尚未关联的其他笔记。</p>
      <p v-else>将向「{{ modelLabels.links || '默认模型' }}」发送来源笔记和 {{ candidates.length }} 篇候选笔记的标题、标签及每篇最多 120 字的正文开头。</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="actions">
        <button v-if="pending" class="btn" @click="reset">停止分析</button>
        <button v-else-if="candidates.length" :disabled="saving" class="btn" :class="{ primary: !results }" @click="suggest">
          {{ results ? '重新分析' : '开始分析' }}
        </button>
        <button v-if="results" class="btn primary" :disabled="saving" @click="panel?.close()">完成</button>
      </div>
    </template>
  </dialog>
</template>

<style scoped>
.notebook dialog.graph-suggestions { width: min(490px, 94vw); color-scheme: dark; --paper: #151f34; max-height: 90vh; background-color: #111b31 }
h3 svg, .proposal span { color: #a5cdff }
h3 button { margin-left: auto }
label, p, small { color: #b7c4dc; line-height: 1.65; font-size: 13px }
select { display: flex; width: 100%; background: var(--paper); color: white; padding: 9px 13px; border: 1px solid #ffffff30; margin: 6px 0 14px; border-radius: 9px }
.suggestions { max-height: 40vh; overflow-y: auto }
.proposal { border-top: 1px solid #ffffff20; padding: 14px 0; display: flex; align-items: center; gap: 16px }
.proposal div { flex: 1; min-width: 0 }
.proposal small { display: block; margin-top: 4px }
.proposal span, .proposal button, .actions { display: flex; align-items: center; gap: 6px; flex: none }
.actions { margin-top: 16px; justify-content: end }
[role=alert] { color: #ffbdaf }
</style>
