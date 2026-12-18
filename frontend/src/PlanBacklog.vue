<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { priorities, priorityOf, type Item, type Priority } from '../../packages/shared/model'
import I from '../../packages/ui/Icon.vue'
import { call, useHub } from './store'

const s = useHub()
const saving = ref(false)
async function update(task: Item) {
  if (saving.value) return
  saving.value = true
  try {
    await s.update('plan', task)
  } catch (error) {
    s.fail(error)
  } finally {
    saving.value = false
  }
}
const filter = ref('')
const menu = ref<HTMLElement>()
const filters = computed(() => [
  { id: '', name: '全部分类' }, ...s.planCategories, { id: 'none', name: '未分类' },
])
watch(filters, list => {
  if (!list.some(c => c.id === filter.value)) filter.value = ''
})
const todos = computed(() => s.items.plan.filter(t => {
  if (t.time) return false
  if (!filter.value) return true
  return filter.value === 'none' ? !s.planCategories.some(c => c.id === t.tag) : t.tag === filter.value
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
  s.edit('plan', { time: '', tag: filter.value }, 'newTodo')
}
function plan() {
  call('tell', 'plan', 'plan-schedule', pending.value.map(t => t.id)).catch(s.fail)
}

// The calendar lives in a separate WebContentsView. Only exchange the dragged ID.
const dragged = ref('')
const over = ref('')
onUnmounted(window.desktop.listen(({ type, payload }) => {
  if (type === 'action' && payload.id === 'plan' && payload.type === 'plan-drag') {
    dragged.value = payload.data
    over.value = ''
  }
}))
function start(event: DragEvent, task: Item) {
  if (saving.value || !event.dataTransfer) return event.preventDefault()
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('application/x-awh-plan', task.id)
  dragged.value = task.id
  call('tell', 'plan', 'plan-drag', task.id).catch(s.fail)
}
function stop() {
  dragged.value = over.value = ''
  call('tell', 'plan', 'plan-drag', '').catch(s.fail)
}
function drop(event: DragEvent, target?: Priority | 'done') {
  const task = s.items.plan.find(t => t.id === dragged.value)
  if (!task || task.done || target === 'done' || saving.value) return
  const priority = target ?? priorityOf(task)
  if (!task.time && priority === priorityOf(task)) return
  event.preventDefault()
  over.value = priority
  if (event.type !== 'drop') return
  over.value = ''
  folded.value.delete(priority)
  filter.value = ''
  update({ ...task, time: '', end: '', priority, important: priority === 'important' })
}
</script>

<template>
  <div class="plan-backlog" @dragend="stop" @dragover="drop($event)" @drop="drop($event)"
    @dragleave="!($event.currentTarget as HTMLElement).contains($event.relatedTarget as Node | null) && (over = '')">
    <div class="r heading">
      <button class="r blue" title="添加待办" @click="create"><I name="plus" :size="17" />添加待办</button>
      <div class="sp"></div>
      <button title="按分类筛选" popovertarget="backlog-filter" :class="{ blue: filter }"><I name="filter" /></button>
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
          :class="{ done: t.done }" :draggable="!saving && !t.done" @dragstart="start($event, t)">
          <button class="check" role="checkbox" :aria-checked="!!t.done" :aria-label="t.title"
            :disabled="saving" @click="update({ ...t, done: !t.done })"><I v-if="t.done" name="check" :size="13" /></button>
          <button class="cut sp" :title="t.title" @click="s.edit('plan', t)">{{ t.title }}</button>
          <span v-if="!t.done" class="grip" aria-hidden="true"></span>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.plan-backlog {
  display: flex;
  flex-direction: column;
  height: 100%;
}
.heading { height: 36px; padding: 0 6px; flex: none }
.heading button { gap: 6px; min-width: 28px; text-align: center }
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
</style>
