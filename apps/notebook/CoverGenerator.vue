<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, shallowRef, watchEffect, watchPostEffect } from 'vue'
import { ArrowRight, ChevronLeft, ChevronRight, CodeXml, Image as ImageIcon, LoaderCircle, Minus, Sparkles, X } from 'lucide-vue-next'
import { noImageCapability } from '../../packages/shared/notebookAI'
import { label, type Note } from './book'
import { coverBrief, coverPreview, coverRequest, type CoverMode } from './coverArt'
import { renderCoverCode } from './coverCode'
import {
  coverAppearance, coverCompositions, coverGroups, coverMoods, coverPalettes, coverRichness, coverTechniques,
  defaultCoverOptions, type CoverStyle,
} from './coverStyles'

const samples = import.meta.glob<string>('./cover-samples/*.webp', { eager: true, query: '?no-inline', import: 'default' })
// The notebook's local resource handler only serves lowercase alphabetic WebP names.
const sampleUrl = (item: CoverStyle) => samples[`./cover-samples/sample${item.sample}.webp`]

const props = defineProps<{
  note: Note
  encrypted: boolean
  minimized: boolean
  apply: (note: Note, image: string) => Promise<void>
}>()
export type CoverProgress = {
  status: '生成中' | '已完成' | '生成失败'
  style: string
  mode: CoverMode
  thumbnail: string
}
const emit = defineEmits<{ close: []; minimize: []; progress: [progress: CoverProgress] }>()
const panel = ref<HTMLDialogElement>()
const group = shallowRef(coverGroups[0])
const style = shallowRef<CoverStyle>()
const mode = ref<CoverMode>('model')
const options = reactive({ ...defaultCoverOptions })
const appearance = computed(() => style.value && coverAppearance(style.value, options))
const advanced = computed(() =>
  [options.composition, options.palette, options.technique, options.mood].filter(Boolean).join(' · '))
const source = ref(coverBrief(props.note))
const image = ref('')
const pending = ref('')
const saving = ref(false)
const error = ref('')
watchEffect(() => {
  if (!style.value || !(pending.value || image.value || error.value)) return
  emit('progress', {
    status: pending.value ? '生成中' : image.value ? '已完成' : '生成失败',
    style: style.value.name, mode: mode.value, thumbnail: image.value || sampleUrl(style.value),
  })
})
watchPostEffect(() => panel.value?.showModal())
function setMode(value: CoverMode) {
  if (pending.value || mode.value === value) return
  mode.value = value
  error.value = ''
}
async function choose(value?: CoverStyle) {
  if (pending.value || saving.value) return
  style.value = value
  error.value = image.value = ''
  await nextTick()
  panel.value?.querySelector<HTMLElement>(value ? '.change-style' : '.style-groups [aria-pressed=true]')?.focus()
}
function cancel() {
  if (pending.value) void window.awh.builtin('notebookAI', { cancel: pending.value }).catch(() => {})
  pending.value = ''
}
onBeforeUnmount(cancel)

async function generate() {
  const selected = style.value
  if (!selected || pending.value || !source.value.trim() || props.note.readOnly) return
  const choices = { ...options }
  const method = mode.value
  const id = pending.value = crypto.randomUUID()
  error.value = ''
  try {
    const raw = await window.awh.builtin('notebookAI', { id, ...coverRequest(source.value.trim(), selected, choices, method) })
    if (pending.value !== id) return
    const preview = method === 'code'
      ? await renderCoverCode(raw, coverAppearance(selected, choices).palette[0])
      : await coverPreview(raw)
    if (pending.value === id) image.value = preview
  } catch (e) {
    if (pending.value === id) error.value = (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
  } finally {
    if (pending.value === id) pending.value = ''
  }
}
async function apply() {
  if (saving.value || !image.value) return
  saving.value = true
  try {
    await props.apply(props.note, image.value)
    emit('close')
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <dialog v-if="!minimized" ref="panel" class="cover-generator" aria-label="AI 封面与背景" @cancel.prevent="!saving && emit('close')">
    <div class="r cover-heading">
      <h3 class="r sp" tabindex="-1" autofocus><Sparkles class="blue" :size="20" />AI 封面与背景</h3>
      <div v-if="!image" class="mode-switch" role="group" aria-label="生图方式">
        <button :aria-pressed="mode === 'model'" :disabled="!!pending" @click="setMode('model')">
          <ImageIcon :size="15" />模型生图
        </button>
        <button :aria-pressed="mode === 'code'" :disabled="!!pending" @click="setMode('code')">
          <CodeXml :size="16" />代码生图
        </button>
      </div>
      <button v-if="image || error" class="square" aria-label="最小化" title="最小化" :disabled="saving" @click="emit('minimize')"><Minus :size="17" /></button>
      <button class="square" aria-label="关闭" :disabled="saving" @click="emit('close')"><X :size="17" /></button>
    </div>
    <div v-if="!style" class="style-picker">
      <div class="style-groups" role="group" aria-label="风格分类">
        <button v-for="item in coverGroups" :key="item.name" :aria-pressed="item === group"
          @click="group = item">{{ item.name }}</button>
      </div>
      <div class="style-grid" role="group" aria-label="选择封面风格">
        <button v-for="item in group.styles" :key="item.name" :title="item.prompt" @click="choose(item)">
          <img :src="sampleUrl(item)" alt="" draggable="false" />
          <span>{{ item.name }}<ArrowRight :size="15" aria-hidden="true" /></span>
        </button>
      </div>
    </div>
    <template v-else>
    <div class="r chosen-style">
      <button class="r change-style" :disabled="!!pending || saving" @click="choose()">
        <ChevronLeft :size="15" />更换风格
      </button>
      <strong>{{ style.name }}</strong>
      <span v-if="image" class="preview-level">· {{ mode === 'code' ? '代码生图' : '模型生图' }} · {{ options.richness }}{{ advanced && ' · ' + advanced }}</span>
      <span class="sp"></span>
      <i v-for="color in appearance?.palette" :key="color" class="pigment" :style="{ backgroundColor: color }"></i>
    </div>
    <template v-if="!image">
      <div class="style-prompt">
        <img :src="sampleUrl(style)" alt="" draggable="false" />
        <p>{{ appearance?.prompt }}</p>
      </div>
      <div class="richness" role="group" aria-label="画面丰富度">
        <span>画面丰富度</span>
        <button v-for="(level, name) in coverRichness" :key="name" :aria-pressed="options.richness === name"
          :disabled="!!pending" :title="level.prompt" @click="options.richness = name; error = ''">
          {{ name }}
          <small aria-hidden="true">{{ level.hint }}</small>
        </button>
      </div>
      <details class="advanced-art">
        <summary><ChevronRight :size="15" />更多选项<small class="cut">{{ advanced || '构图、配色、绘制技法、色彩强度' }}</small></summary>
        <div>
          <label>构图
            <select v-model="options.composition" :disabled="!!pending">
              <option value="">自动构图</option>
              <option v-for="(prompt, name) in coverCompositions" :key="name" :title="prompt">{{ name }}</option>
            </select>
          </label>
          <label>配色
            <select v-model="options.palette" :disabled="!!pending">
              <option value="">跟随画风</option>
              <option v-for="(_, name) in coverPalettes" :key="name">{{ name }}</option>
            </select>
          </label>
          <label>绘制技法
            <select v-model="options.technique" :disabled="!!pending">
              <option value="">跟随画风</option>
              <option v-for="(item, name) in coverTechniques" :key="name" :title="item.prompt">{{ name }}</option>
            </select>
          </label>
          <label>色彩强度
            <select v-model="options.mood" :disabled="!!pending">
              <option value="">随丰富度（{{ coverRichness[options.richness].mood }}）</option>
              <option v-for="(item, name) in coverMoods" :key="name" :title="item.prompt">{{ name }}</option>
            </select>
          </label>
        </div>
      </details>
      <p v-if="mode === 'code'">默认模型根据所选画风、绘制选项和下方摘录编写 SVG，笔记本在本机绘制。仅需模型支持文本输出。</p>
      <p v-else>点击生成后，所选画风、绘制选项和下方摘录会发送给默认模型，由模型直接生成图片。</p>
      <p v-if="encrypted" class="danger">这篇笔记已加密，发送的摘录将以明文交给模型。</p>
      <textarea v-model="source" aria-label="封面生成素材" placeholder="输入想要描绘的内容" maxlength="4000"
        :disabled="!!pending" spellcheck="false" />
    </template>
    <template v-else>
      <div class="art-preview" :style="{ '--preview-image': 'url(' + image + ')' }">
        <img :src="image" alt="生成的封面" />
        <strong class="cut">{{ label(note) }}</strong>
      </div>
      <p>应用后将替换当前封面，纸张切换为「随封面」。以后编辑正文不会自动重新生成。</p>
    </template>
    <p v-if="note.readOnly" class="danger">笔记已锁定，解除只读状态后才能生成或应用封面。</p>
    <p v-if="error" class="danger" role="alert">
      {{ error }}
      <button v-if="mode === 'model' && error.includes(noImageCapability)" class="switch-to-code" @click="setMode('code')">切换到代码生图</button>
    </p>
    <div class="r actions">
      <template v-if="pending">
        <LoaderCircle :size="16" class="spinning" /><span class="sp" role="status">{{ mode === 'code' ? '正在生成绘图代码…' : '模型正在生成图片…' }}</span>
        <button class="btn" @click="cancel">停止生成</button>
        <button class="btn primary" @click="emit('minimize')">后台运行</button>
      </template>
      <template v-else>
        <button v-if="image" class="btn adjust" :disabled="saving" @click="choose(style)">返回调整</button>
        <button class="btn" :disabled="saving" @click="emit('close')">取消</button>
        <button v-if="image" class="btn primary" :disabled="saving || note.readOnly" @click="apply">{{ saving ? '正在保存…' : '应用封面与背景' }}</button>
        <button v-else class="btn primary" :disabled="!source.trim() || note.readOnly" @click="generate">生成预览</button>
      </template>
    </div>
    </template>
  </dialog>
</template>

<style scoped>
.spinning { animation: cover-spin 1s linear infinite }
@keyframes cover-spin { to { transform: rotate(360deg) } }
@media (prefers-reduced-motion: reduce) { .spinning { animation: none } }
.notebook dialog.cover-generator {
  box-sizing: border-box; width: min(760px, 94vw); max-height: 92vh; overflow: auto;
  padding: 20px clamp(16px, 3vw, 26px) 22px;
  background: light-dark(#fcfcfd, #20232a); border: 1px solid var(--border); border-radius: 20px;
  box-shadow: 0 20px 64px #04091540, 0 3px 12px var(--shade);
}
.cover-heading { gap: 12px; margin-bottom: 12px; flex-wrap: wrap }
.notebook .cover-generator h3 { margin: 0; outline: none; font-size: 18px; font-weight: 600; white-space: nowrap }
.cover-heading .square { color: var(--muted); margin-right: -5px }
.mode-switch { display: flex; padding: 3px; gap: 2px; background: var(--hover); border-radius: 11px }
.mode-switch button {
  display: flex; align-items: center; justify-content: center; gap: 6px; flex: 1; white-space: nowrap;
  padding: 7px 12px; border-radius: 8px; font-size: 13px; color: var(--muted);
}
.mode-switch button:hover:not(:disabled) { color: var(--ink) }
.mode-switch button[aria-pressed=true] {
  background: light-dark(white, #394358); color: light-dark(#205bc5, #accbff); font-weight: 600;
  box-shadow: 0 1px 4px var(--shade);
}
.switch-to-code { margin-left: 8px; color: var(--blue); text-decoration: underline; text-underline-offset: 3px }
.style-groups {
  display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); border-bottom: 1px solid var(--border);
}
.style-groups button {
  display: grid; place-items: center; position: relative; min-height: 42px;
  color: light-dark(#636b79, #b2bac8); font-size: 14px; border-radius: 6px; text-align: center;
}
.style-groups button:hover { color: var(--ink) }
.style-groups button[aria-pressed=true] { color: var(--blue); font-weight: 600 }
.style-groups button[aria-pressed=true]::after {
  content: ''; position: absolute; bottom: -1px; width: 5em; height: 2px; background: currentColor; border-radius: 2px;
}
.style-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px 16px; margin-top: 20px }
.style-grid button { display: block; border-radius: 11px; color: var(--ink); padding: 0; background: transparent }
.style-grid button img, .style-prompt img {
  display: block; width: 100%; aspect-ratio: 2; object-fit: cover; border-radius: 11px; background: var(--hover);
}
.style-grid button span {
  display: flex; align-items: center; justify-content: space-between; padding: 8px 2px 0;
  font-size: 14px; line-height: 20px; font-weight: 500;
}
.style-grid button svg { opacity: 0 }
.style-grid button:is(:hover, :focus-visible) { color: var(--blue) }
.style-grid button:is(:hover, :focus-visible) svg { opacity: 1 }
.style-grid button:is(:hover, :focus-visible) img { outline: 2px solid var(--blue); outline-offset: 2px }
.style-grid button:focus-visible { outline: none }
.pigment { width: 14px; height: 14px; border-radius: 50%; box-shadow: inset 0 0 0 1px #0001 }
.chosen-style { gap: 4px; flex-wrap: wrap; margin: 2px 0 14px }
.change-style { color: var(--blue); font-size: 13px; margin-right: 10px; padding: 5px 0 }
.style-prompt { display: grid; grid-template-columns: 28% 1fr; align-items: center; gap: 16px }
.cover-generator .style-prompt p { margin: 0 }
.style-prompt img { border-radius: 9px }
.richness {
  display: grid; grid-template-columns: auto repeat(4, minmax(0, 1fr)); gap: 8px;
  align-items: center; margin-top: 18px; font-size: 13px;
}
.richness > span { margin-right: 6px; font-weight: 500 }
.richness button {
  padding: 8px 2px; border: 1px solid var(--border); border-radius: 10px;
  text-align: center; color: var(--ink); font-weight: 500;
}
.richness small { display: block; margin-top: 2px; font-weight: 400 }
.richness button:hover:not(:disabled) { background: var(--hover) }
.richness button[aria-pressed=true] {
  color: var(--blue); border-color: currentColor; background: color-mix(in srgb, var(--blue) 9%, transparent);
}
.richness button[aria-pressed=true] small { color: inherit }
.advanced-art { margin-top: 12px; font-size: 13px }
.advanced-art summary { display: flex; gap: 6px; align-items: center; min-height: 30px; cursor: pointer; white-space: nowrap }
.advanced-art summary:hover { color: var(--blue) }
.advanced-art summary small { margin-left: 4px }
.advanced-art[open] summary svg { transform: rotate(90deg) }
.advanced-art[open] summary small { display: none }
.advanced-art > div { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin: 6px 0 16px }
.advanced-art label { color: var(--muted); font-size: 12px }
.advanced-art select {
  display: flex; width: 100%; margin-top: 5px; padding: 7px 10px; font-size: 13px; border-radius: 8px;
  border: 1px solid var(--border); color: var(--ink); background: var(--paper);
}
.preview-level { color: var(--muted) }
.actions .adjust { margin-right: auto }
@media (max-width: 630px) {
  .mode-switch { order: 1; width: 100% }
  /* Reserve the same rows for every category when the six samples wrap. */
  .style-grid { grid-template: repeat(3, 1fr) / repeat(2, minmax(0, 1fr)); gap: 14px 12px }
  .style-groups button { font-size: 13px }
  .style-prompt { grid-template-columns: 1fr; gap: 10px }
  .style-prompt img { width: min(100%, 240px) }
  .richness, .advanced-art > div { grid-template-columns: repeat(2, minmax(0, 1fr)) }
  .richness > span { grid-column: 1 / -1 }
}
@media (max-width: 390px) {
  .style-groups { grid-template-columns: repeat(2, minmax(0, 1fr)) }
  .style-grid { grid-template: repeat(6, 1fr) / minmax(0, 1fr) }
  .advanced-art > div { grid-template-columns: 1fr }
}
.cover-generator p { font-size: 13px; line-height: 1.65; margin: 12px 0 }
.cover-generator textarea {
  display: block; width: 100%; height: clamp(100px, 26vh, 190px); resize: vertical;
  color: var(--ink); background: var(--paper); border: 1px solid var(--border); border-radius: 10px;
  font: 14px/1.65 var(--note-fallback, sans-serif); padding: 12px;
}
.art-preview { border-radius: 13px; overflow: hidden; padding: 14px; background: var(--paper); isolation: isolate; position: relative }
.art-preview::before {
  content: ''; position: absolute; inset: -12%; z-index: -1; filter: blur(22px); opacity: .24;
  background: var(--preview-image) center / cover;
}
.art-preview img { display: block; width: 100%; aspect-ratio: 4; object-fit: cover; border-radius: 9px }
.art-preview strong { display: block; margin: 12px 0 2px; font-size: 19px }
.actions { gap: 10px; justify-content: flex-end; flex-wrap: wrap; margin-top: 18px }
</style>
