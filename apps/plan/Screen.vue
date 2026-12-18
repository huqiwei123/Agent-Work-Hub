<script setup lang="ts">
import I from '../../packages/ui/Icon.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import TaskRow from '../../packages/ui/TaskRow.vue'
import DatePicker from './DatePicker.vue'
import { dayKey, offset, week, weekdays, type Item, type PlanCategory } from '../../packages/shared/model'
import { ref, computed, onUnmounted } from 'vue'
const p = defineProps<{ items: Item[]; save: (items: Item[]) => Promise<boolean> }>()
const categories = ref<PlanCategory[]>([])
const today = ref(dayKey()),
  date = ref(today.value),
  tab = ref(0),
  layout = ref('list'),
  sort = ref(false),
  collapsed = ref(false)
const clock = window.setInterval(() => { today.value = dayKey() }, 30000)
onUnmounted(() => window.clearInterval(clock))
onUnmounted(window.awh.listen(({ type, payload }) => {
  if (type === 'categories') categories.value = payload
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
    .filter((t) => tab.value !== 0 || t.date === date.value)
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
function toggle(t: Item) {
  p.save(p.items.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)))
}
</script>
<template>
  <section class="planner">
    <div class="r titlebar">
      <h1>工作规划</h1>
      <div class="sp"></div>
      <button class="btn primary" @click="edit()"><I name="plus" :size="17" />新建任务</button>
    </div>
    <div class="switch">
      <GlassTrack class="segments" aria-label="任务筛选">
        <button
          v-for="(text, i) in ['我的一天', '全部任务', '项目']"
          :key="text"
          :aria-pressed="tab === i"
          @click="tab = i"
        >
          {{ text }}
        </button>
      </GlassTrack>
      <div class="sp"></div>
      <GlassTrack class="viewtoggle" aria-label="视图布局">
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
    </div>
    <template v-if="tab === 0">
      <div class="r month">
        <DatePicker v-model="date" />
        <div class="sp"></div>
        <GlassTrack actions class="chevs" aria-label="切换周">
          <button title="上周" @click="date = offset(date, -7)"><I name="left" :size="16" /></button
          ><button @click="date = dayKey()">今天</button
          ><button title="下周" @click="date = offset(date, 7)"><I name="right" :size="16" /></button>
        </GlassTrack>
      </div>
      <GlassTrack liquid class="week" aria-label="选择日期">
        <button
          v-for="(d, i) in week(date)" :key="d" class="datecell"
          :class="{ 'glass-marker': d === today }"
          :aria-current="d === today ? 'date' : undefined"
          :aria-pressed="date === d" @click="date = d"
        >
          周{{ weekdays[i] }}<b>{{ +d.slice(8) }}</b>
        </button>
      </GlassTrack></template
    >
    <div :class="{ split: layout === 'columns', gapTop: tab !== 0 }">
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
