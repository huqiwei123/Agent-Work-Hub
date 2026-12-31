<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'
import { Copy, Download, FileImage, Link, Unlink } from 'lucide-vue-next'
import QRCode from 'qrcode'
import { copyText, exportAs, fail, messageOf, pickFiles } from '../../packages/sdk/desk'
import { canvasBlob, dataUrl, imageTypes } from '../../packages/sdk/images'
import PhotoViewer from '../../packages/ui/PhotoViewer.vue'

const { qr, file: incoming } = defineProps<{ qr: boolean; file?: File }>()
const input = defineModel<string>({ required: true })
const source = shallowRef<ImageBitmap>()
const name = ref('')
const viewing = ref(false)
const width = ref(0)
const height = ref(0)
const size = ref(0)
const linked = ref(true)
const format = ref('webp')
const quality = ref(85)
const color = ref('#172236')
const level = ref<'L' | 'M' | 'Q' | 'H'>('M')
const pixels = ref(512)
const error = ref('')
const result = ref<{ url: string; blob: Blob }>()
const mime = computed(() => qr ? 'image/png' : 'image/' + format.value)
const suffix = computed(() => qr ? 'png' : format.value)
const human = (n: number) => n > 1048576 ? (n / 1048576).toFixed(2) + ' MB' : (n / 1024).toFixed(1) + ' KB'
let generation = 0
let selection = 0
async function select(file?: File) {
  if (!file) return
  const token = ++selection
  try {
    if ((!imageTypes.split(',').includes(file.type) && file.type !== 'image/bmp') || file.size > 32 * 1024 * 1024) throw Error('请选择 32 MB 以内的静态图片')
    const bitmap = await createImageBitmap(file)
    if (token !== selection) return bitmap.close()
    source.value?.close()
    source.value = bitmap
    name.value = file.name
    size.value = file.size
    width.value = bitmap.width
    height.value = bitmap.height
  } catch (e) { fail(e) }
}
function resize(horizontal: boolean) {
  if (!source.value || !linked.value) return
  const r = source.value.width / source.value.height
  if (horizontal) height.value = Math.max(1, Math.round(width.value / r))
  else width.value = Math.max(1, Math.round(height.value * r))
}
async function render(id: number) {
  try {
    const canvas = document.createElement('canvas')
    if (qr) {
      if (!input.value) return
      if (input.value.length > 7100) throw Error('内容过长，无法生成二维码')
      await QRCode.toCanvas(canvas, input.value, { width: pixels.value, margin: 4, errorCorrectionLevel: level.value, color: { dark: color.value, light: '#ffffff' } })
    } else {
      if (!source.value) return
      if (![width.value,height.value].every(n => Number.isInteger(n) && n > 0 && n <= 16000) || width.value * height.value > 32e6)
        throw Error('尺寸须为正整数，最长边不超过 16000 像素，总像素不超过 3200 万')
      canvas.width = width.value
      canvas.height = height.value
      const ctx = canvas.getContext('2d')!
      ctx.imageSmoothingQuality = 'high'
      if (format.value === 'jpeg') {
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, width.value, height.value)
      }
      ctx.drawImage(source.value, 0, 0, width.value, height.value)
    }
    const blob = await canvasBlob(canvas, mime.value, quality.value / 100)
    const url = await dataUrl(blob)
    if (generation === id) result.value = { url, blob }
  } catch (e) { if (generation === id) error.value = messageOf(e) }
}
watch([input, source, width, height, format, quality, color, level, pixels], (_,__, cleanup) => {
  const id = ++generation
  error.value = ''
  result.value = undefined
  const timer = setTimeout(() => render(id), 170)
  cleanup(() => clearTimeout(timer))
}, { immediate: true })
async function save() {
  if (!result.value) return
  await exportAs((qr ? '二维码' : name.value.replace(/\.[^.]+$/,'') + '-转换') + '.' + suffix.value,
    new Uint8Array(await result.value.blob.arrayBuffer()))
}
watch(() => incoming, file => select(file), { immediate: true })
onUnmounted(() => { selection++; source.value?.close() })
</script>

<template>
  <div class="visual" @dragover.prevent @drop.prevent="!qr && select($event.dataTransfer?.files[0])">
    <section class="tile studio stack">
      <template v-if="qr">
        <textarea v-model="input" rows="6" placeholder="输入网址或文字" aria-label="二维码内容" />
        <label class="line">前景色<span class="grow" /><input v-model="color" type="color" /></label>
        <label class="line">容错级别<span class="grow" />
          <select v-model="level"><option v-for="l in ['L','M','Q','H']" :key="l">{{ l }}</option></select>
        </label>
        <label class="line">尺寸<span class="grow" />
          <select v-model.number="pixels"><option v-for="n in [256,512,1024,2048]" :key="n" :value="n">{{ n }} px</option></select>
        </label>
      </template>
      <template v-else>
        <button class="action" @click="pickFiles(imageTypes).then(files => select(files[0]))"><FileImage />打开图片</button>
        <template v-if="source">
          <b class="cut">{{ name }}</b><small class="subtle">{{ source.width }} × {{ source.height }} · {{ human(size) }}</small>
          <div class="line">
            <label class="field grow"><span>宽度</span><input v-model.number="width" type="number" min="1" @input="resize(true)" /></label>
            <button class="icon-btn" title="锁定比例" :aria-pressed="linked" @click="linked = !linked; resize(true)"><Link v-if="linked" /><Unlink v-else /></button>
            <label class="field grow"><span>高度</span><input v-model.number="height" type="number" min="1" @input="resize(false)" /></label>
          </div>
          <label class="line">输出格式<span class="grow" /><select v-model="format"><option v-for="f in ['webp','jpeg','png']" :key="f" :value="f">{{ f.toUpperCase() }}</option></select></label>
          <label v-if="format !== 'png'" class="line">质量<input v-model.number="quality" type="range" min="1" max="100" class="grow" />{{ quality }}%</label>
        </template>
      </template>
      <div class="line wrap">
        <button class="action solid" :disabled="!result" @click="save"><Download />保存 {{ suffix.toUpperCase() }}</button>
        <button class="action" :disabled="!result" @click="result && copyText(result.url)"><Copy />Data URL</button>
      </div>
    </section>
    <section class="tile preview">
      <p v-if="error" class="warn">{{ error }}</p>
      <template v-else-if="result">
        <button type="button" title="预览图片" style="cursor:zoom-in" @click="viewing = true"><img :src="result.url" alt="处理结果" /></button>
        <small class="subtle">{{ human(result.blob.size) }}</small>
        <PhotoViewer v-if="viewing" :items="[{ src: result.url, name: name || '处理结果' }]" :start="0" @close="viewing = false" />
      </template>
      <div v-else class="blank-slate"><FileImage /><p>{{ qr ? '等待输入内容' : '拖入图片，预览处理结果' }}</p></div>
    </section>
  </div>
</template>

<style scoped>
.visual { display: grid; grid-template-columns: minmax(280px, 39%) 1fr; gap: 16px }
.preview { display: grid; place-items: center; padding: 20px; gap: 12px; min-height: 285px; align-content: center }
.preview img { max-width: 100%; max-height: 58vh; object-fit: contain }
@media (max-width: 800px) { .visual { grid-template-columns: 1fr } }
</style>
