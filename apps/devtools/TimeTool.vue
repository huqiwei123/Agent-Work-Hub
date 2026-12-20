<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { Copy, TimerReset } from 'lucide-vue-next'
import { dayKey } from '../../packages/shared/model'
import { copyText } from '../../packages/sdk/desk'
import DateTimeField from '../../packages/ui/DateTimeField.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'

const input = defineModel<string>({ required: true })
const now = ref(Date.now())
const tick = window.setInterval(() => now.value = Date.now(), 1000)
onUnmounted(() => clearInterval(tick))
const kind = ref(input.value && input.value.length <= 10 ? '秒' : '毫秒')
const day = ref(dayKey())
const time = ref(new Date().toTimeString().slice(0,5))
const seconds = ref(new Date().getSeconds())
if (!input.value) input.value = String(now.value)
const date = computed(() => {
  if (!/^-?\d+$/.test(input.value.trim())) return
  const d = new Date(Number(input.value) * (kind.value === '秒' ? 1000 : 1))
  if (Number.isFinite(+d)) return d
})
const results = computed<Record<string, string>>(() => {
  const d = date.value
  if (!d) return {} as Record<string, string>
  return {
    本地时间: dayKey(d) + ' ' + d.toTimeString().slice(0,8) + '.' + String(d.getMilliseconds()).padStart(3,'0'),
    'ISO 8601': d.toISOString(), UTC: d.toUTCString(), Unix秒: String(Math.floor(+d / 1000)), 毫秒: String(+d),
  }
})
function set(value: number) {
  input.value = String(kind.value === '秒' ? Math.floor(value / 1000) : value)
}
function apply() {
  const value = new Date(day.value + 'T' + time.value + ':' + String(seconds.value).padStart(2,'0'))
  if (Number.isFinite(+value)) set(+value)
}
</script>
<template>
  <section class="tile studio stack">
    <div class="clock line wrap"><span>当前时间戳</span><b class="grow mono">{{ Math.floor(now / 1000) }}</b>
      <button class="action" @click="set(Date.now())"><TimerReset />使用现在</button>
    </div>
    <div class="line wrap">
      <input v-model="input" class="grow mono" placeholder="输入时间戳" aria-label="时间戳" />
      <GlassTrack class="toggle-set">
        <button v-for="unit in ['秒','毫秒']" :key="unit" :aria-pressed="kind === unit" @click="kind = unit">{{ unit }}</button>
      </GlassTrack>
    </div>
    <template v-if="date">
      <div v-for="(value, label) in results" :key="label" class="line result-row">
        <b class="key">{{ label }}</b><code class="grow">{{ value }}</code>
        <button class="icon-btn" :title="'复制 ' + label" @click="copyText(value)"><Copy /></button>
      </div>
    </template>
    <p v-else class="warn">时间戳无效或超出范围</p>
    <h3>本地时间转时间戳</h3>
    <div class="line wrap bottom">
      <DateTimeField v-model="day" type="date" required label="日期" />
      <DateTimeField v-model="time" type="time" required label="时间" />
      <label class="field"><span>秒</span><input v-model.number="seconds" type="number" min="0" max="59" /></label>
      <button class="action solid" :disabled="!day || !time || !Number.isInteger(seconds) || seconds < 0 || seconds > 59" @click="apply">转换</button>
    </div>
  </section>
</template>
<style scoped>
.clock { padding: 15px 17px; border-radius: 12px; color: var(--blue); background: var(--tint) }
.clock b { font-size: 18px }
.bottom { align-items: end }
.bottom input[type=number] { width: 75px }
.bottom :deep(.wheel-field) { display: grid; gap: 6px; font-size: 13px; font-weight: 550 }
.bottom .action { height: 39px }
</style>
