<script setup lang="ts">
import { ref } from 'vue'
import I from '../../packages/ui/Icon.vue'
import type { Author, Post } from '../../packages/shared/feed'
import { displayTime } from './state'
import Portrait from '../../packages/ui/FeedPortrait.vue'
const props = defineProps<{
  post: Post
  author?: Author
  detail: boolean
  now: number
  translation?: string
}>()
const emit = defineEmits<{
  open: [id: string]
  author: []
  profile: []
  external: [id: string]
  media: [index: number]
  ai: [task: '翻译' | '解读']
  toggle: [key: 'read' | 'saved']
}>()
const menu = ref<HTMLDivElement>()
const translated = ref(true)
const numbers = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 })
function position(e: MouseEvent) {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  if (menu.value)
    menu.value.style.inset =
      Math.max(0, Math.min(window.innerHeight - 145, r.bottom)) +
      'px ' +
      Math.max(5, window.innerWidth - r.right) +
      'px auto auto'
}
function detailPost() {
  if (!props.detail && !window.getSelection()?.toString()) emit('open', props.post.id)
}
</script>
<template>
  <article class="tweet" :data-id="post.id" :class="{ detail }">
    <button :disabled="!author" title="博主资料" @click="emit('profile')">
      <Portrait :author="author" />
    </button>
    <div class="sp">
      <div class="r authorline">
        <button class="cut" :disabled="!author" @click="emit('author')">
          {{ author?.name || '已取消订阅' }}
        </button>
        <span v-if="author?.verified" class="verified"><I name="check" :size="12" /></span>
        <span v-if="author?.handle" class="cut username">@{{ author.handle }}</span>
        <time v-if="post.time" :title="new Date(post.time).toLocaleString()"
          >·　{{ displayTime(post.time, now) }}</time
        >
        <i v-if="!post.read" class="dot"></i><span class="sp"></span>
        <button title="更多操作" :popovertarget="'ops-' + post.id" @click="position">
          <I name="more" />
        </button>
        <div
          popover
          class="menu-panel tweet-menu"
          :id="'ops-' + post.id"
          ref="menu"
          @click="menu?.hidePopover()"
        >
          <button @click="emit('toggle', 'read')">{{ post.read ? '标为未读' : '标为已读' }}</button>
          <button v-if="author" @click="emit('profile')">博主资料</button>
          <button @click="emit('external', post.id)">在 X 查看原文</button>
        </div>
      </div>
      <div v-if="post.kind === '回复' || post.kind === '转推'" class="muted">{{ post.kind }}</div>
      <div
        class="tweet-text"
        :role="detail ? undefined : 'button'"
        :tabindex="detail ? undefined : 0"
        @click="detailPost"
        @keydown.enter="detailPost"
      >
        {{ post.text }}
      </div>
      <div class="x-translation" v-if="translation && translated">
        <div class="blue">译文</div>
        {{ translation }}
      </div>
      <div class="images" v-if="post.media?.length">
        <button
          v-for="(m, i) in post.media"
          :key="i"
          :title="m.video ? '视频预览' : '图片预览'"
          @click="emit('media', i)"
        >
          <img :src="m.image" alt="推文配图" loading="lazy" referrerpolicy="no-referrer" /><span
            v-if="m.video"
            >▶</span
          >
        </button>
      </div>
      <button class="x-quote" v-if="post.quote" @click="emit('external', post.quote.id)">
        <strong>{{ post.quote.name }}</strong
        >{{ post.quote.text }}
      </button>
      <div v-if="detail" class="r x-detailmeta">
        <time v-if="post.time">{{ new Date(post.time).toLocaleString() }}</time
        ><span class="sp"></span
        ><button class="blue" @click="emit('external', post.id)">在 X 查看原文 ↗</button>
      </div>
      <div class="r tweet-actions">
        <span
          v-for="(n, i) in post.counts"
          :key="i"
          class="r metric"
          :title="['回复', '转推', '喜欢', '浏览量'][i]"
          ><I :name="['chat', 'repost', 'heart', 'stats'][i]" :size="16" />{{
            numbers.format(n)
          }}</span
        >
        <span class="sp"></span>
        <button
          class="r"
          title="翻译"
          @click="translation ? (translated = !translated) : emit('ai', '翻译')"
        >
          <I name="translate" :size="16" />{{ translation && translated ? '隐藏译文' : '翻译' }}
        </button>
        <button
          :class="{ blue: post.saved }"
          :aria-pressed="!!post.saved"
          :title="post.saved ? '取消收藏' : '收藏'"
          @click="emit('toggle', 'saved')"
        >
          <I name="bookmark" :style="{ fill: post.saved ? 'currentColor' : 'none' }" :size="17" />
        </button>
        <button title="AI 解读" @click="emit('ai', '解读')"><I name="spark" :size="18" /></button>
      </div>
    </div>
  </article>
</template>
