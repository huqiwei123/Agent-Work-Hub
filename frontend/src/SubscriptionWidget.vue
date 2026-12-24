<script setup lang="ts" generic="T extends { id: string; name: string; unread: number }">
import { computed, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { dayKey } from '../../packages/shared/model'
import CardIcon from './CardIcon.vue'
import { useHub } from './store'

const { sources, app, title, overview } = defineProps<{
  sources: T[]; app: 'reader' | 'x-feed'; title: string; overview?: boolean
}>()
const emit = defineEmits<{ open: []; source: [id: string] }>()
const s = useHub()
const selected = ref('')
const index = computed(() => Math.max(0, sources.findIndex(source => source.id === selected.value)))
const current = computed(() => sources[index.value])
// Keep the selected source when a refresh changes the order.
watch(current, source => { selected.value = source?.id ?? '' }, { immediate: true })

function published(time: number) {
  const date = new Date(time)
  return dayKey(date) === s.today
    ? date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    : date.getMonth() + 1 + '月' + date.getDate() + '日'
}
</script>

<template>
  <section class="subscription" :class="{ overview }" :aria-label="title">
    <div class="r bar">
      <button class="r name" :aria-label="app === 'reader' ? '打开信息订阅' : '打开 X 订阅'" @click="emit('open')">
        <CardIcon :app="app" :size="overview ? 28 : 24" />{{ title }}<ChevronRight :size="15" />
      </button>
      <span class="sp"></span>
      <slot name="actions" />
    </div>
    <section v-if="current" class="panel" :aria-label="current.name">
      <div class="r source-bar">
        <button class="r sp source" :title="current.name" @click="emit('source', current.id)">
          <slot name="badge" :source="current" />
          <b class="cut">{{ current.name }}</b>
          <small v-if="current.unread">{{ current.unread }} 未读</small>
        </button>
        <template v-if="sources.length > 1">
          <span class="page" aria-live="polite">{{ index + 1 }} / {{ sources.length }}</span>
          <GlassTrack actions aria-label="切换订阅源">
            <button title="上一个订阅源" aria-label="上一个订阅源" :disabled="!index"
              @click="selected = sources[index - 1].id"><ChevronLeft :size="16" /></button>
            <button title="下一个订阅源" aria-label="下一个订阅源" :disabled="index === sources.length - 1"
              @click="selected = sources[index + 1].id"><ChevronRight :size="16" /></button>
          </GlassTrack>
        </template>
      </div>
      <div :key="current.id" class="stories scroll">
        <slot :source="current" :published="published" />
      </div>
    </section>
    <slot v-else name="empty" />
  </section>
</template>

<style scoped>
.subscription {
  height: 100%; display: flex; flex-direction: column; min-width: 0;
  padding: 6cqh clamp(14px, 4cqw, 24px); gap: 3cqh; font-variant-numeric: tabular-nums;
}
.r { gap: 9px }
.name { font-size: 16px; font-weight: 650; gap: 7px }
.name svg, .page { color: var(--secondary) }
.panel { display: flex; flex-direction: column; min-height: 0; flex: 1 }
.source-bar { padding: 3px 0 8px; border-bottom: 1px solid var(--rule) }
.source { min-width: 0; text-align: left; font-size: 14px }
.source b { font-weight: 650 }
.source small, .page { flex: none; font-size: 12px }
.source small { color: var(--ink) }
.glass-track { padding: 2px; border-radius: 11px; background: light-dark(#283d6410, #ffffff12) }
.stories { min-height: 0; flex: 1; overscroll-behavior: contain }
.stories :deep(.entry) {
  display: block; width: 100%; padding: 10px 4px; text-align: left; border-radius: 8px;
  line-height: 1.6; overflow-wrap: anywhere; white-space: pre-wrap; font-size: 14px;
}
.stories :deep(.entry + .entry) { position: relative }
.stories :deep(.entry + .entry::before) {
  content: ''; position: absolute; inset: 0 0 auto; border-top: 1px dashed var(--rule);
}
.stories :deep(.entry:hover) { background: light-dark(#ffffff99, #ffffff12) }
.stories :deep(.seen) { color: var(--secondary) }
.stories :deep(time) { float: right; margin: 2px 0 0 12px; color: var(--secondary); font-size: 12px; white-space: nowrap }
.stories :deep(.dot) {
  display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: var(--ink);
  vertical-align: middle; margin-right: 7px;
}
.subscription :deep(.empty) {
  display: flex; justify-content: center; align-items: center; gap: 7px; flex: 1;
  color: var(--secondary); font-size: 13px;
}
.stories :deep(.empty) { min-height: 100% }
.overview { padding: 4cqh clamp(16px, 2.3cqw, 30px); gap: 3cqh }
.overview .name { font-size: 17px }
.overview .panel {
  padding: 0 10px 7px; border-radius: 17px; background: light-dark(#ffffffbc, #101b2d86);
  border: 1px solid light-dark(#ffffffde, #ffffff1a);
}
.overview .source { font-size: 16px }
.overview .source-bar { padding: 11px 9px }
.overview .stories :deep(.entry) { padding: 14px 10px; font-size: 16px }
@container (max-width: 365px) {
  .r { gap: 5px }
  .source small { display: none }
}
</style>
