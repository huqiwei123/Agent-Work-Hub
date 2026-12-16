<script setup lang="ts">
import { computed, ref } from 'vue'
import { week, weekdays, type Item } from '../../packages/shared/model'
import { minutes } from '../../packages/shared/planActions'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import I from '../../packages/ui/Icon.vue'
import { useHub } from './store'

const props = defineProps<{ minute: string }>()
const s = useHub()
const saving = ref(false)
const days = computed(() => week(s.today, s.habits.sunday))
const selected = computed(() => days.value.includes(s.date) ? s.date : s.today)
const labels = computed(() => s.habits.sunday ? '日一二三四五六' : weekdays)
const agenda = computed(() =>
  s.items.plan
    .filter((t): t is Item & { time: string } => !!t.time && t.date === selected.value)
    .sort((a, b) => a.time.localeCompare(b.time))
)
const todos = computed(() => s.tasks.filter((t) => !t.time))
const completed = computed(() => todos.value.filter((t) => t.done).length)
const next = computed(() => {
  if (selected.value !== s.today) return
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
function slide(event: PointerEvent) {
  const track = event.currentTarget as HTMLElement
  if (event.type === 'pointerdown' && event.button === 0) track.setPointerCapture(event.pointerId)
  if (!track.hasPointerCapture(event.pointerId)) return
  const { left, width } = track.getBoundingClientRect()
  const index = Math.floor((event.clientX - left) / width * 7)
  s.date = days.value[Math.max(0, Math.min(6, index))]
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
    <div class="columns" :class="{ twelve: s.general.clock12 }">
      <section v-for="(list, group) in { agenda, todos }" :key="group" :class="group">
        <div class="r heading">
          <h2>{{ group === 'agenda' ? '本周日程' : '待办清单' }}</h2>
          <span v-if="group === 'todos' && list.length" class="r progress" aria-live="polite">
            <span :style="{ '--progress': completed / list.length * 100 + '%' }"></span>
            已完成 {{ completed }} / {{ list.length }}
          </span>
        </div>
        <GlassTrack v-if="group === 'agenda'" liquid class="days" aria-label="选择日期"
          @pointerdown="slide" @pointermove="slide">
          <button
            v-for="(day, i) in days" :key="day"
            :class="{ 'glass-marker': day === s.today }"
            :aria-label="day" :aria-current="day === s.today ? 'date' : undefined"
            :aria-pressed="day === selected" @click="s.date = day"
          >
            <span>周{{ labels[i] }}</span><b>{{ +day.slice(8) }}</b>
          </button>
        </GlassTrack>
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
        <button v-if="group === 'todos'" class="r add-todo" @click="s.edit('plan', { time: '' })">
          <I name="plus" />添加待办
        </button>
        <button v-else-if="!list.length" class="add-agenda" @click="s.edit('plan', { date: selected })">
          <span class="glass-marker"><I name="plus" :size="24" /></span>
          添加日程
        </button>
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
.columns {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
  gap: 7%;
  --row: clamp(48px, 5.6vh, 58px);
}
.heading {
  gap: 10px;
  height: 28px;
  margin-bottom: 14px;
}
.heading h2 {
  font-size: 17px;
  font-weight: 600;
}
.heading > span, .hours time + time {
  font-size: 13px;
  color: var(--secondary);
  font-weight: 400;
}
.progress {
  margin-left: auto;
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
.days {
  --glass-radius: 12px;
  margin-bottom: 14px;
  padding: 3px;
  border-radius: 15px;
  background: var(--track);
  user-select: none;
  touch-action: pan-y;
}
.days button {
  flex: 1;
  font-size: 12px;
  padding: 7px 0;
  text-align: center;
}
.days button:not([aria-pressed='true'], [aria-current], :hover) span {
  color: var(--secondary);
}
.days b {
  display: block;
  font-size: 17px;
  line-height: 1.25;
  margin-top: 2px;
  font-weight: 550;
}
.days button:is([aria-pressed='true'], :hover), .add-todo:hover {
  color: var(--accent);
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
  color: var(--secondary);
  height: 38px;
  gap: 12px;
  margin-top: 8px;
}
.add-agenda {
  display: grid;
  justify-items: center;
  gap: 10px;
  margin: clamp(40px, 14vh, 152px) auto 0;
  padding: 10px 16px;
  border-radius: 16px;
  color: var(--secondary);
  font-weight: 500;
}
.add-agenda .glass-marker {
  --glass-radius: 50%;
  display: grid;
  place-items: center;
  width: 46px;
  height: 46px;
  color: var(--accent);
}
.add-agenda:is(:hover, :focus-visible) {
  color: var(--accent);
}
.add-agenda:is(:hover, :focus-visible) .glass-marker {
  --glass-tint: color-mix(in srgb, var(--blue) 30%, transparent);
}
@container (max-width: 640px) {
  .columns {
    grid-template-columns: minmax(0, 1fr);
    gap: 26px;
  }
  .add-agenda {
    margin-top: 24px;
  }
}
</style>
