<script setup lang="ts">
import { Plus, Star } from 'lucide-vue-next'
import type { WidgetSummary } from '../../backend/widgetSummary'
import SourceBadge from '../../apps/reader/SourceBadge.vue'
import SubscriptionWidget from './SubscriptionWidget.vue'

defineProps<{ state: Extract<WidgetSummary, { kind: 'reader' }>; title: string; overview: boolean }>()
const emit = defineEmits<{ open: [action?: string, id?: string] }>()
</script>

<template>
  <SubscriptionWidget app="reader" :title="title" :overview="overview" :sources="state.sources"
    @open="emit('open')" @source="emit('open', 'feed', $event)">
    <template #actions>
      <button v-if="state.sources.length" class="r counter" title="查看特别关注" @click="emit('open', 'starred')">
        <Star :size="15" fill="currentColor" />{{ state.unread }} 未读
      </button>
      <button class="add-source" title="添加订阅" aria-label="添加订阅" @click="emit('open', 'subscribe')"><Plus :size="17" /></button>
    </template>
    <template #badge="{ source }"><SourceBadge :source="source" /></template>
    <template #default="{ source, published }">
      <button v-for="story in source.items" :key="story.id" class="entry" :title="story.title"
        :class="{ seen: story.read }" @click="emit('open', 'feed-story', story.id)">
        <time>{{ published(story.time) }}</time>
        <i v-if="!story.read" class="dot" aria-label="未读" /><b>{{ story.title }}</b>
      </button>
      <div v-if="!source.items.length" class="empty">暂无文章</div>
    </template>
    <template #empty>
      <button class="empty" @click="emit('open', 'starred')"><Star :size="19" />去添加特别关注</button>
    </template>
  </SubscriptionWidget>
</template>

<style scoped>
.counter { gap: 5px; font-size: 13px; color: var(--ink); font-weight: 600 }
.counter svg { color: light-dark(#cf7800, #ffbf55) }
.add-source { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 11px; background: light-dark(#283d6410, #ffffff12) }
.overview .source-badge { width: 28px; height: 28px; border-radius: 9px }
.entry b { font-weight: 550 }
.seen b { font-weight: 400 }
.entry .dot { background: #ed702c }
</style>
