<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { FilePenLine, FilePlus2, Trash2 } from 'lucide-vue-next'
import type { AppCall } from '../../packages/shared/model'
import { noteCommand, noteOperations } from '../../apps/notebook/assistantTools'
import { mapNotePictures, noteMarkdown } from '../../apps/notebook/noteMarkdown'
import { call } from './store'
import ChatText from './ChatText.vue'

const props = defineProps<{ action: AppCall; busy: boolean; blankNote?: boolean }>()
const emit = defineEmits<{ confirm: [body?: string]; cancel: []; picture: [url: string, src: string] }>()
const draft = computed(() => noteCommand(props.action, props.blankNote))
const removing = computed(() => draft.value.operation === 'delete')
const rewriting = computed(() => draft.value.operation === 'rewrite')
const loaded = reactive(new Map<string, string>())
const loading = ref(false)
const error = ref('')
const preview = computed(() => {
  const pending = new Set<string>()
  const body = mapNotePictures(String(props.action.args.body ?? ''), ref => {
    if (typeof ref !== 'string' || !ref.startsWith('https://')) return
    if (!loaded.has(ref)) pending.add(ref)
    return loaded.get(ref)
  })
  const d = noteCommand({ ...props.action, args: { ...props.action.args, body } }, props.blankNote)
  return { pending, body, htmlSource: noteMarkdown(d.documentTitle || d.title, d.body, d.preserveLayout) }
})
async function loadPictures() {
  loading.value = true
  error.value = ''
  try {
    for (const url of preview.value.pending) {
      const src: string = await call('readChatImage', url)
      mapNotePictures(String(props.action.args.body), ref => ref === url ? src : loaded.get(String(ref)))
      loaded.set(url, src)
      emit('picture', url, src)
    }
  } catch {
    error.value = '外部图片加载失败或过大。可重试，或保留图片位置与说明。'
  } finally { loading.value = false }
}
</script>

<template>
  <section class="chatcard note-proposal" :aria-label="noteOperations[draft.operation] + '草稿'">
    <div class="proposal-heading" :class="{ warning: removing || rewriting }">
      <component :is="removing ? Trash2 : draft.operation === 'create' ? FilePlus2 : FilePenLine" :size="16" />
      {{ draft.documentTitle ? '写入标题和正文' : noteOperations[draft.operation] }}
    </div>
    <strong>{{ draft.documentTitle || draft.title }}</strong>
    <p v-if="removing">整篇笔记将移到「最近删除」，可在那里恢复。</p>
    <template v-else-if="draft.operation === 'replace' || draft.operation === 'rename'">
      <div v-if="draft.operation === 'replace'" class="excerpt text old scroll"><small>原文</small>{{ draft.original }}</div>
      <div class="excerpt text updated scroll"><small>{{ draft.operation === 'rename' ? '新标题' : '改为' }}</small>{{ draft.body || '删除这段文字' }}</div>
    </template>
    <template v-else>
      <p v-if="rewriting" class="warning">将替换全部正文，原有图片、附件和其他内容也会被移除。</p>
      <p v-if="draft.operation === 'insertAfter'">在「{{ draft.original }}」后插入</p>
      <ChatText class="article-body" summary notebook :text="preview.htmlSource" />
      <button v-if="preview.pending.size" class="btn" :disabled="busy || loading"
        :title="[...preview.pending].join('\n')" @click="loadPictures">
        {{ loading ? '正在加载…' : '加载并保存外部图片（' + preview.pending.size + '）' }}
      </button>
      <p v-if="error" role="alert">{{ error }}</p>
    </template>
    <div class="actions">
      <button class="btn" :disabled="busy || loading" @click="emit('cancel')">取消</button>
      <button class="btn" :class="removing || rewriting ? 'warning' : 'primary'" :disabled="busy || loading"
        @click="emit('confirm', loaded.size ? preview.body : undefined)">
        {{ removing ? '移到最近删除' : rewriting ? '确认重写全文' : draft.operation === 'create' ? '确认新建笔记' : draft.operation === 'append' || draft.operation === 'insertAfter' ? '确认写入' : '确认修改' }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.note-proposal { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; overflow-wrap: anywhere }
.proposal-heading, .actions { display: flex; align-items: center; gap: 8px }
.proposal-heading, small, p { color: var(--secondary); font-size: 13px }
p { margin: 0; line-height: 1.6 }
small { display: block; margin-bottom: 4px }
.excerpt { overflow: auto; max-height: min(34vh, 300px); border-radius: 8px }
.article-body { min-width: 0; line-height: 1.6; user-select: text }
.text { padding: 8px 10px; white-space: pre-wrap }
.old { background: light-dark(#fff3f1, #402929) }
.updated { background: light-dark(#ebf8f3, #1f3730) }
.actions { justify-content: flex-end; flex-wrap: wrap }
.actions .btn { width: auto; margin-top: 0; padding: 0 12px }
.note-proposal .warning { color: light-dark(#b52c22, #ff9388) }
button.warning { border: 1px solid currentColor }
</style>
