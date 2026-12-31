<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowUpRight, Bookmark, BookOpen, Clipboard, FileCode2, ImagePlus, Link2, LoaderCircle, Maximize, ScanText, Text, X } from 'lucide-vue-next'
import { copyText, fail, notify, openLink, pickFiles, tags } from '../../packages/sdk/desk'
import { extractArticle, urlFor } from '../../packages/sdk/article'
import { imageTypes, importImage, pictureFile } from '../../packages/sdk/images'
import ImagePreview from '../../packages/ui/ImagePreview.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import MemoInput from './MemoInput.vue'
import { colors, inlineTags, linkKey, titleOf, types, type Idea, type Library } from './library'

const props = defineProps<{ item: Idea; library: Library; tagNames: string[] }>()
const emit = defineEmits<{ save: [item: Idea]; close: []; folder: []; remove: []; archive: []; duplicate: [item: Idea] }>()
const inline = computed(() => props.item.kind === '代码' ? [] : inlineTags(props.item.body))
const tagText = ref(props.item.tags.filter(t => !inline.value.includes(t)).join(' '))
const waiting = ref(false)
const reading = ref(false)
const preview = ref(false)
const cover = ref('')
watch(() => props.item.url, () => {
  props.item.snapshot = undefined
  props.item.description = undefined
  cover.value = ''
})
const editing = computed(() => props.library.items.some(i => i.id === props.item.id))
const icons = { 文字: Text, 链接: Link2, 图片: ImagePlus, 代码: FileCode2 }
const existing = computed(() => {
  const key = linkKey(props.item.url.trim())
  if (key) return props.library.items.find(i => i.id !== props.item.id && !i.deleted && linkKey(i.url) === key)
})
const suggestions = computed(() => props.tagNames.filter(t => !tags(tagText.value).includes(t) && !inline.value.includes(t)).slice(0, 7))
const valid = computed(() => {
  const item = props.item
  if (item.kind === '链接') return !!linkKey(item.url)
  if (item.kind === '图片') return !!item.image
  return !!(item.body.trim() || item.title.trim())
})
function save() {
  if (!valid.value || waiting.value) return
  const item = props.item
  item.url = item.kind === '链接' ? item.url.trim() : ''
  if (item.kind !== '链接') item.snapshot = item.description = undefined
  item.title = item.title.trim()
  item.tags = [...new Set([...tags(tagText.value), ...inline.value])]
  item.updated = Date.now()
  emit('save', item)
}
async function extract() {
  const target = props.item
  const url = target.url.trim()
  waiting.value = true
  try {
    const raw = await window.awh.builtin('source', url)
    if (target.url.trim() !== url) return
    const doc = new DOMParser().parseFromString(raw.text, 'text/html')
    const title = doc.querySelector<HTMLMetaElement>('meta[property="og:title"]')?.content || doc.title
    const description = doc.querySelector<HTMLMetaElement>('meta[name="description"], meta[property="og:description"]')?.content
    cover.value = urlFor(doc.querySelector<HTMLMetaElement>('meta[property="og:image"], meta[name="twitter:image"]')?.content || '', raw.url, true)
    if (!target.title) target.title = title.trim().slice(0, 240)
    target.description = description?.trim().slice(0, 1000)
    const article = extractArticle(doc, raw.url).map(b => b.text).filter(Boolean).join('\n\n')
    if (article) target.snapshot = article
    if (!title && !description && !article) notify('没有找到可读取的内容', true)
  } catch (e) { fail(e) } finally { waiting.value = false }
}
async function downloadCover() {
  const src = cover.value
  waiting.value = true
  try {
    const file = pictureFile(await window.awh.builtin('picture', src))
    if (src === cover.value) await picture(file)
  } catch (e) { fail(e) } finally { waiting.value = false }
}
async function picture(file?: File) {
  if (!file) return
  waiting.value = true
  try {
    const { src } = await importImage(file)
    props.item.image = src
    if (!props.item.title && props.item.kind === '图片') props.item.title = file.name.replace(/\.[^.]+$/, '')
  } catch (e) { fail(e) } finally { waiting.value = false }
}
function paste(e: ClipboardEvent) {
  const file = e.clipboardData?.files[0]
  if (!file) return
  e.preventDefault()
  picture(file)
}
</script>

<template>
  <DeskDialog :title="editing ? '编辑灵感' : '收集灵感'" :submit="editing ? '保存' : '收集'" :width="565"
    :draft="[item, tagText, waiting]" :disabled="waiting || !valid" @close="emit('close')" @submit="save">
    <template #head>
      <button type="button" class="icon-btn" title="收藏" :aria-pressed="item.favorite" @click="item.favorite = !item.favorite">
        <Bookmark :fill="item.favorite ? 'currentColor' : 'none'" />
      </button>
    </template>
    <div class="stack" @paste="paste" @dragover.prevent @drop.prevent="picture($event.dataTransfer?.files[0])"
      @keydown.ctrl.enter.prevent="save" @keydown.meta.enter.prevent="save">
      <GlassTrack v-if="!editing" class="toggle-set choices" aria-label="灵感类型">
        <button v-for="t in types" :key="t" type="button" :aria-pressed="item.kind === t" @click="item.kind = t">
          <component :is="icons[t]" />{{ t }}
        </button>
      </GlassTrack>
      <div v-if="item.kind === '链接'" class="stack tight">
        <div class="line">
          <input v-model="item.url" class="grow" type="url" required autofocus placeholder="粘贴网页链接" aria-label="网页链接" />
          <button type="button" class="action" :disabled="!linkKey(item.url).startsWith('https:') || waiting" @click="extract">
            <LoaderCircle v-if="waiting" /><ScanText v-else />提取网页
          </button>
          <button v-if="linkKey(item.url)" type="button" class="icon-btn" title="打开网页" @click="openLink(item.url)"><ArrowUpRight /></button>
        </div>
        <small v-if="item.url && !linkKey(item.url)" class="warn">请填写完整的 HTTP 或 HTTPS 地址</small>
        <small v-else-if="linkKey(item.url).startsWith('http:')" class="subtle">仅 HTTPS 网页可提取正文</small>
        <p v-if="item.description" class="subtle description">{{ item.description }}</p>
        <div v-if="item.snapshot || (cover && !item.image)" class="line wrap">
          <button v-if="item.snapshot" type="button" class="line accent" @click="reading = true"><BookOpen />离线正文</button>
          <button v-if="cover && !item.image" type="button" class="line accent" :title="cover" :disabled="waiting" @click="downloadCover"><ImagePlus />获取封面</button>
        </div>
        <button v-if="existing" type="button" class="accent cut" @click="emit('duplicate', existing)">
          已收集过这个链接，打开「{{ titleOf(existing) }}」
        </button>
      </div>
      <div v-if="item.kind === '图片' || item.image" class="cover">
        <button type="button" :disabled="waiting" class="choose" @click="pickFiles(imageTypes).then(files => picture(files[0]))">
          <img v-if="item.image" :src="item.image" alt="灵感图片" />
          <template v-else><ImagePlus />点击选择或拖入图片</template>
        </button>
        <button v-if="item.image" type="button" class="icon-btn enlarge" title="查看大图" @click="preview = true"><Maximize /></button>
        <button v-if="item.image" type="button" class="icon-btn" title="移除图片" @click="item.image = ''"><X /></button>
      </div>
      <input v-model="item.title" aria-label="标题" placeholder="标题" :autofocus="item.kind !== '链接'" maxlength="240" />
      <textarea v-if="item.kind === '代码'" v-model="item.body" class="mono" rows="6" placeholder="粘贴代码片段" aria-label="内容" />
      <MemoInput v-else v-model="item.body" :tags="tagNames" />
      <div class="line wrap">
        <select v-model="item.folder" class="grow" aria-label="收藏夹">
          <option value="">无收藏夹</option>
          <option v-for="f in library.folders" :key="f.id" :value="f.id">{{ f.name }}</option>
        </select>
        <button type="button" class="action" @click="emit('folder')">新建收藏夹</button>
        <div class="swatches line">
          <button v-for="(c, i) in colors" :key="c" type="button" :aria-label="'卡片颜色 ' + (i + 1)"
            :class="{ chosen: item.color === c }" :style="{ background: c }" @click="item.color = c" />
        </div>
      </div>
      <input v-model="tagText" aria-label="标签" placeholder="添加其他标签，用空格分隔" />
      <div v-if="suggestions.length" class="line wrap tight">
        <button v-for="t in suggestions" :key="t" type="button" class="lozenge" @click="tagText += ' ' + t"># {{ t }}</button>
      </div>
    </div>
    <template #footer>
      <button v-if="!item.image && item.kind !== '图片'" type="button" class="icon-btn" title="添加图片"
        @click="pickFiles(imageTypes).then(files => picture(files[0]))"><ImagePlus /></button>
      <button type="button" class="icon-btn" title="复制内容" @click="copyText(item.url || item.body || item.title)"><Clipboard /></button>
      <button v-if="editing" type="button" class="icon-btn warn" title="移至最近删除" @click="emit('remove')"><X /></button>
      <button v-if="editing" type="button" class="subtle" @click="emit('archive')">{{ item.archived ? '取消归档' : '归档' }}</button>
    </template>
  </DeskDialog>
  <DeskDialog v-if="reading" :title="titleOf(item)" :width="758" @close="reading = false">
    <p class="snapshot">{{ item.snapshot }}</p>
    <template #footer>
      <button type="button" class="warn" @click="item.snapshot = undefined; reading = false">移除离线正文</button>
      <span class="grow" />
      <button type="button" class="action" @click="copyText(item.snapshot!)"><Clipboard />复制正文</button>
    </template>
  </DeskDialog>
  <ImagePreview v-if="preview" :items="[{ src: item.image, name: titleOf(item) }]" :start="0" @close="preview = false" />
</template>

<style scoped>
.choices button { flex: 1 }
.description { font-size: 13px; max-height: 6em; overflow: auto; overflow-wrap: anywhere }
.cover { position: relative; background: var(--tint); border-radius: 12px }
.cover .icon-btn { position: absolute; top: 6px; right: 6px; background: var(--paper) }
.cover .enlarge { right: 44px }
.snapshot { padding: 12px 14px; font-size: 16px; line-height: 1.92; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text }
.choose { width: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 122px; gap: 8px; color: var(--blue) }
.choose img { width: 100%; max-height: 36vh; border-radius: 12px; object-fit: contain }
.swatches { padding: 5px }
.swatches button { width: 16px; height: 16px; border-radius: 50% }
.chosen { outline: 2px solid var(--ink); outline-offset: 2px }
</style>
