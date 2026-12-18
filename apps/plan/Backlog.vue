<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Item } from '../../packages/shared/model'
import I from '../../packages/ui/Icon.vue'
import '../../packages/ui/dialog.css'
import { priorities, priorityOf, proposeSchedule, timeRange, type Priority, type Settings } from './calendar'

const p = defineProps<{
  items: Item[]; days: string[]; task?: Item; settings: Settings; saving: boolean
  update: (changes: Item[]) => Promise<boolean>
}>()
const emit = defineEmits<{
  edit: [task: Item]
  toggle: [task: Item]
  start: [event: DragEvent, task: Item]
  close: []
}>()
const filter = ref('')
const menu = ref<HTMLElement>()
const filters = computed(() => [
  { id: '', name: '全部分类' }, ...p.settings.categories, { id: 'none', name: '未分类' },
])
watch(filters, list => {
  if (!list.some(c => c.id === filter.value)) filter.value = ''
})
const todos = computed(() => p.items.filter(t => {
  if (t.time) return false
  if (!filter.value) return true
  return filter.value === 'none' ? !p.settings.categories.some(c => c.id === t.tag) : t.tag === filter.value
}))
const pending = computed(() => todos.value.filter(t => !t.done))
const groups = computed(() => [
  ...priorities.map(g => ({ ...g, items: pending.value.filter(t => priorityOf(t) === g.id) })),
  { id: 'done' as const, name: '已完成', items: todos.value.filter(t => t.done) },
])
const folded = ref(new Set<string>(['done']))
function toggle(id: string) {
  if (folded.value.has(id)) folded.value.delete(id)
  else folded.value.add(id)
}
function create() {
  folded.value.delete('normal')
  window.awh.request('newTodo', { time: '', tag: filter.value })
}
const over = ref('')
watch(() => p.task, () => { over.value = '' })
function drop(event: DragEvent, target?: Priority | 'done') {
  const task = p.task
  if (!task || task.done || target === 'done' || p.saving) return
  const priority = target ?? priorityOf(task)
  if (!task.time && priority === priorityOf(task)) return
  event.preventDefault()
  over.value = priority
  if (event.type !== 'drop') return
  folded.value.delete(priority)
  filter.value = ''
  p.update([{ ...task, time: '', end: '', priority, important: priority === 'important' }])
}

const dialog = ref<HTMLDialogElement>()
const draft = ref<Item[]>([])
function plan() {
  draft.value = proposeSchedule(p.items, pending.value, p.days, p.settings, new Date())
  dialog.value!.showModal()
}
watch([() => p.items, () => p.settings], () => dialog.value?.close())
async function confirm() {
  const latest = proposeSchedule(p.items, pending.value, p.days, p.settings, new Date())
  if (latest.some((t, i) => draft.value[i]?.time !== t.time || draft.value[i].date !== t.date)
    || latest.length !== draft.value.length) {
    draft.value = latest
    return
  }
  if (await p.update(draft.value)) dialog.value?.close()
}
</script>

<template>
  <aside aria-label="待安排" @dragover="drop($event)" @drop="drop($event)"
    @dragleave="!($event.currentTarget as HTMLElement).contains($event.relatedTarget as Node | null) && (over = '')">
    <div class="r heading">
      <h2>待安排</h2>
      <div class="sp"></div>
      <button title="按分类筛选" popovertarget="backlog-filter" :class="{ blue: filter }"><I name="filter" /></button>
      <button title="添加待办" @click="create"><I name="plus" :size="19" /></button>
      <button title="收起待安排" class="close" @click="emit('close')"><I name="close" /></button>
    </div>
    <div ref="menu" id="backlog-filter" class="menu-panel" popover="auto">
      <button v-for="c in filters" :key="c.id" class="r" @click="filter = c.id; menu?.hidePopover()">
        <span class="cut sp">{{ c.name }}</span><I v-if="filter === c.id" name="check" :size="15" />
      </button>
    </div>
    <button v-if="filter" class="r applied" @click="filter = ''">
      {{ filters.find(c => c.id === filter)?.name }}<I name="close" :size="13" />
    </button>
    <button class="r smart" :disabled="saving" @click="plan"><I name="spark" />智能排程</button>
    <div class="groups">
      <section v-for="g in groups" :key="g.id" :aria-label="g.name" :data-priority="g.id"
        :class="{ receiving: over === g.id }" @dragover.stop="drop($event, g.id)" @drop.stop="drop($event, g.id)">
        <button class="r group" :aria-expanded="!folded.has(g.id)" @click="toggle(g.id)">
          {{ g.name }}<span v-if="g.items.length">({{ g.items.length }})</span>
          <I :name="folded.has(g.id) ? 'right' : 'down'" :size="15" />
        </button>
        <div v-for="t in folded.has(g.id) ? [] : g.items" :key="t.id" class="r todo"
          :class="{ done: t.done }" :draggable="!saving && !t.done" @dragstart="emit('start', $event, t)">
          <button class="check" role="checkbox" :aria-checked="!!t.done" :aria-label="t.title"
            :disabled="saving" @click="emit('toggle', t)"><I v-if="t.done" name="check" :size="13" /></button>
          <button class="cut sp" :title="t.title" @click="emit('edit', t)">{{ t.title }}</button>
          <span v-if="!t.done" class="grip" aria-hidden="true"></span>
        </div>
      </section>
    </div>
    <dialog ref="dialog" aria-label="智能排程" @close="draft = []">
      <div class="r heading">
        <h2>智能排程</h2><div class="sp"></div>
        <button title="关闭" @click="dialog?.close()"><I name="close" /></button>
      </div>
      <p v-if="!pending.length">当前没有待安排的任务。</p>
      <p v-else-if="!draft.length">所选日期内没有足够的空闲时间，请切换日期或调整工作习惯。</p>
      <template v-else>
        <div class="proposals">
          <div v-for="t in draft" :key="t.id" class="r proposal">
            <span class="cut sp" :title="t.title">{{ t.title }}</span>
            <span>{{ t.date.slice(5) }}　{{ timeRange(t, settings.clock12) }}</span>
          </div>
        </div>
        <p v-if="pending.length > draft.length">剩余 {{ pending.length - draft.length }} 项将保留在待安排中。</p>
      </template>
      <div class="r actions">
        <button class="btn" @click="dialog?.close()">{{ draft.length ? '取消' : '知道了' }}</button>
        <button v-if="draft.length" class="btn primary" :disabled="saving" @click="confirm">确认排程</button>
      </div>
    </dialog>
  </aside>
</template>

<style scoped>
aside {
  --rail-pad: clamp(12px, 1.4vw, 22px);
  width: clamp(235px, 24vw, 380px);
  border-left: 1px solid var(--border);
  padding-left: var(--rail-pad);
  display: flex;
  flex-direction: column;
  flex: none;
}
.heading { height: var(--control-height); gap: 5px; flex: none }
.heading h2 { font-size: 19px; font-weight: 600 }
.heading button { width: 28px; text-align: center }
.close { display: none }
#backlog-filter {
  position-area: bottom span-left;
  inset: auto;
  margin: 6px 0;
  width: 176px;
  max-height: 60vh;
  background: var(--paper);
  color: inherit;
}
#backlog-filter button { width: 100%; gap: 10px }
.applied { color: var(--blue); gap: 6px; margin-top: 6px }
.smart {
  margin: 12px 0;
  justify-content: center;
  flex: none;
  gap: 8px;
  font-weight: 600;
  color: light-dark(#2454bb, #a8caff);
  border-radius: 9px;
  border: 1px solid light-dark(#437edc66, #7badfa73);
  background: linear-gradient(160deg, #8ec0ff30, #548bf723);
  box-shadow: inset 0 1px 5px #ffffff20;
  height: 39px;
}
.smart:hover { background-color: #6195f82e }
.groups { overflow: auto; flex: 1; scrollbar-width: thin }
section { padding: 8px 0; border-radius: 8px; --tone: #9cabc4 }
[data-priority="urgent"] { --tone: #f66777 }
[data-priority="important"] { --tone: #ffab58 }
.group {
  padding: 0 10px;
  width: 100%;
  height: 34px;
  gap: 7px;
  font-weight: 600;
  border-radius: 8px;
  background: light-dark(#bacde444, #9cb9ed17);
  backdrop-filter: blur(6px);
  box-shadow: inset 1px 1px 3px #06142a30, inset -1px -1px 2px #ffffff15;
}
.group::before {
  content: '';
  width: 8px;
  height: 8px;
  background: var(--tone);
  border-radius: 50%;
}
.group span { font-weight: 450; color: var(--muted) }
.group svg { margin-left: auto }
[data-priority="done"] .group { background: none; box-shadow: none; backdrop-filter: none }
[data-priority="done"] .group::before { display: none }
[data-priority="done"] svg { order: -1; margin: 0 }
.receiving { background: color-mix(in srgb, var(--tone) 18%, transparent) }
.todo {
  height: clamp(42px, 5vh, 54px);
  gap: 10px;
  padding: 0 9px;
  border-bottom: 1px solid var(--border);
}
.check {
  display: grid;
  place-items: center;
  width: 17px;
  height: 17px;
  border-radius: 50%;
  border: 1.5px solid var(--muted);
}
.grip {
  width: 12px;
  height: 18px;
  background: radial-gradient(circle, var(--muted) 1.3px, transparent 1.5px) 0 0 / 6px 6px;
  opacity: .6;
}
.todo[draggable="true"], .todo[draggable="true"] .cut { cursor: grab }
.done { text-decoration: line-through; color: var(--muted) }
dialog {
  width: min(470px, 94vw);
  padding: 20px 24px;
  color: inherit;
}
dialog p { margin: 16px 0 }
.proposals { margin-top: 12px; max-height: 50vh; overflow-y: auto }
.proposal { gap: 14px; min-height: 42px; border-top: 1px solid var(--border) }
.proposal span + span { color: var(--muted); font-size: 13px }
.actions { justify-content: end; gap: 10px; margin-top: 18px }
@media (max-width: 900px) {
  .close { display: block }
  aside { width: clamp(166px, 34%, 215px) }
}
</style>
