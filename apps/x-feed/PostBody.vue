<script lang="ts">
import type { PublicVideos } from '../../packages/shared/feed'

const videos = new Map<string, Promise<PublicVideos>>()
function lookup(id: string) {
  let request = videos.get(id)
  if (!request) {
    request = window.awh.feed('public-videos', { id })
    videos.set(id, request)
    request.catch(() => videos.delete(id))
    if (videos.size > 100) videos.delete(videos.keys().next().value!)
  }
  return request
}
</script>
<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { videoPoster, webLink, type Media, type Post } from '../../packages/shared/feed'
import Portrait from './Portrait.vue'
import I from '../../packages/ui/Icon.vue'
import { displayTime } from './state'

const props = defineProps<{
  item: Post | NonNullable<Post['quote']>
  now: number
  detail?: boolean
  publicFeed: boolean
}>()
const emit = defineEmits<{
  open: []
  external: [id: string]
  media: [images: Media[], index: number]
}>()
const quote = computed(() => 'name' in props.item ? props.item : undefined)
const parts = computed(() => {
  const { text, links } = props.item
  const result: { label: string; href?: string }[] = []
  let from = 0
  for (const { label, href } of links || []) {
    const start = text.indexOf(label, from)
    if (start < 0) continue
    result.push({ label: text.slice(from, start) }, { label, href: webLink(href) })
    from = start + label.length
  }
  result.push({ label: text.slice(from) })
  return result
})
function open(event: Event) {
  if ((event.target as Element).closest('a') || window.getSelection()?.toString()) return
  if (quote.value) emit('external', props.item.id)
  else if (!props.detail) emit('open')
}

const grid = ref<HTMLElement>()
const extra = ref<PublicVideos>()
const failed = ref(new Set<string>())
const pending = ref(false)
const media = computed(() => (props.item.media || []).map(m => {
  if (m.video || !videoPoster(m.image)) return m
  const match = extra.value?.media.find(v => v.image.split('?')[0] === m.image.split('?')[0])
  return match || m
}))
const time = computed(() => quote.value?.time || extra.value?.time)
watch([grid, () => props.item, () => props.publicFeed], ([el, item, enabled], _, cleanup) => {
  pending.value = false
  if (!el || !enabled || !item.media?.some(m => !m.video && videoPoster(m.image))) return
  if (extra.value && !failed.value.size) return
  failed.value.clear()
  let active = true
  pending.value = true
  const observer = new IntersectionObserver(async ([entry]) => {
    if (!entry.isIntersecting || !active) return
    observer.disconnect()
    try {
      const result = await lookup(item.id)
      if (active) extra.value = result
    } catch {
      // Keep the RSS poster and link to the original if the public lookup is unavailable.
    } finally {
      if (active) pending.value = false
    }
  })
  observer.observe(el)
  cleanup(() => { active = false; observer.disconnect() })
})
</script>
<template>
  <div
    :class="quote ? 'quote-body' : 'tweet-text'"
    :role="detail && !quote ? undefined : 'button'"
    :tabindex="detail && !quote ? undefined : 0"
    @click="open"
    @keydown.enter="open"
  >
    <div v-if="quote" class="r quote-author">
      <Portrait :author="{ name: quote.name, handle: quote.handle, avatar: quote.avatar || extra?.avatar }" :size="24" />
      <strong class="cut">{{ quote.name }}</strong>
      <span v-if="quote.verified || extra?.verified" class="verified"><I name="check" :size="12" /></span>
      <span class="cut" v-if="quote.handle">@{{ quote.handle }}</span>
      <time v-if="time" :title="new Date(time).toLocaleString()">· {{ displayTime(time, now) }}</time>
    </div>
    <template v-for="(part, i) in parts" :key="i">
      <a v-if="part.href" :href="part.href" rel="noreferrer">{{ part.label }}</a>
      <template v-else>{{ part.label }}</template>
    </template>
    <template v-if="!item.text && !media.length">{{ quote ? '在 X 查看引用' : '查看推文' }}</template>
  </div>
  <slot />
  <div v-if="media.length" class="images" ref="grid">
    <template v-for="(m, i) in media" :key="m.image || m.video">
      <video
        v-if="m.video && !failed.has(m.video)"
        :src="m.video"
        :poster="m.image || undefined"
        controls playsinline preload="none"
        aria-label="推文视频"
        @error="failed.add(m.video)"
      />
      <button
        v-else-if="m.video || videoPoster(m.image)"
        class="video-cover"
        :disabled="pending"
        @click="emit('external', item.id)"
      >
        <img v-if="m.image" :src="m.image" alt="视频封面" loading="lazy" referrerpolicy="no-referrer" />
        <span>{{ pending ? '正在加载视频…' : '在 X 播放 ↗' }}</span>
      </button>
      <button v-else title="图片预览" @click="emit('media', media, i)">
        <img :src="m.image" alt="推文配图" loading="lazy" referrerpolicy="no-referrer" />
      </button>
    </template>
  </div>
</template>
