<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ChevronRight, Clock3 } from 'lucide-vue-next'
import type { ChatStep } from '../../packages/shared/chatActivity'
import ChatText from './ChatText.vue'

const props = defineProps<{ steps: ChatStep[]; pendingSince?: number; total?: number; generating: boolean }>()
const now = ref(Date.now())
const expanded = ref(false)
const timeline = ref<HTMLElement>()
const following = ref(true)
const states = { running: '执行中', waiting: '等待确认', done: '已完成', failed: '失败', cancelled: '已取消', expired: '已失效' }
const pending = computed(() => props.pendingSince !== undefined)
// A reasoning item can end well before its turn completes (especially during
// handoffs). Keep a single request clock independent of incoming events.
watch(() => props.pendingSince, (start, _, cleanup) => {
  if (start === undefined) return
  now.value = Date.now()
  const timer = setInterval(() => { now.value = Date.now() }, 1000)
  cleanup(() => clearInterval(timer))
}, { immediate: true })
const elapsed = (start: number) => Math.max(0, Math.floor((now.value - start) / 1000))
const stage = computed(() => {
  const last = props.steps.at(-1)
  if (last?.type === 'thought' && last.seconds === undefined) return '思考中'
  if (props.generating) return '正在生成回复'
  if (props.steps.some(s => s.type === 'tool' && s.state === 'running')) return '执行中'
  return last ? '等待模型回复' : '正在处理'
})
const thoughts = computed(() => props.steps.filter(s => s.type === 'thought'))
const duration = computed(() => thoughts.value.reduce((sum, s) => sum + (s.seconds ?? 0), 0))
const hasSummary = computed(() => thoughts.value.some(s => s.summary?.trim()))
function trackScroll() {
  const el = timeline.value
  if (el) following.value = el.scrollHeight - el.scrollTop - el.clientHeight < 24
}
watch([() => props.steps, expanded], async () => {
  if (!expanded.value) { following.value = true; return }
  await nextTick()
  if (following.value && timeline.value) timeline.value.scrollTop = timeline.value.scrollHeight
})
</script>

<template>
  <details v-if="pending || thoughts.length" class="thought" @toggle="expanded = ($event.target as HTMLDetailsElement).open">
    <summary>
      <Clock3 :size="15" aria-hidden="true" />
      <template v-if="pendingSince !== undefined">{{ stage }} · 已用 {{ elapsed(pendingSince) }} 秒</template>
      <template v-else>思考用时 {{ duration }} 秒<template v-if="total !== undefined && total > duration"> · 共 {{ total }} 秒</template></template>
      <ChevronRight class="chevron" :size="15" aria-hidden="true" />
    </summary>
    <div v-if="expanded" ref="timeline" class="branch scroll" aria-label="处理过程" @scroll="trackScroll">
      <div v-for="(step, i) in steps" :key="i" class="entry">
        <template v-if="step.type === 'tool'">
          <b>{{ step.name }}</b> · {{ states[step.state] }}
          <span v-if="step.detail" class="detail">{{ step.detail }}</span>
        </template>
        <template v-else>
          <b>{{ step.summary ? '思考摘要' : '模型思考' }}</b>
          · {{ step.seconds ?? (pending ? elapsed(step.start) : 0) }} 秒
          <ChatText v-if="step.summary" :text="step.summary" summary />
        </template>
      </div>
      <div v-if="pending && stage !== '思考中'" class="entry active">{{ stage }}</div>
      <small v-if="!hasSummary && !pending">本轮没有可显示的公开思考摘要。</small>
    </div>
  </details>
</template>

<style scoped>
summary {
  display: flex;
  align-items: center;
  width: fit-content;
  gap: 6px;
  cursor: pointer;
  padding: 4px 0;
  color: color-mix(in srgb, currentColor 84%, transparent);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
summary:hover, .active { color: light-dark(#24639c, #9bc9fa); }
details[open] .chevron { transform: rotate(90deg); }
.branch { max-height: min(38vh, 360px); overscroll-behavior: contain; }
.entry { position: relative; margin: 3px 0 10px; }
.entry::before {
  content: '';
  position: absolute;
  top: .55em;
  left: -14px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
}
.detail { margin-left: 6px; }
.markdown { margin-top: 6px; }
small { font-size: 12px; }
</style>
