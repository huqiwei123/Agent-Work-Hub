<script setup lang="ts">
import { computed, ref } from 'vue'
import { offset, week, weekdays, type Item } from '../../packages/shared/model'
import { minutes } from '../../packages/shared/planActions'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import I from '../../packages/ui/Icon.vue'
import { useHub } from './store'

const props = defineProps<{ minute: string }>()
const s = useHub()
const saving = ref(false)
const days = computed(() => week(s.date, s.habits.sunday))
const labels = computed(() => s.habits.sunday ? '日一二三四五六' : weekdays)
const range = computed(() => {
  const first = days.value[0], last = days.value[6]
  const year = first.slice(0, 4) === s.today.slice(0, 4) ? '' : first.slice(0, 4) + ' 年 '
  const endMonth = first.slice(5, 7) === last.slice(5, 7) ? '' : +last.slice(5, 7) + ' 月 '
  return `${year}${+first.slice(5, 7)} 月 ${+first.slice(8)} 日 – ${endMonth}${+last.slice(8)} 日`
})
const agendaTitle = computed(() =>
  s.date === s.today ? '今日日程' : '周' + labels.value[days.value.indexOf(s.date)] + '日程'
)
const tasks = computed(() => s.items.plan.filter((task) => task.date === s.date))
const agenda = computed(() =>
  tasks.value
    .filter((t): t is Item & { time: string } => !!t.time)
    .sort((a, b) => a.time.localeCompare(b.time))
)
const todos = computed(() =>
  tasks.value.filter((t) => !t.time).sort((a, b) => Number(!!a.done) - Number(!!b.done))
)
const completed = computed(() => todos.value.filter((t) => t.done).length)
const next = computed(() => {
  if (s.date !== s.today) return
  return agenda.value.find(
    (t) => !t.done && (t.time >= props.minute || (t.end && t.end > props.minute))
  )
})
const countdown = computed(() => {
  if (!next.value) return ''
  const remaining = minutes(next.value.time) - minutes(props.minute)
  return remaining <= 0 ? '进行中' : remaining < 60 ? remaining + ' 分钟后' : '接下来'
})
function time(value: string) {
  if (!s.general.clock12) return value
  const [hour, minute] = value.split(':')
  return (+hour < 12 ? '上午' : '下午') + (+hour % 12 || 12) + ':' + minute
}
function createTask() {
  s.edit('plan', { date: s.date, time: '' })
}
async function toggle(task: Item, field: 'done' | 'important') {
  if (saving.value) return
  saving.value = true
  try {
    await s.update('plan', { ...task, [field]: !task[field] })
  } catch (error) {
    s.fail(error)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section class="content home-plan" aria-label="日程和待办">
    <div class="r period">
      <h2>{{ range }}</h2>
      <GlassTrack actions aria-label="切换周">
        <button title="上周" @click="s.date = offset(s.date, -7)"><I name="left" :size="17" /></button>
        <button title="下周" @click="s.date = offset(s.date, 7)"><I name="right" :size="17" /></button>
      </GlassTrack>
      <button class="reset" @click="s.date = s.today">今天</button>
      <button class="btn primary" aria-label="新建任务" @click="createTask">
        <I name="plus" :size="17" /><span>新建任务</span>
      </button>
    </div>
    <GlassTrack liquid class="days" aria-label="选择日期">
      <button
        v-for="(day, i) in days" :key="day"
        :aria-label="day" :aria-current="day === s.today ? 'date' : undefined"
        :aria-pressed="day === s.date" @click="s.date = day"
      >
        <span>周{{ labels[i] }}</span><b>{{ +day.slice(8) }}</b>
      </button>
    </GlassTrack>
    <div class="columns" :class="{ twelve: s.general.clock12 }">
      <section v-for="(list, group) in { agenda, todos }" :key="group" :class="group">
        <div class="r heading">
          <h3>{{ group === 'agenda' ? agendaTitle : '待办清单' }}</h3>
          <span v-if="group === 'agenda'">{{ list.length }} 项</span>
          <span v-else-if="list.length" class="r progress" aria-live="polite">
            <span :style="{ '--progress': completed / list.length * 100 + '%' }"></span>
            已完成 {{ completed }} / {{ list.length }}
          </span>
        </div>
        <div
          v-for="task in list" :key="task.id" class="r plan-row"
          :class="{ finished: task.done, upcoming: task === next }"
        >
          <div v-if="task.time" class="hours">
            <time>{{ time(task.time) }}</time>
            <time v-if="task.end">{{ time(task.end) }}</time>
          </div>
          <button class="tick" role="checkbox" :aria-label="task.title" :aria-checked="!!task.done"
            :disabled="saving" @click="toggle(task, 'done')">
            <span><I v-if="task.done" name="check" :size="13" /></span>
          </button>
          <button class="r label sp" @click="s.edit('plan', task)">
            <span class="cut" :title="task.title">{{ task.title }}</span>
            <span v-if="task === next" class="r countdown"><I name="clock" :size="14" />{{ countdown }}</span>
          </button>
          <button v-if="!task.time && !task.done" class="flag" :aria-pressed="!!task.important"
            :title="task.important ? '取消重要标记' : '标为重要'"
            :disabled="saving" @click="toggle(task, 'important')">
            <I name="flag" :size="16" />
          </button>
        </div>
        <button v-if="group === 'todos'" class="r add-todo" @click="createTask"><I name="plus" />添加待办</button>
        <p v-else-if="!list.length" class="muted">暂无日程</p>
      </section>
    </div>
  </section>
</template>

<style scoped>
.home-plan {
  container-type: inline-size;
  font-variant-numeric: tabular-nums;
  --accent: var(--blue);
  --track: color-mix(in srgb, var(--blue) 4%, var(--paper));
}
.night .home-plan {
  --accent: color-mix(in srgb, var(--blue), white 54%);
  --track: color-mix(in srgb, var(--border) 36%, var(--paper));
}
.period {
  gap: 12px;
}
.period h2 {
  font-size: clamp(17px, 1.8cqw, 20px);
  font-weight: 600;
}
.period .glass-track, .reset, .add-todo {
  color: var(--secondary);
}
.reset {
  font-size: 13px;
  padding: 6px 12px;
  border-radius: 9px;
  background: var(--track);
}
.primary, .progress {
  margin-left: auto;
}
.days {
  margin: 18px 0 clamp(24px, 3.6cqw, 40px);
  padding: 4px;
  border-radius: 17px;
  background: var(--track);
  --glass-radius: 14px;
}
.days button {
  flex: 1;
  text-align: center;
  font-size: 13px;
  padding: 9px 0;
}
.days button:not([aria-pressed='true'], [aria-current], :hover) span {
  color: var(--secondary);
}
.days b {
  display: block;
  font-size: 20px;
  line-height: 1.2;
  margin-top: 3px;
  font-weight: 550;
}
.days button:is([aria-pressed='true'], [aria-current], :hover), .reset:hover, .add-todo:hover {
  color: var(--accent);
}
.days button[aria-pressed='true'] {
  font-weight: 600;
}
.columns {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
  gap: 7%;
  --row: clamp(54px, min(6.8cqw, 6.5vh), 76px);
}
.heading {
  gap: 10px;
  height: 28px;
  margin-bottom: 14px;
}
.heading h3 {
  font-size: 17px;
  font-weight: 600;
}
.heading > span, .hours time + time {
  font-size: 13px;
  color: var(--secondary);
  font-weight: 400;
}
.progress {
  gap: 7px;
}
.progress span {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: conic-gradient(var(--accent) var(--progress), var(--border) 0);
  mask: radial-gradient(closest-side, transparent 64%, black 69%);
}
.plan-row {
  height: var(--row);
  gap: 6px;
}
.hours {
  flex: none;
  display: grid;
  width: 48px;
  font-weight: 550;
}
.twelve .hours {
  width: 76px;
}
.tick {
  width: 30px;
  height: 100%;
  display: grid;
  place-items: center;
  position: relative;
}
.agenda .plan-row:not(:last-child) .tick::after {
  content: '';
  position: absolute;
  top: calc(50% + 14px);
  height: calc(100% - 28px);
  width: 1px;
  background: var(--border);
}
.tick span {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 1.5px solid color-mix(in srgb, var(--secondary) 60%, transparent);
}
.finished .tick span {
  background: var(--border);
  border-color: transparent;
}
.tick:hover span {
  border-color: var(--accent);
}
.label {
  min-width: 0;
  min-height: 38px;
  font-size: 15px;
  font-weight: 500;
  gap: 8px;
}
.agenda .label {
  padding: 0 13px;
}
.finished {
  color: var(--muted);
}
.finished .label {
  text-decoration: line-through;
  font-weight: 400;
}
.upcoming, .upcoming .hours time {
  color: var(--accent);
}
.upcoming .tick span {
  width: 14px;
  height: 14px;
  background: var(--accent);
  border: 3px solid var(--paper);
  box-shadow: 0 0 0 1.5px var(--accent), 0 0 0 5px var(--tint);
}
.upcoming .label {
  height: calc(100% - 10px);
  background: linear-gradient(105deg, var(--tint), var(--track));
  border-radius: 13px;
  font-weight: 600;
}
.countdown {
  margin-left: auto;
  flex: none;
  gap: 5px;
  font-size: 12px;
  font-weight: 450;
}
.todos .plan-row {
  height: calc(var(--row) * .83);
}
.todos .tick {
  margin-left: -6px;
}
.flag {
  width: 30px;
  height: 32px;
  text-align: center;
  color: var(--muted);
}
.flag[aria-pressed='true'] {
  color: #e47b58;
}
.plan-row:not(:hover, :focus-within) .flag[aria-pressed='false'] {
  opacity: 0;
}
.add-todo {
  height: 38px;
  gap: 12px;
  margin-top: 8px;
}
@container (max-width: 640px) {
  .columns {
    grid-template-columns: minmax(0, 1fr);
    gap: 26px;
  }
  .period {
    gap: 6px;
  }
  .period h2 {
    font-size: 15px;
  }
  .days button {
    font-size: 12px;
  }
  .days b {
    font-size: 17px;
  }
  .primary span {
    display: none;
  }
  .primary {
    padding: 0;
    min-width: 36px;
  }
}
</style>
