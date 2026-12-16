<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { dayKey } from '../../packages/shared/model'
import { useHub } from './store'
import { backgrounds } from './backgrounds'

defineProps<{ compact?: boolean }>()
const emit = defineEmits<{ minute: [value: string] }>()
const s = useHub(),
  background = computed(() => backgrounds.find((item) => item.id === s.appearance.background)),
  now = ref(new Date())
const hour = computed(() => now.value.getHours())
const day = computed(() => dayKey(now.value))
const calendar = computed(() => day.value.replace('-', '年').replace('-', '月') + '日')
const time = computed(() => now.value.toTimeString().slice(0, 8))
watch(() => time.value.slice(0, 5), (value) => emit('minute', value), { immediate: true })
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
  <div v-if="background?.src" class="scene" :class="{ compact }" aria-hidden="true">
    <img class="wallpaper" :src="background.src" alt="" draggable="false" />
  </div>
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
    <slot />
  </div>
</template>

<style scoped>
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
.scene {
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
}
.scene::after {
  content: '';
  position: absolute;
  inset: 0;
  background:
    radial-gradient(ellipse 62% 42% at top left, light-dark(#fffffff0, #101828ed), transparent),
    light-dark(#f7faff40, #10192b63);
}
.scene:not(.compact)::after {
  background:
    radial-gradient(ellipse 60% 38% at top left, light-dark(#ffffffdf, #101828e0), transparent),
    linear-gradient(transparent 80px, light-dark(#f7faff61, #10192b60) 270px),
    linear-gradient(100deg, light-dark(#f7faffb5, #10192bc2), light-dark(#f7faff80, #10192b92) 52%, light-dark(#f7faff0a, #10192b26));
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
