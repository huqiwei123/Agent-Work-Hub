<script setup lang="ts">
import { Ban, Check, CircleAlert, Clock, FileText, LoaderCircle, Search, Terminal } from 'lucide-vue-next'
import type { ToolState } from '../../packages/shared/chatActivity'

defineProps<{ name: string; detail?: string; state?: ToolState }>()
const states = {
  running: [LoaderCircle, '执行中'], waiting: [Clock, '等待确认'], done: [Check, '已完成'],
  failed: [CircleAlert, '执行失败'], cancelled: [Ban, '已取消'], expired: [Ban, '草稿已失效'],
} as const
</script>

<template>
  <details class="tool-call" :data-state="state">
    <summary>
      <component :is="name === 'Read' ? FileText : name === 'Search' ? Search : Terminal" class="tool-icon" :size="16" />
      <span class="cut">{{ name }}</span>
      <span v-if="detail" class="cut sp tool-detail">{{ detail }}</span>
      <span v-if="state && states[state]" class="tool-status" :title="states[state][1]" :aria-label="states[state][1]" role="img">
        <component :is="states[state][0]" :size="14" />
      </span>
    </summary>
    <div class="branch">
      <div>{{ name }}<template v-if="state && states[state]"> · {{ states[state][1] }}</template></div>
      <div v-if="detail">{{ detail }}</div>
      <slot />
    </div>
  </details>
</template>

<style scoped>
.tool-call summary { display: flex; align-items: center; gap: 8px; cursor: pointer; padding: 4px 0 }
.tool-call summary:hover { opacity: .85 }
.tool-call summary::-webkit-details-marker { display: none }
.tool-icon, .tool-status { flex: none; color: light-dark(#39787b, #8fbcbb) }
.tool-detail { color: color-mix(in srgb, currentColor 85%, transparent) }
.tool-status { display: flex; margin-left: auto }
[data-state="done"] .tool-status { color: light-dark(#427336, #a3be8c) }
[data-state="failed"] .tool-status { color: light-dark(#ae3546, #ed8796) }
[data-state="waiting"] .tool-status { color: light-dark(#965f14, #ebcb8b) }
[data-state="cancelled"] .tool-status, [data-state="expired"] .tool-status { color: var(--muted) }
@media (prefers-reduced-motion: no-preference) {
  :root:not(.still) [data-state="running"] .tool-status { animation: spin 1s linear infinite }
}
@keyframes spin { to { transform: rotate(1turn) } }
</style>
