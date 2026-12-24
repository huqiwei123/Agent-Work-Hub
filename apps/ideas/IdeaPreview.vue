<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { Bookmark, ChevronLeft, ChevronRight, Clipboard, Pencil, SquareArrowOutUpRight } from 'lucide-vue-next'
import { copyText, openLink } from '../../packages/sdk/desk'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import ImagePreview from '../../packages/ui/ImagePreview.vue'
import ZoomControls from '../../packages/ui/ZoomControls.vue'
import IdeaText from './IdeaText.vue'
import { titleOf, type Idea } from './library'

const { item, multiple } = defineProps<{ item: Idea; multiple: boolean }>()
const emit = defineEmits<{ close: []; edit: []; step: [n: number]; tag: [name: string] }>()
const photo = ref<HTMLImageElement>()
const large = ref(false)
function keydown(e: KeyboardEvent) {
  if (large.value || e.altKey || e.ctrlKey || e.metaKey) return
  if (multiple && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
    e.preventDefault()
    emit('step', e.key === 'ArrowRight' ? 1 : -1)
  }
}
onMounted(() => window.addEventListener('keydown', keydown))
onUnmounted(() => window.removeEventListener('keydown', keydown))
</script>

<template>
  <DeskDialog :title="item.title || (item.url ? titleOf(item) : item.kind + '灵感')" :width="item.image ? 890 : 680"
    preview @close="emit('close')">
    <template #head>
      <ZoomControls v-if="item.image" :photo />
      <GlassTrack v-if="multiple" actions aria-label="浏览灵感">
        <button type="button" class="icon-btn" title="上一条" @click="emit('step', -1)"><ChevronLeft /></button>
        <button type="button" class="icon-btn" title="下一条" @click="emit('step', 1)"><ChevronRight /></button>
      </GlassTrack>
    </template>
    <div v-if="item.image" class="picture">
      <img ref="photo" :src="item.image" :alt="titleOf(item)" draggable="false" />
    </div>
    <div class="stack readable">
      <button v-if="item.url" type="button" class="line accent" @click="openLink(item.url)">
        <SquareArrowOutUpRight /><span class="cut">{{ item.url }}</span>
      </button>
      <IdeaText :item @tag="emit('tag', $event)" />
      <p v-if="item.description" class="subtle">{{ item.description }}</p>
      <details v-if="item.snapshot">
        <summary class="accent">离线正文</summary>
        <p>{{ item.snapshot }}</p>
      </details>
    </div>
    <template #footer>
      <button type="button" class="icon-btn" title="收藏" :aria-pressed="item.favorite" @click="item.favorite = !item.favorite">
        <Bookmark :fill="item.favorite ? 'currentColor' : 'none'" />
      </button>
      <button type="button" class="icon-btn" title="复制" @click="copyText(item.url || item.body || item.title)"><Clipboard /></button>
      <small class="subtle grow">{{ new Date(item.created).toLocaleString('zh-CN') }}</small>
      <button v-if="item.image" type="button" class="action" title="查看大图" @click="large = true">查看大图</button>
      <button type="button" class="action solid" @click="emit('edit')"><Pencil />编辑</button>
    </template>
  </DeskDialog>
  <ImagePreview v-if="large" :src="item.image" :name="titleOf(item)" @close="large = false" />
</template>

<style scoped>
.readable { user-select: text; overflow-wrap: anywhere }
.picture { display: grid; place-items: center; flex: none; min-height: 100px; background: var(--hair); border-radius: 12px }
.picture img { max-width: 100%; max-height: 53vh; min-width: 0; user-select: none }
summary { cursor: pointer }
details p { white-space: pre-wrap; line-height: 1.95; font-size: 16px; margin-top: 14px }
</style>
