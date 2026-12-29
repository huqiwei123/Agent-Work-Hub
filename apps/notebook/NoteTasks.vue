<script setup lang="ts">
import { computed, watch } from 'vue'
import type { JSONContent } from '@tiptap/core'
import { ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, Folder, LockKeyhole } from 'lucide-vue-next'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { label, type FolderPath, type Note } from './book'
import { createTaskIndex, filterTasks, taskPage, type TaskStatus } from './taskList'

const props = defineProps<{
  notes: Note[]; folders: FolderPath[]; folderPath: (folder: FolderPath) => string; keyword: string
}>()
const status = defineModel<TaskStatus>('status', { required: true })
const folder = defineModel<string | null>('folder', { required: true })
const page = defineModel<number>('page', { required: true })
const emit = defineEmits<{ open: [id: string]; locate: [id: string, index: number]; change: [note: Note]; top: [] }>()
const states = { todo: '待办', done: '已完成', all: '全部' }
const index = createTaskIndex()
const groups = computed(() => index(props.notes))
const scope = computed(() => {
  const id = folder.value
  if (id === null) return
  return new Set(props.folders.filter(f => f.id === id || f.ancestors.some(a => a.id === id)).map(f => f.id))
})
const result = computed(() => filterTasks(groups.value, status.value, props.keyword, scope.value))
const visible = computed(() => taskPage(result.value.matches, page.value))
const emptyMessage = computed(() => {
  if (!groups.value.length) return '暂无任务'
  if (props.keyword || folder.value !== null) return '没有符合条件的任务'
  return status.value === 'done' ? '暂无已完成任务' : '暂无待办任务'
})
watch([status, folder, () => props.keyword], () => { page.value = 1; emit('top') })
watch(() => result.value.pages, last => {
  if (page.value > last) page.value = last
}, { immediate: true })
watch(page, () => emit('top'))

function jump(event: Event) {
  const input = event.target as HTMLInputElement
  const value = input.valueAsNumber
  if (Number.isInteger(value)) page.value = Math.max(1, Math.min(value, result.value.pages))
  input.value = String(page.value)
}

function toggle(note: Note, node: JSONContent, event: Event) {
  if (note.readOnly) return
  node.attrs = { ...node.attrs, checked: (event.target as HTMLInputElement).checked }
  emit('change', note)
}
</script>

<template>
  <div class="task-tools r">
    <GlassTrack class="task-states" aria-label="任务状态">
      <button v-for="(name, key) in states" :key="key" :aria-label="name" :aria-pressed="status === key" @click="status = key">
        {{ name }}<span>{{ result.counts[key] }}</span>
      </button>
    </GlassTrack>
    <label class="task-folder r">
      <Folder :size="15" />
      <select v-model="folder" aria-label="按文件夹筛选任务">
        <option :value="null">全部文件夹</option>
        <option v-for="f in folders" :key="f.id" :value="f.id">{{ folderPath(f) }}</option>
      </select>
      <ChevronDown :size="14" />
    </label>
    <nav v-if="result.pages > 1" class="task-pages r" aria-label="任务分页">
      <button class="square" title="上一页" :disabled="page <= 1" @click="page--"><ChevronLeft :size="16" /></button>
      <input aria-label="任务页码" type="number" min="1" :max="result.pages" :value="page"
        :style="{ width: Math.max(3, String(result.pages).length + 2) + 'ch' }"
        @focus="($event.target as HTMLInputElement).select()" @change="jump" @keydown.enter.prevent="jump" />
      <span>/ {{ result.pages }}</span>
      <button class="square" title="下一页" :disabled="page >= result.pages" @click="page++"><ChevronRight :size="16" /></button>
    </nav>
  </div>
  <p v-if="!visible.length" class="vacant">{{ emptyMessage }}</p>
  <section v-for="{ note, rows } in visible" :key="note.id" class="group-tasks">
    <button class="r task-source" @click="emit('open', note.id)">
      <span class="cut">{{ label(note) }}</span>
      <LockKeyhole v-if="note.readOnly" :size="14" aria-label="只读" />
      <ChevronRight :size="15" />
    </button>
    <div v-for="row in rows" :key="row.index" class="r task-line">
      <label class="r sp">
        <input :checked="!!row.node.attrs?.checked" type="checkbox" :disabled="note.readOnly" @change="toggle(note, row.node, $event)" />
        <span>{{ row.text }}</span>
      </label>
      <button class="square" title="定位到原文" :aria-label="'定位到原文：' + row.text" @click="emit('locate', note.id, row.index)">
        <ArrowUpRight :size="16" />
      </button>
    </div>
  </section>
</template>

<style scoped>
.task-tools {
  position: sticky; top: 0; z-index: 1; flex-wrap: wrap; gap: 8px 14px;
  padding: 10px 0; margin-top: -14px; background: var(--paper); border-bottom: 1px solid var(--border);
  color: var(--muted); font-size: 13px; font-variant-numeric: tabular-nums;
}
.task-states { background: var(--bar); padding: 3px; gap: 2px; border-radius: 11px; --glass-radius: 8px }
.task-states button { padding: 6px 11px; border-radius: 8px; text-align: center; white-space: nowrap }
.task-states button[aria-pressed=true] { background: var(--paper); color: var(--blue); box-shadow: 0 1px 4px var(--shade) }
.task-states span { margin-left: 6px; font-size: 12px }
.task-folder { position: relative; min-width: 0; max-width: min(100%, 220px); color: var(--ink) }
.task-folder svg { position: absolute; pointer-events: none; color: var(--muted); left: 9px }
.task-folder svg:last-child { left: auto; right: 8px }
.task-folder select {
  font: inherit; color: inherit; appearance: none; max-width: 100%; text-overflow: ellipsis; cursor: pointer;
  padding: 0 28px 0 31px; height: 33px; background: var(--paper); border-radius: 9px; border: 1px solid var(--border);
}
.task-pages { margin-left: auto; gap: 5px; white-space: nowrap }
.task-pages input[type=number] {
  font: inherit; color: var(--ink); text-align: center; height: 26px; padding: 0;
  background: var(--bar); border: 1px solid var(--border); border-radius: 6px;
}
.task-pages input::-webkit-inner-spin-button { appearance: none }
.group-tasks { margin: 22px 0 }
.task-source { max-width: 100%; gap: 6px; margin-bottom: 6px; font-size: 16px; font-weight: 600 }
.task-source svg { flex: none; color: var(--muted) }
.task-source:hover, .task-line button:hover { color: var(--blue) }
.task-line { gap: 8px; padding: 0 6px; margin: 0 -6px; border-radius: 8px }
.task-line:hover { background: var(--hover) }
.task-line label { min-width: 0; gap: 10px; padding: 9px 0; cursor: pointer; font-size: 15px }
.task-line label:has(:disabled) { cursor: default }
.task-line label span { overflow-wrap: anywhere; line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden }
.task-line button { color: var(--muted) }
@container (max-width: 520px) {
  .task-states { width: 100% }
  .task-states button { flex: 1; padding-inline: 3px }
  .task-folder { max-width: calc(100% - 144px) }
}
</style>
