<script setup lang="ts">
import { computed } from 'vue'
import { FilePenLine, FilePlus2, Trash2 } from 'lucide-vue-next'
import type { AppCall } from '../../packages/shared/model'
import { noteCommand, noteOperations } from '../../apps/notebook/assistantTools'
import { noteMarkdown } from '../../apps/notebook/noteMarkdown'
import ChatText from './ChatText.vue'

const props = defineProps<{ action: AppCall; busy: boolean; blankNote?: boolean }>()
const emit = defineEmits<{ confirm: []; cancel: [] }>()
const draft = computed(() => noteCommand(props.action, props.blankNote))
const removing = computed(() => draft.value.operation === 'delete')
const rewriting = computed(() => draft.value.operation === 'rewrite')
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
      <ChatText class="excerpt scroll" summary :text="noteMarkdown(draft.documentTitle || draft.title, draft.body)" />
    </template>
    <div class="actions">
      <button class="btn" :disabled="busy" @click="emit('cancel')">取消</button>
      <button class="btn" :class="removing || rewriting ? 'warning' : 'primary'" :disabled="busy" @click="emit('confirm')">
        {{ removing ? '移到最近删除' : rewriting ? '确认重写全文' : draft.operation === 'create' ? '确认新建笔记' : draft.operation === 'append' ? '确认写入' : '确认修改' }}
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
.text { padding: 8px 10px; white-space: pre-wrap }
.old { background: light-dark(#fff3f1, #402929) }
.updated { background: light-dark(#ebf8f3, #1f3730) }
.actions { justify-content: flex-end; flex-wrap: wrap }
.actions .btn { width: auto; margin-top: 0; padding: 0 12px }
.note-proposal .warning { color: light-dark(#b52c22, #ff9388) }
button.warning { border: 1px solid currentColor }
</style>
