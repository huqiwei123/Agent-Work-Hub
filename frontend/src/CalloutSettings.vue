<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { Plus, Upload } from 'lucide-vue-next'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { calloutList, calloutStyle, customCallout, presets, sceneImage, validName, type CalloutStyle } from '../../apps/notebook/callouts'
import { readPhoto } from '../../apps/notebook/art'
import '../../apps/notebook/callout.css'
import { useHub } from './store'

const s = useHub()
const busy = defineModel<boolean>('busy', { required: true })
const items = computed(() => calloutList(s.notebookCallouts))
const panel = ref<HTMLElement>()
const file = ref<HTMLInputElement>()
const draft = ref<CalloutStyle>()
const editing = ref(false)
const scenes = ref(false)
const gallery = presets.filter(item => sceneImage(item.name))
const preset = computed(() => presets.find(c => c.name === draft.value?.name))
const name = computed(() => draft.value?.name.trim() ?? '')
const error = computed(() => {
  if (!name.value) return ''
  if (!validName(name.value)) return '名称最多 32 个字符，不能包含斜杠或圆括号。'
  if (!editing.value && items.value.some(c => c.name.toLowerCase() === name.value.toLowerCase())) return '已有同名提示块。'
  return ''
})
function edit(item?: CalloutStyle) {
  editing.value = !!item
  scenes.value = !!item?.image?.startsWith('scene:')
  draft.value = item ? { name: item.name, color: item.color, image: item.image } : { name: '', color: customCallout.color }
  nextTick(() => {
    panel.value?.scrollIntoView({ block: 'start' })
    if (!item) panel.value?.querySelector<HTMLInputElement>('input[type=text]')?.focus()
  })
}
async function upload() {
  const image = file.value?.files?.[0]
  if (!image || !draft.value) return
  busy.value = true
  try { draft.value.image = await readPhoto(image) }
  catch { s.fail('无法读取这张图片') }
  finally { busy.value = false; file.value!.value = '' }
}
async function save(reset = false) {
  if (!draft.value || error.value || !name.value) return
  const styles = s.notebookCallouts.filter(c => c.name !== name.value)
  if (!reset) styles.push({ ...draft.value, name: name.value })
  busy.value = true
  try {
    await s.saveSettings({ notebookCallouts: styles })
    s.notebookCallouts = styles
    draft.value = undefined
  } catch (e) { s.fail(e) } finally { busy.value = false }
}
</script>

<template>
  <div ref="panel" class="callout-settings" role="region" aria-label="Callout 提示块">
    <div class="flex">
      <div class="sp">
        <h2>Callout 提示块</h2>
        <small>在正文输入 <code>/quote(</code> 选择样式，或输入 <code>/quote(Abstract)</code> 直接插入。</small>
      </div>
      <button v-if="!draft" class="btn" @click="edit()"><Plus :size="16" />新增提示块</button>
    </div>
    <div v-if="!draft" class="callout-grid">
      <button v-for="item in items" :key="item.name" class="note-callout" :style="calloutStyle(item)"
        :title="'/quote(' + item.name + ')'" @click="edit(item)">
        <span class="callout-title"><component :is="item.icon" :size="17" /><span class="cut">{{ item.name }}</span></span>
        <span class="caption">{{ item.label }}</span>
      </button>
    </div>
    <template v-else>
      <div class="note-callout" :style="calloutStyle(draft)">
        <div class="callout-title"><component :is="preset?.icon ?? customCallout.icon" :size="18" />{{ name || '新提示块' }}</div>
        <div class="example">山风拂过湖面，远处的灯一盏盏亮了起来。</div>
      </div>
      <label v-if="!editing">名称
        <input v-model="draft.name" type="text" placeholder="例如，灵感" maxlength="32" @keydown.enter.prevent="save()" />
      </label>
      <div v-if="error" role="alert">{{ error }}</div>
      <div class="flex colors">
        背景颜色
        <button v-for="c in ['#329bab','#4d83d2','#8662d3','#ce5086','#dc4c49','#db7922','#29965e']" :key="c"
          :style="{ background: c }" :aria-pressed="draft.color === c" :aria-label="c" @click="draft.color = c" />
        <input v-model="draft.color" type="color" aria-label="自定义背景颜色" title="自定义背景颜色" />
      </div>
      <div class="flex">
        <GlassTrack class="segments" aria-label="背景图片">
          <button :aria-pressed="!scenes" @click="scenes = false">简约线稿</button>
          <button :aria-pressed="scenes" @click="scenes = true">场景插画</button>
        </GlassTrack>
        <span class="sp"></span>
        <button class="plain" :class="{ blue: !draft.image }" @click="draft.image = undefined">纯色</button>
        <input ref="file" hidden type="file" accept="image/jpeg,image/png,image/webp" aria-label="上传提示块背景" @change="upload" />
        <button class="btn" @click="file?.click()"><Upload :size="15" />上传图片</button>
      </div>
      <div v-if="scenes" class="background-grid scenes">
        <button v-for="item in gallery" :key="item.name" :title="item.name + ' · ' + item.label"
          :aria-pressed="draft.image === 'scene:' + item.name" @click="draft.image = 'scene:' + item.name">
          <img :src="sceneImage(item.name)" :alt="item.name" />
        </button>
      </div>
      <div v-else class="background-grid">
        <button v-for="item in presets" :key="item.name" class="note-callout" :style="calloutStyle(item)"
          :aria-pressed="draft.image === item.image" :title="item.name + ' · ' + item.label" @click="draft.image = item.image" />
      </div>
      <div class="flex">
        <button v-if="editing" class="plain" @click="save(true)">{{ preset ? '恢复预设' : '删除样式' }}</button>
        <span class="sp"></span>
        <button class="btn" @click="draft = undefined">取消</button>
        <button class="btn primary" :disabled="!name || !!error" @click="save()">保存提示块</button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.callout-settings { display: grid; gap: 15px; margin: 22px 0; scroll-margin-top: 6px }
.callout-settings h2 { margin: 0 0 5px }
.callout-settings code { padding: 1px 4px; border-radius: 4px; background: var(--bar) }
.callout-grid { display: grid; gap: 10px; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)) }
.callout-grid button { padding: 12px 14px; text-align: left }
.callout-grid button::before { background-size: auto 76%; mask-image: linear-gradient(to right, transparent 44%, #000 76%) }
.callout-grid button:hover { box-shadow: inset 0 0 0 1px var(--callout-color) }
.caption { display: block; margin: 5px 0 0 24px; font-size: 12px }
.callout-title { overflow-wrap: anywhere; font-size: 15px }
.example { margin-top: 12px }
.colors { flex-wrap: wrap }
.colors button { width: 22px; height: 22px; border-radius: 50% }
.colors input[type=color] { width: 32px; height: 28px; padding: 2px 4px; cursor: pointer }
.background-grid { display: grid; gap: 7px; grid-template-columns: repeat(7, minmax(0, 1fr)) }
.background-grid.scenes { grid-template-columns: repeat(6, minmax(0, 1fr)) }
.background-grid button { border-radius: 7px; height: 46px; padding: 0 }
.background-grid img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: 85% center; border-radius: inherit }
.background-grid button::before { background-position: calc(50% - 12px) center; opacity: .9 }
@media (max-height: 740px) {
  .callout-settings { gap: 11px }
  .background-grid button { height: 38px }
}
:is(.colors, .background-grid) [aria-pressed=true] { outline: 2px solid var(--blue); outline-offset: 2px }
[role=alert] { color: light-dark(#ba3232, #ff9898) }
</style>
