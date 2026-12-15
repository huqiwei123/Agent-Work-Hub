<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import type { Countdown } from '../../packages/shared/widgets'
import I from '../../packages/ui/Icon.vue'
import CardIcon from './CardIcon.vue'
import { call, useHub } from './store'
import type { Widget } from './widgetCatalog'

const props = defineProps<{ widget: Widget; preview?: boolean }>()
const s = useHub()
const id = props.widget.app
const hash = s.find(id)?.hash
const state = ref<Countdown>()
const now = ref(Date.now())
const confirming = ref(false)
const waiting = ref(false)
const failed = ref(false)
let timer = 0
let timeout = 0
let unsubscribe: (() => void) | undefined
let disposed = false
const running = computed(() => state.value?.status === 'running')
const action = computed(() => running.value ? '暂停' : state.value?.status === 'paused' ? '继续' : '开始')
const clock = computed(() => {
  const current = state.value
  if (!current && !props.preview) return '--:--'
  const ms = current ? (current.end ? current.end - now.value : current.remaining) : props.widget.countdown! * 1000
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':')
})

function fail() {
  clearTimeout(timeout)
  failed.value = true
  waiting.value = false
  confirming.value = false
}
async function send(command: 'sync' | 'start' | 'pause' | 'reset') {
  if (waiting.value || props.preview) return
  waiting.value = true
  confirming.value = false
  failed.value = false
  timeout = window.setTimeout(fail, 5000)
  try {
    if (command === 'sync') await call('open', id)
    if (!disposed) await call('tell', id, 'countdown', command)
  } catch {
    fail()
  }
}
onMounted(() => {
  if (props.preview) return
  unsubscribe = window.desktop.listen(({ type, payload }) => {
    if (type === 'failure' && payload === id) fail()
    if (type !== 'countdown' || payload.id !== id || payload.hash !== hash) return
    clearTimeout(timeout)
    now.value = Date.now()
    state.value = payload.state
    confirming.value = waiting.value = failed.value = false
    clearInterval(timer)
    if (running.value) timer = window.setInterval(() => { now.value = Date.now() }, 250)
  })
  void send('sync')
})
onUnmounted(() => {
  disposed = true
  unsubscribe?.()
  clearTimeout(timeout)
  clearInterval(timer)
})
</script>

<template>
  <section class="countdown" :aria-label="widget.title" @keydown.esc="confirming = false">
    <button class="r heading" :aria-label="'打开' + widget.title" @click="s.navigate(id)">
      <CardIcon :app="id" :size="26" />
      <strong class="cut">{{ widget.title }}</strong>
      <I name="right" :size="16" />
    </button>
    <div class="readout">
      <strong role="timer">{{ clock }}</strong>
      <span class="cut">{{ failed ? '连接中断' : state?.label ?? (preview ? '倒计时' : '连接中…') }}</span>
    </div>
    <div class="detail cut" :title="state?.detail">{{ state?.detail }}</div>
    <div class="controls">
      <button v-if="failed" class="primary" @click="send('sync')">重试</button>
      <template v-else-if="confirming">
        <button class="primary" @click="send('reset')">确认重置</button>
        <button @click="confirming = false">取消</button>
      </template>
      <template v-else>
        <button class="primary" :disabled="waiting || !state" @click="send(running ? 'pause' : 'start')">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path :d="running ? 'M3 2h4v12H3zm6 0h4v12H9z' : 'M3 1v14l11-7z'" />
          </svg>{{ action }}
        </button>
        <button :disabled="waiting || !state || state.status === 'idle'" @click="confirming = true">
          <I name="refresh" :size="16" />重置
        </button>
      </template>
    </div>
  </section>
</template>

<style scoped>
.countdown {
  height: 100%;
  padding: 8cqh 5cqw;
  display: grid;
  grid-template-rows: auto 1fr auto auto;
  color: var(--ink);
}
.heading {
  gap: 9px;
  min-height: 32px;
  width: fit-content;
  max-width: 100%;
  color: inherit;
  font-size: 17px;
}
.readout, .controls, .controls button {
  display: flex;
  align-items: center;
  gap: 10px;
}
.readout strong {
  font: 600 clamp(32px, min(12cqw, 25cqh), 64px)/1 'Segoe UI', sans-serif;
  font-variant-numeric: tabular-nums;
  letter-spacing: -.04em;
}
.readout span {
  font-size: 14px;
  font-weight: 600;
  max-width: 32cqw;
}
.detail {
  font-size: 14px;
  min-height: 21px;
  max-width: 60cqw;
  margin-bottom: 5cqh;
  color: var(--secondary);
}
.controls button {
  min-height: 40px;
  padding: 0 clamp(12px, 4cqw, 22px);
  border-radius: 20px;
  background: var(--paper);
  gap: 7px;
  font-size: 15px;
  font-weight: 600;
}
.controls button.primary { background: var(--blue); color: white; }
.controls button:enabled:hover { filter: brightness(.93); }
.controls button:disabled { opacity: .62; }
</style>
