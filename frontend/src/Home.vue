<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import I from '../../packages/ui/Icon.vue'
import WidgetBoard from './WidgetBoard.vue'
import { useHub } from './store'
import { backgrounds } from './backgrounds'
const s = useHub(),
  background = computed(() => backgrounds.find((item) => item.id === s.appearance.background)),
  prompt = ref(''),
  now = ref(new Date())
const hour = computed(() => now.value.getHours())
const time = computed(() => now.value.toTimeString().slice(0, 8))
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

// Each row describes five pixels. Build the SVG paths once so only changed digits repaint.
const digits = [
  ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  ['11111', '10000', '10000', '11110', '00001', '00001', '11110'],
  ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
].map(rows => rows.flatMap((row, y) =>
  [...row].map((pixel, x) => pixel === '1' ? `M${4 * x} ${4 * y}h3v3h-3Z` : '')
).join(''))

function submit() {
  s.ask(prompt.value)
  prompt.value = ''
}
</script>
<template>
  <div class="surface home">
    <div class="hero">
      <img
        v-if="background?.src"
        class="land"
        :class="{ panorama: background.id !== 'mountains' }"
        :src="background.src"
        alt=""
      />
      <h1>
        {{ hour < 6 ? '夜深了' : hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好' }}，{{
          s.user
        }}
      </h1>
      <time class="r date" :datetime="time" :aria-label="period + display" :title="date.format(now)">
        <svg
          v-for="(char, i) in display"
          :key="i"
          :width="char === ':' ? 3 : 19"
          height="27"
          :class="{ colon: char === ':', seconds: i > 5 }"
          fill="currentColor"
          aria-hidden="true"
        >
          <path :d="char === ':' ? 'M0 6h3v3H0ZM0 18h3v3H0Z' : digits[+char]" />
        </svg>
        <small v-if="period">{{ period }}</small>
      </time>
      <form class="ask" @submit.prevent="submit">
        <I class="blue" name="spark" :size="24" />
        <input
          v-model="prompt"
          placeholder="让 AI 帮你查找任务、整理待办或安排今天的工作…"
          aria-label="向助手提问"
        />
        <button type="button" title="查找任务" @click="s.show('search')">
          <I name="search" :size="20" />
        </button>
        <button class="send" title="发送"><I name="arrow" :size="21" /></button>
      </form>
    </div>
    <WidgetBoard />
  </div>
</template>

<style scoped>
.home {
  display: flex;
  flex-direction: column;
  overflow: clip;
  padding-bottom: 0;
}
.hero {
  flex: none;
}
.date {
  width: fit-content;
  gap: 5px;
  color: inherit;
}
.colon {
  margin-inline: 2px;
  opacity: .6;
}
.seconds {
  color: color-mix(in srgb, var(--blue) 68%, currentColor);
}
.date small {
  margin-left: 4px;
}
</style>
