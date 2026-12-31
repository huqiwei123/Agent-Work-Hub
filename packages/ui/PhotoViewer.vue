<script lang="ts">
export type PreviewImage = { src: string; name: string; video?: string; load?: () => Promise<string> }

export async function copyPicture(photo: HTMLImageElement) {
  const canvas = document.createElement('canvas')
  canvas.width = photo.naturalWidth
  canvas.height = photo.naturalHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error()
  ctx.drawImage(photo, 0, 0)
  const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve))
  if (!png) throw Error()
  if (window.awh) return window.awh.builtin('copyPicture', new Uint8Array(await png.arrayBuffer()))
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
}
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Copy, Expand, MoveHorizontal, MoveVertical, RefreshCw, RotateCcw, RotateCw, X, ZoomIn, ZoomOut } from 'lucide-vue-next'

const props = defineProps<{ items: PreviewImage[]; start: number }>()
const emit = defineEmits<{ close: [] }>()
const index = ref(props.start)
const item = computed(() => props.items[index.value])
const source = ref('')
const cors = ref(false)
const dialog = ref<HTMLDialogElement>()
const image = ref<HTMLImageElement>()
const strip = ref<HTMLElement>()
const full = ref(false)
const ready = ref(false)
const failed = ref(false)
const x = ref(0), y = ref(0), scale = ref(1), angle = ref(0)
const flipX = ref(1), flipY = ref(1), invert = ref(false)
const transform = computed(() => `translate(${x.value}px, ${y.value}px) scale(${scale.value * flipX.value}, ${scale.value * flipY.value}) rotate(${angle.value}deg)`)
let drag: { id: number; left: number; top: number } | undefined
const message = ref('')
let timer: ReturnType<typeof setTimeout>
function tip(text: string) {
  clearTimeout(timer)
  message.value = text
  timer = setTimeout(() => { message.value = '' }, 1100)
}
function fit() {
  const el = image.value
  if (!el?.naturalWidth || !el.naturalHeight) return
  const sideways = angle.value % 180 !== 0
  const w = sideways ? el.naturalHeight : el.naturalWidth
  const h = sideways ? el.naturalWidth : el.naturalHeight
  // Reserve equal room above and below so the toolbar never covers a fitted image.
  const bottom = innerWidth <= 780 ? 50 : Math.min(90, Math.max(20, innerHeight * .055))
  const padding = full.value ? 0 : Math.min(innerHeight * .65, 2 * (bottom + 68))
  scale.value = Math.min((innerWidth - (full.value ? 0 : 40)) / w, (innerHeight - padding) / h, full.value ? Infinity : 1)
  x.value = y.value = 0
}
function reset() {
  angle.value = 0
  flipX.value = flipY.value = 1
  invert.value = false
  fit()
}
function toggleFull() {
  full.value = !full.value
  fit()
}
function zoom(factor: number, e?: WheelEvent) {
  const next = Math.max(.01, Math.min(32, scale.value * factor))
  const change = 1 - next / scale.value
  x.value += ((e ? e.clientX - innerWidth / 2 : 0) - x.value) * change
  y.value += ((e ? e.clientY - innerHeight / 2 : 0) - y.value) * change
  scale.value = next
  tip(Math.round(next * 100) + '%')
}
function actual() {
  x.value = y.value = 0
  scale.value = 1
  tip('100%')
}
function grab(e: PointerEvent) {
  if (!e.isPrimary || e.button !== 0) return
  image.value!.setPointerCapture(e.pointerId)
  drag = { id: e.pointerId, left: e.clientX - x.value, top: e.clientY - y.value }
}
function move(e: PointerEvent) {
  if (drag?.id !== e.pointerId) return
  x.value = e.clientX - drag.left
  y.value = e.clientY - drag.top
}
function choose(i: number) {
  if (i === index.value || !props.items.length) return
  index.value = (i + props.items.length) % props.items.length
}
watch([index, () => item.value?.src], async (_, __, cleanup) => {
  if (!item.value) return dialog.value?.close()
  drag = undefined
  ready.value = failed.value = false
  message.value = ''
  source.value = item.value.src
  cors.value = source.value.startsWith('https://pbs.twimg.com/')
  nextTick(reveal)
  if (!source.value && item.value.load) {
    let stale = false
    cleanup(() => { stale = true })
    try {
      const src = await item.value.load()
      if (!stale) source.value = src
    } catch {
      if (!stale) failed.value = true
    }
  }
}, { immediate: true })
function reveal() {
  strip.value?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
function stopDrag() { drag = undefined }
function imageError() {
  // A CDN can allow display but refuse canvas access for copying.
  if (cors.value) cors.value = false
  else failed.value = true
}
function scrollStrip(event: WheelEvent) {
  if (strip.value) strip.value.scrollLeft += event.deltaY || event.deltaX
}
function exit() {
  if (full.value) toggleFull()
  else dialog.value?.close()
}
async function copy() {
  if (!ready.value || !image.value) return
  try {
    await copyPicture(image.value)
    tip('已复制图片')
  } catch { tip('无法复制图片') }
}
function keyboard(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault()
    if (!e.repeat) exit()
    return
  }
  if (e.ctrlKey || e.metaKey) {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') choose(index.value + (e.key === 'ArrowLeft' ? -1 : 1))
    else if (e.key.toLowerCase() === 'c') void copy()
    else return
  } else if (e.altKey || e.shiftKey && e.key !== '+') return
  else if (item.value?.video) return
  else switch (e.key) {
    case 'ArrowUp': y.value -= 10; break
    case 'ArrowDown': y.value += 10; break
    case 'ArrowLeft': x.value -= 10; break
    case 'ArrowRight': x.value += 10; break
    case '+': case '=': zoom(1.1); break
    case '-': zoom(1 / 1.1); break
    case '0': reset(); break
    case '1': actual(); break
    case 'f': toggleFull(); break
    default: return
  }
  e.preventDefault()
}
onMounted(() => {
  dialog.value!.showModal()
  reveal()
  window.addEventListener('resize', fit)
})
onBeforeUnmount(() => {
  clearTimeout(timer)
  window.removeEventListener('resize', fit)
  dialog.value?.close()
})
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="photo-preview" aria-label="图片预览" closedby="closerequest" data-awh-preview="true" data-awh-gallery
      @keydown.stop="keyboard" @keyup.stop @cancel.prevent="exit" @close="emit('close')" @click.self="exit">
      <template v-if="item">
        <div class="stage" @click.self="exit" @wheel.prevent="ready && zoom($event.deltaY < 0 ? 1.1 : 1 / 1.1, $event)">
          <video v-if="item.video" :key="index" :src="item.video" :poster="item.src" controls autoplay />
          <span v-else-if="failed" role="alert">图片加载失败</span>
          <span v-else-if="!source" role="status">正在加载图片…</span>
          <img v-else :key="index + ':' + cors" ref="image" :crossorigin="cors ? 'anonymous' : undefined"
            referrerpolicy="no-referrer" :src="source" :alt="item.name" draggable="false"
            :style="{ transform, filter: invert ? 'invert(1)' : '', visibility: ready ? 'visible' : 'hidden' }"
            @load="ready = true; reset()" @error="imageError" @dblclick="toggleFull"
            @pointerdown="grab" @pointermove="move" @lostpointercapture="stopDrag" />
        </div>
        <template v-if="!full">
          <div class="caption" :title="item.name">{{ item.name }}</div>
          <div class="corner">
            <slot v-if="ready && image" name="extra" :image="image" :item="{ ...item, src: source }" />
            <button title="关闭预览" aria-label="关闭图片预览" autofocus @click="exit"><X /></button>
          </div>
          <div class="picture-bar">
            <span aria-live="polite">[{{ index + 1 }}/{{ items.length }}]</span>
            <div v-if="ready" class="picture-actions" role="group" aria-label="图片工具">
              <button title="原始大小 (1:1)" @click="actual">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="8"/><path d="m16 16 6 6"/>
                  <text x="10" y="12.6" font-size="7.5" fill="currentColor" stroke="none" text-anchor="middle">1:1</text></svg>
              </button>
              <button title="放大" @click="zoom(1.1)"><ZoomIn /></button>
              <button title="缩小" @click="zoom(1 / 1.1)"><ZoomOut /></button>
              <button title="全屏" @click="toggleFull"><Expand /></button>
              <button title="重置" @click="reset"><RefreshCw /></button>
              <button title="向左旋转" @click="angle -= 90"><RotateCcw /></button>
              <button title="向右旋转" @click="angle += 90"><RotateCw /></button>
              <button title="水平翻转" @click="flipX *= -1"><MoveHorizontal /></button>
              <button title="垂直翻转" @click="flipY *= -1"><MoveVertical /></button>
              <button title="反色" :aria-pressed="invert" @click="invert = !invert">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2C10 6 4 10 4 14a8 8 0 0 0 16 0c0-4-6-8-8-12Z"/><path fill="currentColor" d="M12 2v20a8 8 0 0 1-8-8c0-4 6-8 8-12Z"/></svg>
              </button>
              <button title="复制图片" aria-label="复制图片" @click="copy"><Copy /></button>
            </div>
          </div>
          <div v-if="items.length > 1" ref="strip" class="film" role="group" aria-label="切换图片" @wheel.prevent="scrollStrip">
            <button v-for="(entry, i) in items" :key="i" :aria-current="i === index" :aria-label="'第 ' + (i + 1) + ' 张'" :title="entry.name"
              @click="choose(i)">
              <slot name="thumbnail" :index="i">
                <img v-if="entry.src || i === index && source" loading="lazy" referrerpolicy="no-referrer" :src="entry.src || source" alt="" draggable="false" />
                <span v-else>{{ i + 1 }}</span>
              </slot>
            </button>
          </div>
        </template>
        <div v-if="message" role="status" class="tip">{{ message }}</div>
      </template>
    </dialog>
  </Teleport>
</template>

<style scoped>
dialog.photo-preview:modal {
  position: fixed; inset: 0; display: block; margin: 0; padding: 0; border: none; border-radius: 0;
  width: 100vw; max-width: none; height: 100vh; max-height: none; overflow: hidden;
  background: #000e; color: white; color-scheme: dark; font: 13px/1.4 system-ui, sans-serif;
  box-shadow: none; outline: none; user-select: none; -webkit-app-region: no-drag; overscroll-behavior: contain;
}
.photo-preview::backdrop { background: #0009; backdrop-filter: none }
.stage { position: absolute; inset: 0; display: grid; grid-template: 100% / 100%; place-items: center; overflow: hidden }
.stage img { max-width: none; max-height: none; width: auto; height: auto; cursor: grab; touch-action: none; border-radius: 0 }
.stage img:active { cursor: grabbing }
.stage video { max-width: 100%; max-height: 75vh }
.caption, .picture-bar, .tip { position: absolute; left: 50%; transform: translateX(-50%); text-align: center; text-shadow: 0 1px 4px #000 }
.caption { top: 18px; color: #ffffff85; max-width: 70%; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; pointer-events: none }
.corner { position: absolute; top: 8px; right: 8px; display: flex; color: #ffffff85 }
.photo-preview button, .corner :slotted(button) {
  display: grid; place-items: center; padding: 0; width: 35px; height: 35px; min-width: 0; border: none; border-radius: 6px;
  background: transparent; color: inherit; cursor: pointer;
}
.photo-preview button:hover, .corner :slotted(button:hover) { background: #ffffff26; color: white }
.photo-preview button:focus-visible { outline: 2px solid #87c9ff; outline-offset: -2px }
.photo-preview svg, .corner :deep(svg) { width: 23px; height: 23px; filter: drop-shadow(0 1px 2px #000) }
.corner :deep(svg) { width: 16px; height: 16px }
.picture-bar { bottom: clamp(20px, 5.5vh, 90px); color: #ffffffde; font-variant-numeric: tabular-nums }
.picture-actions { display: flex; margin-top: 2px; max-width: 98vw }
.picture-actions button { width: min(35px, 8.8vw) }
.film { display: flex; position: absolute; gap: 4px; bottom: 6px; left: 1.6vw; max-width: calc(48vw - 205px); overflow-x: auto; scrollbar-width: none }
.film button { flex: 0 0 48px; height: 56px; border-radius: 2px; opacity: .48; overflow: hidden }
.film img { width: 100%; height: 100%; object-fit: cover }
.film button[aria-current=true] { opacity: 1; box-shadow: inset 0 0 0 2px #fff; padding: 2px }
.film button:hover { opacity: 1 }
.tip { top: 45%; background: #101010ca; padding: 6px 12px; border-radius: 8px; pointer-events: none }
@media (max-width: 780px) {
  .film { max-width: 96vw }
  .film button { height: 40px; flex-basis: 36px }
  .picture-bar { bottom: 50px }
}
</style>
