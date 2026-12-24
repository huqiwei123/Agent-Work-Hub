<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { call, useHub } from './store'
import { feedId, type FeedSection } from '../../packages/shared/feed'
import I from '../../packages/ui/Icon.vue'
import Portrait from '../../packages/ui/FeedPortrait.vue'
import SubscriptionWidget from './SubscriptionWidget.vue'

const props = defineProps<{ preview?: boolean; overview?: boolean }>()
const s = useHub()
const data = computed(() => props.preview ? undefined : s.feed.preview)
const sections = computed<FeedSection[]>(() => {
  if (!props.preview) return data.value?.sections ?? []
  return [
    ['模型研究', '长上下文的评测方法与最新结果', '小模型推理速度对比'],
    ['智能体周刊', '如何让智能体更可靠地使用工具', '多轮任务的记忆管理'],
  ].map(([name, ...texts]) => ({
    id: name, name, unread: 1,
    posts: texts.map((text, i) => ({ id: String(i), text, time: 0, read: !!i })),
  }))
})
onMounted(() => {
  if (!props.preview) void call('open', feedId).then(() => s.feed.tell('widget')).catch(s.fail)
})
</script>

<template>
  <SubscriptionWidget app="x-feed" class="feed-tile" :title="overview ? 'X 订阅动态' : 'X 订阅'"
    :overview="overview" :sources="sections" @open="s.openFeed('all')" @source="s.openFeed('author', $event)">
    <template #actions>
      <button class="blue" v-if="data?.unread" @click="s.openFeed('unread')">{{ data.unread }} 条未读</button>
      <button title="刷新动态" :disabled="preview || data?.syncing" @click="s.feed.tell('sync')">
        <I name="refresh" :size="16" />
      </button>
    </template>
    <template #badge="{ source }"><Portrait :author="source" :size="overview ? 28 : 23" /></template>
    <template #default="{ source, published }">
      <button v-for="p in source.posts.slice(0, overview ? 8 : 3)" :key="p.id" class="entry"
        :class="{ seen: p.read }" @click="s.openFeed('post', p.id)">
        <time v-if="p.time">{{ published(p.time) }}</time>
        <i v-if="!p.read" class="dot" aria-label="未读" /><span>{{ p.text || (p.quote ? '' : '查看媒体') }}</span>
        <span v-if="p.quote" class="quote"><b>{{ p.quote.name }}</b>{{ p.quote.text || '查看媒体' }}</span>
      </button>
      <div v-if="!source.posts.length" class="empty">{{ data?.syncing ? '正在同步…' : '暂无动态' }}</div>
    </template>
    <template #empty>
      <button v-if="data?.count" class="sp blue" @click="s.openFeed('manage')">设置特别关注</button>
      <button v-else class="sp blue" @click="s.openFeed('all')">{{ !data || data.syncing ? '正在同步…' : '添加订阅' }}</button>
    </template>
  </SubscriptionWidget>
</template>

<style scoped>
.feed-tile { background: color-mix(in srgb, var(--paper) 88%, transparent) }
.feed-tile.overview { background: color-mix(in srgb, var(--paper) 48%, transparent) }
.quote { display: block; margin-top: 7px; padding-left: 11px; border-left: 2px solid var(--rule); color: var(--secondary) }
.quote b { display: block; font-size: .9em }
</style>
