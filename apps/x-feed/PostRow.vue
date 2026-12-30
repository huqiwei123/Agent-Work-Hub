<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import I from '../../packages/ui/Icon.vue'
import type { Author, Media, Post } from '../../packages/shared/feed'
import PostBody from './PostBody.vue'
import { displayTime } from './state'
import Portrait from './Portrait.vue'
const props = defineProps<{
  post: Post
  author?: Author
  detail: boolean
  visible: boolean
  now: number
  translating: boolean
}>()
const emit = defineEmits<{
  open: [id: string]
  author: []
  profile: []
  external: [id: string]
  media: [images: Media[], index: number]
  ai: [task: '翻译' | '解读']
  toggle: [key: 'read' | 'saved']
}>()
const menu = ref<HTMLDivElement>()
const translation = computed(() => {
  const cache = props.post.translations
  return cache?.texts[cache.language]
})
const translated = ref(true)
watch(translation, () => { translated.value = true })
const numbers = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 })
const publicFeed = computed(() => props.visible && props.post.author.startsWith('public-'))
function preview(images: Media[], index: number) {
  emit('media', images, index)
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
        <button class="tweet-more" title="更多操作" :popovertarget="'ops-' + post.id">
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
        </div>
      </div>
      <div v-if="post.kind === '回复' || post.kind === '转推'" class="muted">{{ post.kind }}</div>
      <PostBody
        :item="post" :detail="detail" :now="now" :public-feed="publicFeed"
        @open="emit('open', post.id)" @external="emit('external', $event)" @media="preview"
      >
        <div class="x-translation" v-if="translation && translated">
          <div class="blue">译文</div>
          {{ translation }}
        </div>
      </PostBody>
      <div class="x-quote" v-if="post.quote">
        <PostBody
          :key="post.quote.id" :item="post.quote" :now="now" :public-feed="publicFeed"
          @external="emit('external', $event)" @media="preview"
        />
      </div>
      <div v-if="detail" class="r x-detailmeta">
        <time v-if="post.time">{{ new Date(post.time).toLocaleString() }}</time
        ><span class="sp"></span
        ><button class="blue" @click="emit('external', post.id)">在 X 查看原文 ↗</button>
      </div>
      <div class="r tweet-actions">
        <button v-if="!detail" title="在 X 查看原文" @click="emit('external', post.id)">原文 ↗</button>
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
          :disabled="translating"
          :aria-busy="translating"
          @click="translation ? (translated = !translated) : emit('ai', '翻译')"
        >
          <I name="translate" :size="16" />{{ translating ? '翻译中…' : translation ? (translated ? '隐藏译文' : '显示译文') : '翻译' }}
        </button>
        <button
          :class="{ blue: post.saved }"
          :aria-pressed="!!post.saved"
          :title="post.saved ? '取消收藏' : '收藏'"
          @click="emit('toggle', 'saved')"
        >
          <I name="bookmark" :style="{ fill: post.saved ? 'currentColor' : 'none' }" :size="17" />
        </button>
        <button data-assistant-entry title="AI 解读" @click="emit('ai', '解读')"><I name="spark" :size="18" /></button>
      </div>
    </div>
  </article>
</template>
