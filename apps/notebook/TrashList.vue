<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { label, type Note } from './book'
import I from './NoteIcon.vue'

const props = defineProps<{ notes: Note[] }>()
const emit = defineEmits<{ restore: [note: Note]; purge: [notes: Note[]] }>()
const checked = ref(new Set<string>())
const selected = computed(() => props.notes.filter(note => checked.value.has(note.id)))
const all = computed(() => selected.value.length === props.notes.length)
let anchor = ''

watch(() => props.notes, () => selectAll(false))

function selectAll(include: boolean) {
  checked.value = new Set(include ? props.notes.map(n => n.id) : [])
  anchor = ''
}
function toggle(event: MouseEvent, note: Note, index: number) {
  const include = (event.currentTarget as HTMLInputElement).checked
  const start = event.shiftKey ? props.notes.findIndex(n => n.id === anchor) : -1
  const from = start < 0 ? index : start
  for (let i = Math.min(from, index); i <= Math.max(from, index); i++) {
    const id = props.notes[i].id
    if (include) checked.value.add(id)
    else checked.value.delete(id)
  }
  anchor = note.id
}
</script>

<template>
  <div class="trash-list">
    <div class="r trash-tools">
      <label class="r">
        <input type="checkbox" :checked="all" :indeterminate="!!selected.length && !all" @change="selectAll(!all)" />
        全选
      </label>
      <span class="muted sp" role="status">{{ selected.length ? '已选 ' + selected.length : '共 ' + notes.length }} 篇</span>
      <button v-if="selected.length" class="blue" @click="selectAll(false)">取消选择</button>
      <button class="btn danger" :disabled="!selected.length" @click="emit('purge', selected)">
        <I name="trash" :size="16" />永久删除所选
      </button>
    </div>
    <div v-for="(row, index) in notes" :key="row.id" class="r removed" :class="{ selected: checked.has(row.id) }">
      <label class="r sp">
        <input type="checkbox" :checked="checked.has(row.id)" @click="toggle($event, row, index)" />
        <I name="file" /><span class="cut" :title="label(row)">{{ label(row) }}</span>
      </label>
      <template v-if="!selected.length">
        <button class="blue" @click="emit('restore', row)">恢复</button>
        <button class="danger" @click="emit('purge', [row])">永久删除</button>
      </template>
    </div>
  </div>
</template>

<style scoped>
.trash-tools {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--paper);
  padding: 8px 0;
  border-bottom: 1px solid var(--border);
  flex-wrap: wrap;
  gap: 12px;
  font-size: 14px;
}
.trash-tools .btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: light-dark(#b42318, #ff958a);
  background: color-mix(in srgb, currentColor 8%, transparent);
  border-color: color-mix(in srgb, currentColor 20%, transparent);
}
.trash-tools .btn:enabled:hover { background: color-mix(in srgb, currentColor 15%, transparent) }
.trash-tools .btn:disabled { color: var(--muted) }
.trash-tools input:indeterminate {
  border-color: transparent;
  background: linear-gradient(white, white) center / 10px 2px no-repeat var(--blue);
}
label { gap: 12px; min-width: 0; cursor: pointer; user-select: none }
label :deep(svg), button { flex: none }
.removed { margin-inline: -8px; padding: 0 8px; min-height: 52px }
.removed label { align-self: stretch }
.removed:hover { background: color-mix(in srgb, var(--blue) 5%, transparent) }
.removed.selected { background: color-mix(in srgb, var(--blue) 10%, transparent) }
@container (max-width: 420px) {
  .trash-tools, .removed, label { gap: 8px }
  .trash-tools .sp { flex: 1 0 5em }
  .removed label :deep(svg) { display: none }
}
</style>
