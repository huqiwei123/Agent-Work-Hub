<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue'
import { dayKey, offset, week, weekdays } from '../../packages/shared/model'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import I from '../../packages/ui/Icon.vue'

const date = defineModel<string>({ required: true })
const props = defineProps<{ sunday?: boolean }>()
const calendarId = useId()
const panel = ref<HTMLElement>()
const cursor = ref('')
const today = ref('')
const months = ref(false)
const year = computed(() => +cursor.value.slice(0, 4))
const month = computed(() => +cursor.value.slice(5, 7))
const days = computed(() => {
  const start = week(cursor.value.slice(0, 7) + '-01', props.sunday)[0]
  return Array.from({ length: 42 }, (_, i) => offset(start, i))
})

function focusCell() {
  nextTick(() => panel.value?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus())
}
function open(event: ToggleEvent) {
  if (event.newState !== 'open') return
  cursor.value = date.value
  today.value = dayKey()
  months.value = false
}
function close(event: ToggleEvent) {
  // Let the popover return focus before unmounting the navigation buttons.
  if (event.newState === 'closed') cursor.value = ''
}
function choose(day: string) {
  date.value = day
  panel.value?.hidePopover()
}
function shift(n: number) {
  cursor.value = dayKey(new Date(year.value, month.value - 1 + n, 1))
}
function switchGrid() {
  months.value = !months.value
  focusCell()
}
function move(event: KeyboardEvent) {
  const columns = months.value ? 3 : 7
  const steps: Record<string, number> = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -columns,
    ArrowDown: columns,
  }
  const n = steps[event.key]
  if (!n) return
  event.preventDefault()
  if (months.value) shift(n)
  else cursor.value = offset(cursor.value, n)
  focusCell()
}
</script>

<template>
  <button class="r trigger" :popovertarget="calendarId" aria-label="选择日期">
    {{ date.slice(0, 4) }} 年 {{ +date.slice(5, 7) }} 月 <I name="down" :size="15" />
  </button>
  <div
    :id="calendarId"
    ref="panel"
    popover="auto"
    class="menu-panel calendar"
    role="dialog"
    aria-label="选择日期"
    @beforetoggle="open"
    @toggle="close"
  >
    <template v-if="cursor">
      <div class="r heading">
        <button class="r" :title="months ? '返回日期' : '选择年月'" @click="switchGrid">
          {{ year }} 年 <span v-if="!months">{{ month }} 月</span>
          <I name="down" :size="14" :class="{ flipped: months }" />
        </button>
        <div class="sp"></div>
        <GlassTrack actions class="chevs" :aria-label="months ? '切换年份' : '切换月份'">
          <button :title="months ? '上一年' : '上月'" @click="shift(months ? -12 : -1)">
            <I name="left" :size="16" />
          </button>
          <button @click="choose(dayKey())">今天</button>
          <button :title="months ? '下一年' : '下月'" @click="shift(months ? 12 : 1)">
            <I name="right" :size="16" />
          </button>
        </GlassTrack>
      </div>
      <GlassTrack v-if="months" class="months" aria-label="选择月份" @keydown="move">
        <button
          v-for="m in 12"
          :key="m"
          :aria-pressed="m === month"
          :tabindex="m === month ? 0 : -1"
          @click="shift(m - month); switchGrid()"
        >
          {{ m }} 月
        </button>
      </GlassTrack>
      <GlassTrack v-else class="days" aria-label="月历日期" @keydown="move">
        <span v-for="label in sunday ? '日一二三四五六' : weekdays" :key="label">{{ label }}</span>
        <button
          v-for="day in days"
          :key="day"
          :aria-label="day"
          :autofocus="day === date"
          :aria-current="day === today ? 'date' : undefined"
          :aria-pressed="day === date"
          :tabindex="day === cursor ? 0 : -1"
          :class="{ outside: +day.slice(5, 7) !== month }"
          @click="choose(day)"
        >
          {{ +day.slice(8) }}
        </button>
      </GlassTrack>
    </template>
  </div>
</template>

<style scoped>
.trigger {
  gap: 9px;
  height: 29px;
  border-radius: 8px;
}
.trigger:has(+ :popover-open) {
  color: var(--blue);
}
.trigger:has(+ :popover-open) .i,
.flipped {
  rotate: 180deg;
}
.calendar {
  --paper: light-dark(white, #232b39);
  position-area: bottom span-right;
  margin: 6px 10px 10px 0;
  inset: auto;
  width: 294px;
  max-width: stretch;
  max-height: stretch;
  overscroll-behavior: contain;
  font-size: 14px;
  font-weight: 450;
  font-variant-numeric: tabular-nums;
}
[data-awh-theme='dark'] .calendar {
  box-shadow: 0 8px 28px #050a154d, 0 2px 6px #050a1529;
}
.heading {
  margin: 4px 4px 6px;
}
.heading > button {
  gap: 5px;
  padding: 5px 8px;
  border-radius: 8px;
  font-weight: 600;
}
.days,
.months {
  display: grid;
  justify-items: center;
  text-align: center;
  height: 244px;
  margin: 0 4px 5px;
}
.days {
  --glass-radius: 50%;
  grid-template-columns: repeat(7, 1fr);
  grid-template-rows: 28px repeat(6, 1fr);
}
.days span {
  font-size: 12px;
  color: var(--muted);
}
.days button {
  width: min(33px, 100%);
  aspect-ratio: 1;
}
.outside {
  color: color-mix(in srgb, var(--muted) 70%, transparent);
}
.days [aria-current='date'] {
  font-weight: 650;
  color: var(--blue);
}
.months {
  grid-template-columns: repeat(3, 1fr);
}
.months button {
  width: 86%;
  height: 40px;
}
.heading > button:hover,
:is(.days, .months) button[aria-pressed='false']:hover {
  background: var(--menu-hover);
}
</style>
