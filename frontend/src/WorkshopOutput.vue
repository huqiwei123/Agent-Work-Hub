<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { createPatch } from 'diff'
import { Monitor, RotateCw } from 'lucide-vue-next'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import type { AppInfo } from '../../packages/shared/model'
import type { Artwork, Draft, Project } from '../../packages/shared/workshop'
import { call, useHub } from './store'
import { errorText } from './agent'
import { customArt, drawArt } from './workshopArt'

const props = defineProps<{
  draft?: Draft; app?: AppInfo; original?: Project; hidden: boolean; busy: boolean; split: number
}>()
const emit = defineEmits<{ publish: [install: boolean]; regenerate: [input: string]; error: [message: string] }>()
const s = useHub()
const art = defineModel<Artwork>('art', { required: true })
const tab = ref('应用预览')
const filename = ref('main.js')
const host = ref<HTMLElement>()
const ready = ref(false), problem = ref('')
const diff = ref(true)
const cover = computed(() => {
  const images = props.app?.cardImages
  return (s.dark && (art.value.dark || images?.dark)) || art.value.light || images?.light
})
const permissionNames: Record<string, string> = { 'storage.read': '读取应用数据', 'storage.write': '保存应用数据', 'video.import': '导入本地视频', 'file.export': '通过系统保存框导出文件' }
const code = computed(() => {
  function content(p: Project) {
    if (filename.value === 'main.js') return p.js
    if (filename.value === 'styles.css') return p.css
    return JSON.stringify(p.manifest, null, 2)
  }
  const after = props.draft ? content(props.draft) : ''
  if (!props.original || !diff.value) return after
  const before = content(props.original)
  return before === after ? '文件未修改' : createPatch(filename.value, before, after)
})
const visible = computed(() => !props.hidden && tab.value === '应用预览' && !!props.draft)
function place() {
  const el = host.value
  if (!el || !visible.value) return call('workshopPlace')
  const { x, y, width, height } = el.getBoundingClientRect()
  const scale = s.appearance.zoom / 100
  return call('workshopPlace', {
    x: Math.round(x * scale), y: Math.round(y * scale),
    width: Math.round(width * scale), height: Math.round(height * scale),
  })
}
const observer = new ResizeObserver(place)
watch(host, el => {
  observer.disconnect()
  if (el) observer.observe(el)
})
watch([visible, () => props.split, () => s.appearance.zoom], place, { flush: 'post' })
const unsubscribe = window.desktop.listen(({ type, payload }) => {
  if (type !== 'previewStatus') return
  ready.value = !payload.error
  problem.value = payload.error ?? ''
})
let generation = 0
async function preview() {
  const draft = props.draft
  const seq = ++generation
  ready.value = false
  problem.value = ''
  if (!draft) return call('workshopPreview')
  try {
    await call('workshopPreview', JSON.parse(JSON.stringify(draft)), s.dark, s.appearance.reduce)
    await nextTick()
    if (seq === generation) await place()
  } catch (e) {
    if (seq === generation) problem.value = errorText(e)
  }
}
watch([() => props.draft, () => s.dark, () => s.appearance.reduce], () => {
  tab.value = '应用预览'
  void preview()
}, { immediate: true })
onUnmounted(() => {
  generation++
  observer.disconnect()
  unsubscribe()
  void call('workshopPreview')
})
async function upload(e: Event, icon: boolean) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try { Object.assign(art.value, await customArt(file, icon)) }
  catch (e) { emit('error', errorText(e)) }
}
function refresh(icon: boolean) {
  const draft = props.draft!
  const color = '#' + Math.floor(0x303030 + Math.random() * 0x9f9f9f).toString(16).padStart(6, '0')
  const images = drawArt(draft.symbol, color)
  if (icon) art.value.icon = images.icon
  else Object.assign(art.value, { light: images.light, dark: images.dark })
}
</script>

<template>
  <div class="output">
    <GlassTrack class="tabs" aria-label="应用工作区">
      <button v-for="t in ['应用预览', '应用信息', '代码']" :key="t" :aria-pressed="tab === t"
        :disabled="!draft && t !== '应用预览'" @click="tab = t">{{ t }}</button>
    </GlassTrack>
    <div v-if="!draft" class="placeholder">
      <img v-if="app" :src="app.iconImage || './code.svg'" width="70" alt="" />
      <Monitor v-else :size="48" :stroke-width="1.3" />
      <strong>{{ app?.name ?? '应用预览' }}</strong>
      <span>{{ app ? '原应用可继续使用' : '确认方案并生成后，在这里试用应用' }}</span>
    </div>
    <template v-else>
      <div v-if="tab === '应用预览'" ref="host" class="preview"></div>
      <div v-else-if="tab === '应用信息'" class="info scroll">
        <div class="sample" :style="{ backgroundImage: cover && 'url(' + cover + ')' }">
          <img :src="art.icon || app?.iconImage" width="54" alt="" />
          <h2>{{ draft.manifest.name }}</h2>
          <span>本地应用 · v{{ draft.manifest.version }}</span>
        </div>
        <div class="r choices">
          <button class="btn" @click="refresh(true)">重绘图标</button>
          <label class="btn">上传图标<input hidden type="file" accept="image/png,image/jpeg,image/webp" @change="upload($event,true)" /></label>
          <button class="btn" @click="refresh(false)">重绘背景</button>
          <label class="btn">上传背景<input hidden type="file" accept="image/png,image/jpeg,image/webp" @change="upload($event,false)" /></label>
        </div>
        <label>应用名称<input v-model.trim="draft.manifest.name" maxlength="40" /></label>
        <label>应用描述<input v-model="draft.manifest.description" maxlength="180" /></label>
        <p>版本　{{ app ? app.version + ' → ' : '' }}{{ draft.manifest.version }}</p>
        <p>权限　{{ draft.manifest.permissions.map(p => permissionNames[p] || p).join('、') || '无' }}</p>
        <p>组件　{{ draft.manifest.widget ? '中号倒计时' : '快捷入口' }}</p>
        <p>AI 助手　{{ draft.manifest.assistant ? '已接入' : '未接入' }}</p>
        <p v-if="draft.manifest.settings?.length">应用配置　{{ draft.manifest.settings.map(f => f.label).join('、') }}</p>
      </div>
      <div v-else class="source">
        <div class="r choices">
          <button v-for="f in ['main.js','styles.css','manifest.json']" :key="f" :class="{ blue: filename === f }" @click="filename = f">{{ f }}</button>
          <label v-if="original"><input type="checkbox" v-model="diff" /> 对比修改</label>
        </div>
        <pre class="scroll">{{ code }}</pre>
      </div>
      <div v-if="problem" class="danger" role="alert">{{ problem }}</div>
      <div class="r actions">
        <button v-if="tab === '应用预览'" class="btn" title="重新加载并清空预览数据" @click="preview"><RotateCw :size="15" /></button>
        <span v-if="tab === '应用预览'" class="muted">{{ ready ? '隔离预览 · 临时数据' : '等待预览就绪' }}</span>
        <span class="sp"></span>
        <button class="btn" :disabled="busy" @click="emit('regenerate', problem ? '修复预览错误：' + problem : '按当前方案重新生成应用')">{{ problem ? '修复错误' : '重新生成' }}</button>
        <button v-if="!app" class="btn" :disabled="busy || !ready" @click="emit('publish', false)">导入应用</button>
        <button class="btn primary" :disabled="busy || !ready || !draft.manifest.name" @click="emit('publish', !app || app.enabled)">
          {{ app ? '确认更新' : '导入并安装' }}
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.output { display: flex; flex-direction: column; min-height: 0; gap: 14px; padding: 14px; border-radius: 18px; border: 1px solid var(--border); background: color-mix(in srgb, var(--paper) 67%, transparent); backdrop-filter: blur(20px); font-size: 13px }
.tabs { display: flex; align-self: start; gap: 5px; padding: 3px; border-radius: 12px }
.tabs button { padding: 8px 12px; border-radius: 10px }
.tabs button[aria-pressed=true] { color: var(--blue) }
.placeholder { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; color: var(--secondary) }
.placeholder strong { font-size: 17px }
.preview, .info, .source { flex: 1; min-height: 0 }
.info { overflow: auto; padding: 12px; display: flex; flex-direction: column; gap: 15px }
.info > label { display: grid; grid-template-columns: 72px 1fr; align-items: center }
.info input:not([hidden]) { border-radius: 9px; padding: 9px; background: var(--paper) }
.sample { flex: none; padding: 20px; border-radius: 16px; background-size: cover; overflow-wrap: anywhere }
.sample h2 { margin: 8px 0; font-size: 18px }
.choices, .actions { gap: 10px; flex-wrap: wrap }
.choices label { cursor: pointer }
.source { display: flex; flex-direction: column }
.source pre { user-select: text; overflow: auto; font: 12px/1.65 ui-monospace, monospace; white-space: pre-wrap; overflow-wrap: anywhere }
.danger { max-height: 72px; overflow: auto; overflow-wrap: anywhere }
</style>
