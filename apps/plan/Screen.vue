<script setup lang="ts">
import I from '../../packages/ui/Icon.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import TaskRow from '../../packages/ui/TaskRow.vue'
import PlanCalendar from './PlanCalendar.vue'
import { defaults } from './calendar'
import { dayKey, type Item } from '../../packages/shared/model'
import { ref, computed, nextTick, onUnmounted } from 'vue'
const p = defineProps<{ items: Item[]; save: (items: Item[]) => Promise<boolean> }>()
const settings = ref(defaults)
const categories = computed(() => settings.value.categories)
const saving = ref(false)
const calendar = ref<InstanceType<typeof PlanCalendar>>()
const date = ref(dayKey()),
  tab = ref(0),
  layout = ref('list'),
  sort = ref(false),
  collapsed = ref(false)
onUnmounted(window.awh.listen(({ type, payload }) => {
  if (type === 'plan-settings') settings.value = payload
  if (type === 'plan-schedule') {
    tab.value = 0
    nextTick(() => calendar.value?.plan(payload))
  }
  if (type === 'show-date') {
    date.value = payload
    tab.value = 0
  }
}))
const categoryIndex = computed(() => new Map<Item['tag'], number>(categories.value.map((c, i) => [c.id, i])))
function categoryOf(task: Item) {
  return categoryIndex.value.get(task.tag) ?? categories.value.length
}
const rows = computed(() =>
  p.items
    .slice()
    .sort((a, b) =>
      sort.value ? categoryOf(a) - categoryOf(b) : (a.date + a.time).localeCompare(b.date + b.time)
    )
)
const groups = computed(() =>
  tab.value === 2
    ? [...categories.value.map(c => c.name), '未分类'].map((label, i) => ({
        label,
        items: rows.value.filter(t => categoryOf(t) === i),
      }))
    : ['待完成', '已完成'].map((label, i) => ({
        label,
        items: rows.value.filter((t) => !!t.done === !!i),
      }))
)
function windowAction() {
  window.awh.request('assistant')
}
function edit(task?: Item) {
  window.awh.request('edit', task ? { ...task } : { date: date.value })
}
async function update(changes: Item[]) {
  if (saving.value) return false
  saving.value = true
  try {
    const changed = Date.now()
    const byId = new Map(changes.map(t => [t.id, { ...t, changed }]))
    return await p.save(p.items.map(t => byId.get(t.id) ?? t))
  } finally {
    saving.value = false
  }
}
function toggle(t: Item) {
  update([{ ...t, done: !t.done }])
}
</script>
<template>
  <section class="planner">
    <div class="r titlebar">
      <h1>工作规划</h1>
      <GlassTrack class="segments" aria-label="任务筛选">
        <button
          v-for="(text, i) in ['日程', '全部任务', '项目']"
          :key="text"
          :aria-pressed="tab === i"
          @click="tab = i"
        >
          {{ text }}
        </button>
      </GlassTrack>
      <div class="sp"></div>
      <GlassTrack v-if="tab" class="viewtoggle" aria-label="视图布局">
        <button
          v-for="(mode, i) in ['list', 'columns']"
          :key="mode"
          :title="['列表', '分栏'][i]"
          :aria-pressed="layout === mode"
          @click="layout = mode"
        >
          <I :name="mode" :size="17" />
        </button>
      </GlassTrack>
      <button class="btn primary" @click="edit()"><I name="plus" :size="17" />新建任务</button>
    </div>
    <PlanCalendar v-if="!tab" ref="calendar" v-model="date" :items="items" :settings="settings" :saving="saving"
      :update="update" @toggle="toggle" @edit="edit" />
    <div v-else class="lists" :class="{ split: layout === 'columns' }">
      <div v-for="(g, i) in groups" :key="g.label">
        <div class="section" :class="{ sec2: i > 0 }">
          <button v-if="i === 1 && tab !== 2" @click="collapsed = !collapsed" aria-label="展开或折叠">
            <I :name="collapsed ? 'right' : 'down'" :size="16" />
          </button>
          <h2>{{ g.label }}</h2>
          <span class="count">{{ g.items.length }}</span>
          <button v-if="!i && tab !== 2" class="r add" @click="edit()">
            <I name="plus" :size="16" />添加待办
          </button>
          <div class="sp"></div>
          <div v-if="!i" class="tool">
            <button :class="{ blue: sort }" @click="sort = !sort" title="按分类排序">
              <I name="filter" /></button
            ><button @click="windowAction()" title="使用助手规划"><I name="spark" /></button>
          </div>
        </div>
        <template v-if="!(i === 1 && collapsed && tab !== 2)"
          ><div v-for="t in g.items" :key="t.id">
            <small v-if="tab">{{ t.date }}</small
            ><TaskRow :item="t" :category="categories[categoryOf(t)]?.name" detail @toggle="toggle(t)" @edit="edit(t)" />
          </div>
          <div v-if="!g.items.length" class="muted empty">暂无任务</div></template
        >
        <button v-if="!i && tab === 2" class="r add" @click="edit()"><I name="plus" />添加待办</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.planner {
  --muted: light-dark(#475670, #c1cce1);
  --border: light-dark(#20375826, #e1ebff2b);
  display: flex;
  flex-direction: column;
  height: 100vh;
  padding: 0 clamp(18px, 2.55vw, 46px);
  color: light-dark(#1d273a, #f1f5ff);
  font-variant-numeric: tabular-nums;
  --paper: light-dark(#fff, #232b39);
  background:
    linear-gradient(145deg, light-dark(#f7faffaa, #081226eb) 20%,
      light-dark(#f7faff73, #081226d6) 55%, light-dark(#f7faffb3, #081226c5)),
    url('./desk.webp') 88% center / cover no-repeat;
  background-attachment: fixed;
}
.titlebar {
  flex: none;
  height: clamp(64px, 8vh, 82px);
  border-bottom: 1px solid var(--border);
  gap: 18px;
}
.titlebar h1 {
  white-space: nowrap;
  font-size: clamp(21px, 2.15vw, 27px);
}
.titlebar .segments {
  color: var(--muted);
  font-size: 15px;
}
.titlebar button {
  white-space: nowrap;
}
.lists {
  padding: 24px 0;
  overflow: auto;
}
@media (max-width: 700px) {
  .titlebar { gap: 6px }
  .titlebar .segments { font-size: 13px }
  .titlebar h1 { display: none }
  .titlebar .primary { padding-inline: 10px }
}
.trow {
  border-color: var(--border);
}
.chevs,
.tool,
.trow :deep(.sm),
.trow.done :deep(.label:not(:hover)) {
  color: var(--muted);
}
.empty {
  text-align: center;
}
.section .add {
  gap: 4px;
  padding: 5px 7px;
  border-radius: 8px;
  white-space: nowrap;
  font-size: 14px;
}
.section .add:hover {
  background: var(--tint);
  color: var(--blue);
}
</style>
