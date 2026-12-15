<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { offset, weekdays, type Item } from '../../packages/shared/model'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import I from '../../packages/ui/Icon.vue'
import { useHub } from './store'
import CardIcon from './CardIcon.vue'
import type { Widget } from './widgetCatalog'

const props = defineProps<{ size: Widget['size'] }>()
const s = useHub()
const saving = ref(false)
const list = ref<HTMLElement>()
watch(
  () => s.date,
  () => list.value?.scrollTo(0, 0)
)
const selected = computed(() => new Date(s.date + 'T12:00:00'))
const yearMonth = computed(() => s.date.slice(0, 7))
const start = computed(() => (s.habits.sunday ? 0 : 1))
const labels = computed(() => (s.habits.sunday ? '日一二三四五六' : weekdays))
const dayIndex = (date: Date) => (date.getDay() + 7 - start.value) % 7
const first = computed(() => yearMonth.value + '-01')
const days = computed(() => {
  const count = new Date(selected.value.getFullYear(), selected.value.getMonth() + 1, 0).getDate()
  return Array.from({ length: count }, (_, i) => offset(first.value, i))
})
const week = computed(() => {
  const index = dayIndex(selected.value)
  return Array.from({ length: 7 }, (_, i) => offset(s.date, i - index))
})
const tasks = computed(() =>
  s.items.plan
    .filter((t) => t.date === (props.size === 'small' ? s.today : s.date))
    .sort(
      (a, b) =>
        Number(!!a.done) - Number(!!b.done) || (a.time || '24:00').localeCompare(b.time || '24:00')
    )
)
const remaining = computed(() => tasks.value.filter((t) => !t.done))
const scheduled = computed(() => new Set(s.items.plan.filter((t) => !t.done).map((t) => t.date)))
const dateLabel = computed(() =>
  s.date === s.today ? '今日' : +s.date.slice(5, 7) + ' 月 ' + selected.value.getDate() + ' 日'
)

function time(value?: string) {
  if (!value || !s.general.clock12) return value
  const [h, m] = value.split(':')
  return (Number(h) < 12 ? '上午' : '下午') + (Number(h) % 12 || 12) + ':' + m
}
function changeMonth(step: number) {
  s.date = offset(first.value, step < 0 ? -1 : days.value.length).slice(0, 7) + '-01'
}
async function toggle(task: Item) {
  if (saving.value) return
  saving.value = true
  try {
    await s.update('plan', { ...task, done: !task.done })
  } catch (error) {
    s.fail(error)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <button v-if="size === 'small'" class="plan-today" @click="s.navigate('plan')">
    <span class="r"><CardIcon app="plan" :size="23" />今日待办</span>
    <strong>{{ remaining.length }}</strong>
    <span class="cut">{{ remaining[0]?.title || (tasks.length ? '全部完成' : '暂无任务') }}</span>
    <time v-if="remaining[0]?.time">{{ time(remaining[0].time) }}</time>
  </button>
  <div v-else-if="size === 'medium'" class="plan-month">
    <div class="summary">
      <button class="open" title="打开工作规划" @click="s.navigate('plan')">
        星期{{ labels[dayIndex(selected)] }}
      </button>
      <button class="number" title="返回今天" @click="s.date = s.today">
        {{ selected.getDate() }}
      </button>
      <div class="sp"></div>
      <strong>{{
        remaining.length ? remaining.length + ' 项待办' : tasks.length ? '全部完成' : '暂无安排'
      }}</strong>
      <button
        v-if="remaining[0]"
        class="next cut"
        :title="remaining[0].title"
        @click="s.edit('plan', remaining[0])"
      >
        {{ time(remaining[0].time) }} {{ remaining[0].title }}
      </button>
      <button v-else class="next" @click="s.edit('plan', { date: s.date })">＋ 添加待办</button>
    </div>
    <div class="month-grid">
      <div class="r">
        <button class="open" title="返回今天" @click="s.date = s.today">
          {{ selected.getFullYear() }} 年 {{ selected.getMonth() + 1 }} 月
        </button>
        <span class="sp"></span>
        <GlassTrack actions aria-label="切换月份">
          <button title="上月" @click="changeMonth(-1)"><I name="left" :size="15" /></button>
          <button title="下月" @click="changeMonth(1)"><I name="right" :size="15" /></button>
        </GlassTrack>
      </div>
      <GlassTrack class="dates" aria-label="月历日期">
        <span v-for="label in labels" :key="label">{{ label }}</span>
        <button
          v-for="(day, i) in days"
          :key="day"
          :style="
            i === 0 ? { gridColumnStart: dayIndex(new Date(first + 'T12:00:00')) + 1 } : undefined
          "
          :aria-label="day"
          :aria-pressed="day === s.date"
          :aria-current="day === s.today ? 'date' : undefined"
          :class="{
            'glass-marker': day === s.today && day !== s.date,
            marked: scheduled.has(day) && day !== s.today && day !== s.date,
          }"
          @click="s.date = day"
        >
          {{ i + 1 }}
        </button>
      </GlassTrack>
    </div>
  </div>
  <div v-else class="plan-agenda">
    <div class="r heading">
      <button class="r" title="打开工作规划" @click="s.navigate('plan')">
        <CardIcon app="plan" :size="23" />工作规划
      </button>
      <div class="sp"></div>
      <button class="today" @click="s.date = s.today">今天</button>
      <GlassTrack actions aria-label="切换周">
        <button title="上周" @click="s.date = offset(s.date, -7)">
          <I name="left" :size="16" />
        </button>
        <button title="下周" @click="s.date = offset(s.date, 7)">
          <I name="right" :size="16" />
        </button>
      </GlassTrack>
    </div>
    <GlassTrack liquid class="strip" aria-label="选择日期">
      <button
        v-for="(day, i) in week"
        :key="day"
        :class="{ 'glass-marker': day === s.today }"
        :aria-label="day"
        :aria-current="day === s.today ? 'date' : undefined"
        :aria-pressed="day === s.date"
        @click="s.date = day"
        :title="(i + start + 6) % 7 >= s.habits.workdays ? '休息日' : '工作日'"
      >
        {{ labels[i] }}<b :class="{ marked: scheduled.has(day) }">{{ +day.slice(8) }}</b>
      </button>
    </GlassTrack>
    <div class="r progress">
      <strong>{{ dateLabel }}待办</strong>
      <span class="sp"></span>
      <span v-if="tasks.length"
        >已完成 {{ tasks.length - remaining.length }} / {{ tasks.length }}</span
      >
      <button title="新建待办" @click="s.edit('plan', { date: s.date })">
        <I name="plus" :size="19" />
      </button>
    </div>
    <div ref="list" class="entries scroll">
      <div v-for="task in tasks" :key="task.id" class="r entry" :class="{ finished: task.done }">
        <button
          role="checkbox"
          :aria-label="task.title"
          :aria-checked="!!task.done"
          :disabled="saving"
          @click="toggle(task)"
        >
          <span><I v-if="task.done" name="check" :size="13" /></span>
        </button>
        <button class="r sp" @click="s.edit('plan', task)">
          <span class="sp cut" :title="task.title">{{ task.title }}</span>
          <time>{{ time(task.time) }}{{ task.end ? '–' + time(task.end) : '' }}</time>
        </button>
      </div>
      <div v-if="!tasks.length" class="new">暂无任务</div>
    </div>
  </div>
</template>

<style scoped>
.plan-today {
  display: flex;
  flex-direction: column;
  align-items: start;
  width: 100%;
  height: 100%;
  padding: 10cqw;
  gap: 4px;
}
.plan-today .r {
  gap: 8px;
  font-size: 16px;
  font-weight: 650;
}
.plan-today strong {
  font: 600 24cqw/1 'Segoe UI';
  color: var(--ink);
  margin: auto 0;
}
.plan-today .cut {
  max-width: 100%;
}
.plan-month,
.plan-agenda {
  height: 100%;
  padding: 4.5cqw 5cqw;
  font-variant-numeric: tabular-nums;
}
.plan-month {
  padding-block: min(4.5cqw, 8cqh);
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
  gap: 4%;
  align-items: center;
}
.summary,
.plan-agenda {
  display: flex;
  flex-direction: column;
}
.summary {
  height: 100%;
  min-width: 0;
  align-items: flex-start;
  padding: 4px 0;
}
.open,
.today {
  color: var(--ink);
  font-weight: 600;
}
.open {
  font-size: clamp(13px, 3.2cqw, 17px);
}
.number {
  font: 550 clamp(42px, 14cqw, 72px)/1.1 'Segoe UI';
  letter-spacing: -0.05em;
}
.summary strong {
  font-size: clamp(14px, 3.4cqw, 19px);
}
.next {
  color: var(--secondary);
  font-size: 13px;
  max-width: 100%;
  margin-top: 4px;
}
.dates {
  --glass-radius: 50%;
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  justify-items: center;
  align-items: center;
  font-size: clamp(12px, 2.95cqw, 15px);
  font-weight: 600;
}
.dates span {
  color: var(--secondary);
  font-size: 12px;
  line-height: 1.8;
}
.dates button {
  width: clamp(19px, min(5.5cqw, 14cqh - 9px), 27px);
  aspect-ratio: 1;
  text-align: center;
}
:is(.dates, .strip) button:not([aria-pressed='true'], .glass-marker):hover {
  background: var(--tint);
}
.progress button:hover {
  background: var(--blue);
  color: white;
}
.glass-track button.glass-marker {
  --glass-tint: rgb(255 155 64 / 24%);
  --glass-rim: rgb(255 162 77 / 45%);
}
.glass-track button.glass-marker[aria-pressed='false'] {
  color: #8c410e;
}
.night button.glass-marker[aria-pressed='false'] {
  color: #ffd5a8;
}
.strip .glass-marker[aria-pressed='true']::before,
.strip .glass-marker[aria-pressed='true']::after {
  opacity: 0;
}
.marked {
  position: relative;
}
.marked::after {
  content: '';
  position: absolute;
  bottom: 0;
  left: 50%;
  translate: -50%;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--ink);
}
.strip [aria-current='date'] .marked::after {
  display: none;
}
.heading {
  gap: 10px;
}
.heading .r {
  font-size: 18px;
  font-weight: 650;
  gap: 9px;
}
.today {
  font-size: 13px;
}
.strip {
  margin: 17px 0;
  justify-content: space-between;
  --glass-radius: 16px;
}
.strip button {
  width: 13%;
  text-align: center;
  padding: 8px 0;
  color: var(--secondary);
  font-size: 13px;
}
.strip button b {
  display: block;
  padding: 3px 0 7px;
  font: 600 18px 'Segoe UI';
}
.strip button[aria-pressed='true'] {
  color: var(--ink);
}
.progress {
  gap: 12px;
  padding-top: 14px;
  border-top: 1px solid var(--rule);
  margin-bottom: 5px;
}
.progress strong {
  font-size: 16px;
}
.progress span,
time {
  color: var(--secondary);
  font-size: 13px;
}
.progress button {
  display: grid;
  place-items: center;
  width: 29px;
  height: 29px;
  border-radius: 50%;
  color: var(--ink);
  background: var(--tint);
}
.entries {
  min-height: 0;
  flex: 1;
  padding: 0 4px;
  margin: 0 -7px 0 -4px;
  scrollbar-gutter: stable;
}
.entry {
  height: 44px;
  gap: 6px;
}
.entry + .entry {
  border-top: 1px solid var(--rule);
}
.entry .r {
  gap: 8px;
  height: 100%;
  min-width: 0;
}
.entry [role='checkbox'] {
  display: grid;
  place-items: center;
  height: 100%;
  width: 27px;
  margin-left: -4px;
}
.entry [role='checkbox'] span {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 1.5px solid color-mix(in srgb, var(--secondary) 65%, transparent);
  display: grid;
  place-items: center;
}
.entry [role='checkbox']:hover span {
  border-color: var(--ink);
}
.finished [role='checkbox'] span {
  color: white;
  background: var(--blue);
  border-color: transparent;
}
.finished .cut {
  color: var(--secondary);
  text-decoration: line-through;
}
.new {
  display: grid;
  place-items: center;
  height: 100%;
  color: var(--secondary);
}
@container (max-width:380px) {
  .plan-month {
    grid-template-columns: minmax(0, 1fr) minmax(168px, 2fr);
    padding-inline: 4cqw;
    gap: 2%;
  }
  .month-grid .open {
    font-size: 12px;
  }
  .strip {
    margin: 10px 0;
  }
  .progress {
    gap: 6px;
  }
  .next {
    font-size: 12px;
  }
}
@container (max-width:270px) {
  .plan-month {
    display: block;
  }
  .summary {
    height: auto;
    flex-direction: row;
    align-items: center;
    gap: 6px;
  }
  .number {
    font-size: 16px;
  }
  .next {
    display: none;
  }
  .dates button {
    width: 19px;
  }
  .heading {
    gap: 4px;
  }
  .heading .r {
    font-size: 15px;
  }
  .heading .card-icon {
    display: none;
  }
}
</style>
