<script setup lang="ts">
import { computed, ref } from 'vue'
import { Copy, ImageIcon } from 'lucide-vue-next'
import { call, useHub } from './store'
import { errorText } from './agent'

const props = defineProps<{ src: string; index: number }>()
defineEmits<{ load: [] }>()
const hub = useHub()
const image = ref<HTMLImageElement>()
const loaded = ref('')
const busy = ref(false)
const zoom = ref(false)
const error = ref('')
const host = computed(() => {
  try { return props.src.startsWith('https://') ? new URL(props.src).hostname : '' }
  catch { return '' }
})
// Saved conversations may come from sync. Never point an img at an arbitrary URL.
const source = computed(() => loaded.value || (/^data:image\/(?:png|jpeg|webp);base64,/.test(props.src) ? props.src : ''))
async function loadRemote() {
  busy.value = true
  error.value = ''
  try { loaded.value = await call('readChatImage', props.src) }
  catch (e) { error.value = errorText(e) }
  finally { busy.value = false }
}
async function copy() {
  const photo = image.value
  if (!photo) return
  try {
    const canvas = document.createElement('canvas')
    canvas.width = photo.naturalWidth
    canvas.height = photo.naturalHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error()
    ctx.drawImage(photo, 0, 0)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve))
    if (!blob) throw Error()
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    hub.toast('已复制图片')
  } catch { hub.toast('无法复制图片') }
}
</script>
<template>
  <figure class="chat-picture">
    <template v-if="source && !error">
      <div class="scroll">
        <button type="button" :aria-label="zoom ? '还原图片' : '放大图片'" :aria-pressed="zoom" @click="zoom = !zoom">
          <img ref="image" :src="source" :alt="'模型返回的图片 ' + (index + 1)" loading="lazy"
            @load="$emit('load')" @error="error = '图片无法显示'" />
        </button>
      </div>
      <button class="copy-picture" type="button" title="复制图片" aria-label="复制图片" @click="copy"><Copy :size="16" /></button>
    </template>
    <button v-else-if="host" class="btn r" type="button" :disabled="busy" @click="loadRemote">
      <ImageIcon :size="16" />{{ busy ? '正在加载…' : '加载图片 · ' + host }}
    </button>
    <small v-if="error || (!source && !host)" role="alert">{{ error || '图片格式不受支持' }}</small>
  </figure>
</template>
<style scoped>
.chat-picture { margin: 10px 0; position: relative; width: fit-content; max-width: min(100%, 600px); }
.scroll { max-height: 55vh; overflow: auto; border-radius: 12px; }
.scroll button { display: block; max-width: 100%; cursor: zoom-in; }
img { display: block; max-width: 100%; max-height: 54vh; object-fit: contain; }
.scroll button[aria-pressed=true] { cursor: zoom-out; max-width: none; width: max-content; min-width: 150%; }
button[aria-pressed=true] img { max-height: none; width: 100%; }
.chat-picture .copy-picture {
  position: absolute;
  top: 8px;
  right: 8px;
  width: 32px;
  height: 32px;
  color: white;
  background: #17202cbf;
  border-radius: 8px;
  display: grid;
  place-items: center;
}
.btn { max-width: 100%; gap: 6px; white-space: normal; overflow-wrap: anywhere; }
small { display: block; color: var(--muted); }
</style>
