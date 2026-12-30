<script lang="ts">
import { BookOpenText, CalendarClock, FileText, Globe, Network, NotebookPen, PenTool, Radio, Sprout, type LucideIcon } from 'lucide-vue-next'
import { assistantName } from '../../packages/shared/collaboration'
import type { AppInfo } from '../../packages/shared/model'

const roles: Record<string, { icon: LucideIcon; color: string }> = {
  plan: { icon: CalendarClock, color: '#306ce0' },
  routine: { icon: Sprout, color: '#098569' },
  notebook: { icon: NotebookPen, color: '#5962c8' },
  reader: { icon: BookOpenText, color: '#cc641e' },
  pdf: { icon: FileText, color: '#c43141' },
  browser: { icon: Globe, color: '#146acb' },
  whiteboard: { icon: PenTool, color: '#8a50ca' },
  'x-feed': { icon: Radio, color: '#344059' },
}
</script>

<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{ app: AppInfo; size?: number; iconOnly?: boolean }>(), { size: 20 })
const role = computed(() => {
  const app = props.app
  if (app.id === 'xmind' && app.assistantTools?.some(t => typeof t !== 'string' && t.preview === 'mindmap'))
    return { icon: Network, color: '#bc4665' }
  if (app.builtin) return roles[app.id]
})
const name = computed(() => assistantName(props.app))
const color = computed(() => {
  if (role.value) return role.value.color
  const hue = Array.from(props.app.id).reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) % 360, 0)
  return 'hsl(' + hue + ' 52% 42%)'
})
</script>

<template>
  <span class="assistant-badge" :title="app.name + ' · ' + name">
    <img v-if="!role && app.iconImage" class="app-icon" :src="app.iconImage" :width="size" :height="size" alt="" />
    <span v-else class="symbol" aria-hidden="true" :style="{ '--color': color, '--size': size + 'px' }">
      <component v-if="role" :is="role.icon" :size="Math.round(size * 0.7)" />
      <template v-else>{{ Array.from(app.name.trim() || app.id)[0] }}</template>
    </span>
    <span v-if="!iconOnly" class="cut">{{ name }}</span>
  </span>
</template>

<style scoped>
.assistant-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
  vertical-align: middle;
}
.app-icon, .symbol { flex: none }
.symbol {
  display: grid;
  place-items: center;
  width: var(--size);
  height: var(--size);
  border-radius: 30%;
  background: linear-gradient(145deg, color-mix(in srgb, var(--color), white 20%), var(--color) 72%);
  box-shadow: inset 0 1px 1px #ffffff59, inset 0 -1px 1px #07152a29, 0 1px 3px #07152a24;
  color: white;
  font-size: calc(var(--size) * 0.6);
  font-weight: 600;
  line-height: 1;
}
</style>
