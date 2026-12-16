<script setup lang="ts">
import { computed } from 'vue'
import { useHub } from './store'
import I from '../../packages/ui/Icon.vue'
import Portrait from '../../packages/ui/FeedPortrait.vue'
import CardIcon from './CardIcon.vue'
defineProps<{ preview?: boolean }>()
const s = useHub()
const data = computed(() => s.feed.preview)
</script>
<template>
  <div class="feed-tile">
    <div class="r">
      <CardIcon app="x-feed" :size="23" /><strong>X</strong>
      <button class="blue" v-if="!preview && data?.unread" @click="s.openFeed('unread')">
        {{ data.unread }} 条未读
      </button>
      <span class="sp"></span>
      <button title="刷新动态" :disabled="preview" @click="s.feed.tell('sync')">
        <I name="refresh" :size="16" />
      </button>
      <button title="打开 X" :disabled="preview" @click="s.openFeed('all')">
        <I name="arrowright" :size="17" />
      </button>
    </div>
    <template v-if="!preview && data?.latest.length">
      <button v-for="p in data.latest" :key="p.id" class="line" @click="s.openFeed('post', p.id)">
        <Portrait :author="p" :size="28" />
        <span class="sp cut"
          ><b>{{ p.name }}</b
          ><span class="cut">{{ p.text || '查看媒体' }}</span></span
        >
        <small v-if="p.time">{{
          new Date(p.time).toLocaleString('zh-CN', {
            month: 'numeric',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })
        }}</small>
      </button>
    </template>
    <button class="sp blue" v-else :disabled="preview" @click="s.openFeed('all')">
      {{ preview ? '最新动态' : '打开 X 添加订阅' }}
    </button>
  </div>
</template>
<style scoped>
.feed-tile {
  background: color-mix(in srgb, var(--paper) 88%, transparent);
  height: 100%;
  padding: 15px 22px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.r,
.line {
  display: flex;
  align-items: center;
  gap: 12px;
}
.r {
  height: 31px;
}
.r strong {
  font-size: 17px;
}
.line {
  flex: 1;
  min-height: 0;
  border-top: 1px solid var(--rule);
}
.line .cut {
  display: block;
}
.line .cut .cut,
small {
  color: var(--secondary);
  font-size: 12px;
}
</style>
