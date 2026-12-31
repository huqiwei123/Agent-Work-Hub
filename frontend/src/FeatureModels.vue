<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronRight, RotateCcw, X } from 'lucide-vue-next'
import {
  featureApps, featureConnection, featureKeys, features, needsImage, type Feature, type FeatureChoice,
} from '../../packages/shared/featureModels'
import { errorText } from './agent'
import ModelPicker from './ModelPicker.vue'
import { call, useHub } from './store'

const props = defineProps<{ app?: string; disabled?: boolean }>()
const s = useHub()
const panel = ref<HTMLDialogElement>()
const busy = ref(false)
const error = ref('')
const groups = computed(() => Object.entries(featureApps)
  .filter(([id]) => !props.app || props.app === id)
  .map(([id, name]) => ({
    name,
    rows: featureKeys.filter(key => features[key].app === id).map(key => {
      const info = features[key]
      const current = featureConnection(s.connections, s.featureModels, key)
      const pinned = !!s.featureModels[key]
      const warning = !current && pinned ? '已失效，请重选'
        : needsImage(key) && current?.kind === 'claude' ? '不支持生图' : ''
      return {
        key, label: info.label, hint: 'hint' in info ? info.hint : '', pinned, warning,
        status: !pinned ? '跟随全局' : current?.remember ? '已指定' : '仅本次登录',
        session: { connection: current?.id ?? '', model: current?.model ?? '', running: busy.value, messages: [] },
      }
    }),
  })))
const rows = computed(() => groups.value.flatMap(group => group.rows))
const count = computed(() => rows.value.filter(row => row.pinned).length)
const warning = computed(() => rows.value.some(row => row.warning))

async function save(key: Feature, choice: FeatureChoice | null) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    s.featureModels = await call('saveFeatureModel', key, choice)
  } catch (e) {
    error.value = errorText(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div v-if="rows.length" class="setting feature-entry" :class="{ global: !app }">
    <span>功能默认模型<small>{{ app ? '为应用内的 AI 功能指定提供商和模型。' : '分别设置封面、贴图、翻译等功能使用的提供商和模型。' }}</small></span>
    <button type="button" class="btn" :disabled="disabled" aria-haspopup="dialog" aria-label="功能默认模型"
      @click="error = ''; panel?.showModal()">
      <span v-if="warning" class="danger">需检查</span>
      <span v-else-if="count">已指定 {{ count }} 项</span>
      <span v-else>配置</span>
      <ChevronRight :size="16" />
    </button>
    <Teleport to="body">
      <dialog ref="panel" class="feature-models" aria-label="功能默认模型" @keydown.esc.stop>
        <div class="feature-intro">
          <div class="feature-heading">
            <h2>功能默认模型</h2>
            <button type="button" aria-label="关闭" @click="panel?.close()"><X :size="19" /></button>
          </div>
          <p>选择后自动保存到本机，仅对新任务生效。未指定的功能跟随全局默认模型。</p>
          <p v-if="rows.some(row => needsImage(row.key))">模型生图、贴图和表情需要支持生图的 Codex 或 API 模型。</p>
          <p v-if="error" role="alert">{{ error }}</p>
        </div>
        <div class="scroll">
          <p v-if="!s.connections.length" class="empty">请先在「设置 → 模型连接」添加提供商并保存。</p>
          <section v-for="group in groups" :key="group.name">
            <h3>{{ group.name }}</h3>
            <div v-for="row in group.rows" :key="row.key" class="feature-row" role="group" :aria-label="row.label">
              <div class="title">{{ row.label }}<small v-if="row.hint">{{ row.hint }}</small></div>
              <div class="choice">
                <ModelPicker v-if="s.connections.length" compact :feature="row.key" :session="row.session"
                  @choose="(connection, model) => save(row.key, { connection, model })" />
                <small v-else>暂无连接</small>
              </div>
              <div class="status">
                <small :class="{ danger: row.warning }">{{ row.warning || row.status }}</small>
                <button v-if="row.pinned" type="button" class="blue" title="恢复跟随全局" aria-label="恢复跟随全局"
                  :disabled="busy" @click="save(row.key, null)"><RotateCcw :size="15" /></button>
              </div>
            </div>
          </section>
        </div>
      </dialog>
    </Teleport>
  </div>
</template>

<style scoped>
.feature-entry.global { margin: 0 0 24px; padding: 0 0 20px; border-bottom: 1px solid var(--border) }
.feature-entry .btn { flex: none }
.feature-models {
  width: min(730px, 94vw);
  max-width: 94vw;
  max-height: 85vh;
  padding: 0;
  color: var(--ink);
  background: var(--paper);
  border: 1px solid var(--border);
  border-radius: 18px;
  overflow: hidden;
}
.feature-models[open] { display: flex; flex-direction: column }
.feature-intro { padding: 18px 24px 15px; border-bottom: 1px solid var(--border) }
.feature-heading { display: flex; align-items: center; justify-content: space-between }
.feature-models h2 { font-size: 18px; margin: 0 }
.feature-models p, .feature-models small { font-size: 12px; color: var(--muted); margin: 4px 0 0; line-height: 1.55 }
.feature-models [role=alert], .feature-models .danger { color: var(--red) }
.feature-models .scroll { min-height: 0; overflow-y: auto; padding: 0 24px 20px }
.feature-models h3 { font-size: 13px; margin: 20px 0 4px; color: var(--blue) }
.feature-models .empty { margin-top: 18px }
.feature-row { display: grid; align-items: center; gap: 14px; grid-template-columns: 1fr minmax(0, 1.3fr) 116px; min-height: 58px; padding: 10px 0 }
.feature-row + .feature-row { border-top: 1px solid var(--border) }
.title { font-size: 14px; font-weight: 550 }
.title small { display: block; font-weight: 400 }
.choice { min-width: 0; font-size: 13px; anchor-scope: --model-picker }
.status { display: flex; gap: 4px; align-items: center; justify-content: flex-end }
.status small { margin: 0; text-align: right }
.status button, .feature-heading button { display: grid; place-items: center; width: 28px; height: 28px; border-radius: 7px }
.status button:hover, .feature-heading button:hover { background: var(--tint) }
@media (max-width: 650px) {
  .feature-row { grid-template-columns: minmax(0,1fr) auto; gap: 8px }
  .status { grid-area: 1 / 2 }
  .choice { grid-column: 1 / -1 }
}
</style>
