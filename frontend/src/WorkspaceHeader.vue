<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { dayKey } from '../../packages/shared/model'
import { minutes } from '../../packages/shared/planActions'
import { displayTime, workStatus } from './dayTimeline'
import { useHub } from './store'

defineProps<{ compact?: boolean }>()
const emit = defineEmits<{ minute: [value: string] }>()
const s = useHub(),
  now = ref(new Date())
const hour = computed(() => now.value.getHours())
const day = computed(() => dayKey(now.value))
const calendar = computed(() => day.value.replace('-', '年').replace('-', '月') + '日')
const time = computed(() => now.value.toTimeString().slice(0, 8))
const minute = computed(() => time.value.slice(0, 5))
watch(minute, (value) => emit('minute', value), { immediate: true })
const status = computed(() => workStatus(s.items.plan, day.value, minute.value))
const display = computed(() =>
  s.general.clock12 ? String(hour.value % 12 || 12).padStart(2, '0') + time.value.slice(2) : time.value
)
const period = computed(() => s.general.clock12 ? (hour.value < 12 ? '上午' : '下午') : '')
const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'full' })
let timer: number
function tick() {
  now.value = new Date()
  timer = window.setTimeout(tick, 1000 - now.value.getMilliseconds())
}
onMounted(tick)
onUnmounted(() => clearTimeout(timer))

// Build each glyph once on a shared grid of 2px squares with 0.5px gaps.
function glyph(...rows: string[]) {
  return {
    width: rows[0].length * 2.5 - 0.5,
    path: rows.flatMap((row, y) =>
      [...row].map((pixel, x) => pixel === '1' ? `M${2.5 * x} ${2.5 * y}h2v2h-2Z` : '')
    ).join(''),
  }
}
const glyphs: Record<string, ReturnType<typeof glyph>> = {
  0: glyph('01110', '10001', '10001', '10001', '10001', '10001', '01110'),
  1: glyph('00100', '01100', '00100', '00100', '00100', '00100', '01110'),
  2: glyph('01110', '10001', '00001', '00010', '00100', '01000', '11111'),
  3: glyph('11110', '00001', '00001', '01110', '00001', '00001', '11110'),
  4: glyph('00010', '00110', '01010', '10010', '11111', '00010', '00010'),
  5: glyph('11111', '10000', '10000', '11110', '00001', '00001', '11110'),
  6: glyph('01110', '10000', '10000', '11110', '10001', '10001', '01110'),
  7: glyph('11111', '00001', '00010', '00100', '01000', '01000', '01000'),
  8: glyph('01110', '10001', '10001', '01110', '10001', '10001', '01110'),
  9: glyph('01110', '10001', '10001', '01111', '00001', '00001', '01110'),
  年: glyph('0100000', '0111111', '1000100', '0111110', '0100100', '1111111', '0000100'),
  月: glyph('011111', '010001', '011111', '010001', '011111', '010001', '100011'),
  日: glyph('11111', '10001', '10001', '11111', '10001', '10001', '11111'),
  ':': glyph('0', '0', '1', '0', '1', '0', '0'),
}
</script>

<template>
  <div :class="compact ? 'r toolbar' : 'hero'">
    <h1 v-if="!compact">
      {{ hour < 6 ? '夜深了' : hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好' }}，{{
        s.user
      }}
    </h1>
    <time
      class="r date"
      :datetime="day + 'T' + time"
      :aria-label="calendar + ' ' + period + display"
      :title="date.format(now)"
    >
      <span v-for="(part, index) in [calendar, display]" :key="index" class="r" aria-hidden="true">
        <svg
          v-for="(char, i) in part"
          :key="i"
          :width="glyphs[char].width"
          height="17"
          :class="{ separator: '年月日:'.includes(char) }"
          fill="currentColor"
        >
          <path :d="glyphs[char].path" />
        </svg>
        <small v-if="index === 1 && period">{{ period }}</small>
      </span>
    </time>
    <div v-if="!compact && s.enabled('plan')" class="work-status" role="group" aria-label="今日工作状态">
      <div v-if="status.current" class="r current">
        <span>进行中</span>
        <strong class="cut" :title="status.current.title">{{ status.current.title }}</strong>
        <span v-if="status.current.end">剩余 {{ minutes(status.current.end) - minutes(minute) }} 分钟</span>
      </div>
      <div v-if="status.next" class="r">
        <span>下一项</span>
        <strong class="cut" :title="status.next.title">{{ status.next.title }}</strong>
        <span>{{ displayTime(status.next.time, s.general.clock12) }}</span>
      </div>
      <p v-else-if="!status.current">{{ status.hasSchedule ? '今日暂无后续日程' : '今日暂无日程' }}</p>
    </div>
    <slot />
  </div>
</template>

<style scoped>
.hero {
  display: grid;
  grid-template-columns: minmax(320px, 1.2fr) minmax(0, 1fr);
  column-gap: 7%;
  align-content: center;
}
.hero h1 {
  /* Two cells per tile keep the clock's 2.5px pitch on standard-density displays. */
  mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='5' height='5'%3E%3Cpath d='M0 0h2v2H0zM2.5 0h2v2h-2zM0 2.5h2v2H0zM2.5 2.5h2v2h-2z'/%3E%3C/svg%3E");
}
.hero .date {
  grid-row: 2;
}
.work-status {
  grid-column: 2;
  grid-row: 1 / 3;
  place-self: center end;
  width: max-content;
  max-width: 100%;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
  margin-bottom: 24px;
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  text-align: right;
}
.work-status .r {
  gap: 10px;
}
.work-status span, .work-status p {
  color: var(--secondary);
}
.has-wallpaper .work-status {
  --secondary: light-dark(#35435a, #dce6f7);
}
.work-status .r::before {
  content: '';
  flex: none;
  width: 7px;
  height: 7px;
  border: 1px solid currentColor;
  border-radius: 50%;
}
.work-status .current::before {
  background: #25bd95;
  border-color: transparent;
}
.work-status strong {
  font-size: 15px;
  font-weight: 550;
  margin-right: auto;
}
.work-status strong + span {
  padding-left: 6px;
}
@container (max-width: 720px) {
  .hero {
    min-height: 0;
    padding-block: 24px;
    grid-template-columns: minmax(0, 1fr);
  }
  .hero .date {
    margin-bottom: 16px;
  }
  .work-status {
    grid-area: 3 / 1;
    width: 100%;
    margin-bottom: 16px;
    text-align: left;
  }
}
.date {
  width: fit-content;
  color: inherit;
}
.date span {
  gap: 3px;
}
.separator {
  margin-inline: 1px;
  opacity: .7;
}
.date small {
  margin-left: 4px;
}
.toolbar {
  position: relative;
  flex: none;
  height: 84px;
  padding-top: 6px;
  gap: 10px;
}
.toolbar .date {
  flex: none;
  margin: 0;
}
@media (max-width: 1100px) {
  .toolbar {
    height: 72px;
  }
}
</style>
