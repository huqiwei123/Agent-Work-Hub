<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import {
  apiModels,
  endpoint,
  newConnection,
  providerName,
  type CliModel,
  type CodexProgram,
  type Connection,
} from '../../packages/shared/agent'
import I from '../../packages/ui/Icon.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import FeatureModels from './FeatureModels.vue'
import ModelPicker from './ModelPicker.vue'
import { call, useHub } from './store'
import { errorText, useAgent } from './agent'
const s = useHub()
const agent = useAgent()
const templates = ref<Connection[]>([])
call('settings').then(settings => {
  templates.value = (settings.syncModels || []).map(({ id, kind, name, model, additionalModels }: Connection) =>
    ({ ...newConnection(), id, kind, name, model, additionalModels, primary: !s.connections.length }))
}).catch(s.fail)
const pending = computed(() => templates.value.filter(row => !s.connections.some(c => c.id === row.id)))
const c = defineModel<Connection>({ required: true })
const modelInput = useId()
defineProps<{ dirty: boolean }>()
defineEmits<{ select: [c?: Connection]; remove: [] }>()
const busy = ref(false),
  status = ref(''),
  error = ref(''),
  deleting = ref(false)
const models = ref<CliModel[]>([])
const programs = ref<CodexProgram[]>([])
const scanning = ref(false)
const loadingModels = ref(false)
const modelError = ref('')
const picker = computed(() => ({ connection: c.value, models: models.value,
  loading: scanning.value || loadingModels.value, error: modelError.value }))
watch([c, () => c.value.kind, () => c.value.path, () => c.value.model], ([row], [previous]) => {
  if (row === previous) row.defaultFast = undefined
}, { flush: 'sync' })
function chooseDefault(_id: string, model: string, _effort?: unknown, fast?: boolean) {
  if (c.value.kind === 'api' && model !== c.value.model)
    c.value.additionalModels = apiModels(c.value).filter(id => id !== model).join(', ')
  c.value.model = model
  c.value.defaultFast = fast
}
let request = 0
function clearModels() {
  request++
  models.value = []
  modelError.value = ''
  loadingModels.value = false
}
async function loadModels() {
  clearModels()
  if (c.value.kind === 'api') return
  const current = request
  loadingModels.value = true
  try {
    const rows = await agent.catalog(c.value, true)
    if (request === current) models.value = rows
  } catch (e) {
    if (request === current) modelError.value = errorText(e)
  } finally {
    if (request === current) loadingModels.value = false
  }
}
async function scanPrograms() {
  clearModels()
  programs.value = []
  scanning.value = false
  const row = c.value
  if (row.kind !== 'codex') return loadModels()
  const current = request
  scanning.value = true
  try {
    const results: CodexProgram[] = await call('codexPrograms', row.path)
    if (current !== request) return
    programs.value = results
    if (!row.path && results.length) row.path = results[0].path
    if (!results.some((p) => p.path === row.path)) {
      modelError.value = row.path ? '原程序不可用，请重新选择版本。' : '未找到 Codex CLI，请浏览选择程序。'
      return
    }
  } catch (e) {
    if (current === request) modelError.value = errorText(e)
    return
  } finally {
    if (current === request) scanning.value = false
  }
  void loadModels()
}
function chooseProgram(path: string) {
  c.value.path = path
  c.value.model = ''
  void loadModels()
}
watch([() => c.value, () => c.value.kind], scanPrograms, { immediate: true })
const target = computed(() => {
  try {
    return endpoint(c.value)
  } catch {
    return ''
  }
})
watch(
  c,
  () => {
    status.value = error.value = ''
    deleting.value = false
  },
  { deep: true, flush: 'sync' }
)
function clearKey() {
  c.value.hasKey = false
  c.value.key = ''
  c.value.rememberKey = false
}
function type(kind: Connection['kind']) {
  if (c.value.kind === kind) return
  c.value.kind = kind
  c.value.additionalModels = c.value.model = c.value.path = c.value.url = ''
  clearKey()
}
async function run(action: 'detect' | 'browse' | 'test') {
  busy.value = true
  status.value = error.value = ''
  const row = c.value
  try {
    if (action === 'test') {
      if (row.kind !== 'api' && !row.path) row.path = (await call('detect', row.kind)).path
      const result = await call('testConnection', { ...row })
      status.value = result.model ? '连接正常 · ' + result.model : '连接正常'
    } else if (action === 'detect' && row.kind === 'codex') {
      await scanPrograms()
      if (programs.value.length) status.value = '已检测到 ' + programs.value.length + ' 个 Codex CLI'
    } else {
      const path = action === 'browse' ? await call('pickProgram') : row.path
      if (action === 'browse' && !path) return
      const info = await call('detect', row.kind, path)
      if (row.path !== info.path) row.model = ''
      row.path = info.path
      status.value = '已检测到 ' + info.version
      if (row.kind === 'codex') await scanPrograms()
      else if (action === 'browse' || (!loadingModels.value && !models.value.length)) void loadModels()
    }
  } catch (e) {
    error.value = errorText(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="models">
    <div v-if="pending.length" class="block">
      <p>来自同步的模型偏好。请先确认本机程序或填写接口地址和密钥，再保存连接。</p>
      <button v-for="row in pending" :key="row.id" type="button" class="btn" :disabled="busy || dirty"
        @click="$emit('select', row)">{{ row.name }} · {{ row.model || providerName[row.kind] }}</button>
    </div>
    <button
      v-if="s.connections.length"
      type="button"
      class="btn add-connection"
      :disabled="busy || dirty"
      @click="$emit('select')"
    >
      <I name="plus" />新增连接
    </button>
    <div v-if="s.connections.length" class="profiles">
      <button
        v-for="row in s.connections"
        :key="row.id"
        type="button"
        class="r"
        :aria-pressed="row.id === c.id"
        :disabled="busy || dirty"
        @click="$emit('select', row)"
      >
        <span class="symbol" :class="row.kind"
          ><I :name="row.kind === 'claude' ? 'spark' : row.kind === 'codex' ? 'code' : 'device'" :size="21"
        /></span>
        <span class="sp cut"
          >{{ row.name
          }}<small class="cut">{{ providerName[row.kind] }} · {{ row.model || '自动选择' }}</small></span
        >
        <span v-if="row.primary" class="default">默认</span>
      </button>
    </div>
    <FeatureModels :disabled="busy || dirty" :title="dirty ? '请先保存或取消连接更改' : undefined" />
    <div class="between">
      <h2>{{ c.id ? providerName[c.kind] + ' · 连接详情' : '新增连接' }}</h2>
      <button
        v-if="c.id && !pending.some(row => row.id === c.id)"
        type="button"
        class="plain danger"
        :disabled="busy"
        @click="deleting ? $emit('remove') : (deleting = true)"
      >
        {{ deleting ? '确认删除连接并保留历史' : '删除连接' }}
      </button>
    </div>
    <fieldset :disabled="busy">
      <GlassTrack v-if="!c.id" class="segments r" aria-label="提供商类型">
        <button
          v-for="kind in ['codex', 'claude', 'api'] as const"
          :key="kind"
          type="button"
          :aria-pressed="c.kind === kind"
          @click="type(kind)"
        >
          <I :name="kind === 'claude' ? 'spark' : kind === 'codex' ? 'code' : 'device'" />{{
            providerName[kind]
          }}
        </button>
      </GlassTrack>
      <div class="formgrid">
        <label :class="{ wide: c.kind !== 'api' }"
          >连接名称<input v-model.trim="c.name" maxlength="48" :placeholder="c.model || providerName[c.kind]"
        /></label>
        <template v-if="c.kind === 'api'">
          <label
            >地址类型<select v-model="c.full" @change="clearKey">
              <option :value="false">Base URL</option>
              <option :value="true">完整地址</option>
            </select></label
          >
          <label class="wide"
            >{{ c.full ? '完整请求地址' : '服务地址 Base URL' }}
            <input
              type="url"
              v-model.trim="c.url"
              required
              autocomplete="off"
              placeholder="https://api.example.com/v1"
              @input="clearKey"
            />
            <small v-if="target" class="target">请求地址　{{ target }}</small>
          </label>
          <label
            >密钥 API Key<input
              type="password"
              autocomplete="off"
              v-model="c.key"
              :placeholder="c.hasKey ? '已设置，留空不变' : ''"
            />
            <button v-if="c.hasKey" type="button" class="blue" @click="clearKey">清除密钥</button>
          </label>
          <div class="api-default">
            <label :for="modelInput">默认模型名称</label>
            <input :id="modelInput" required v-model.trim="c.model" />
            <ModelPicker v-if="c.model" :config="picker" @choose="chooseDefault" />
          </div>
          <label class="wide"
            >其他模型<input v-model="c.additionalModels" placeholder="多个模型名称用逗号分隔"
          /></label>
        </template>
        <template v-else>
          <div class="path wide flex">
            <label v-if="c.kind === 'codex'" class="sp"
              >CLI 版本
              <select
                aria-label="CLI 版本"
                :disabled="scanning"
                :value="c.path"
                :title="c.path"
                @change="chooseProgram(($event.target as HTMLSelectElement).value)"
              >
                <option v-if="!programs.some((p) => p.path === c.path)" :value="c.path" disabled>
                  {{ scanning ? '正在检测…' : c.path ? '原程序不可用' : '未检测到程序' }}
                </option>
                <option
                  v-for="(program, i) in programs"
                  :key="program.path"
                  :value="program.path"
                  :title="program.path"
                >
                  {{ program.source }} · {{ program.version }}{{ i === 0 ? '（推荐）' : '' }}
                </option>
              </select>
            </label>
            <label v-else class="sp"
              >程序路径<input
                v-model.trim="c.path"
                @input="clearModels"
                @change="loadModels"
                placeholder="留空自动检测"
            /></label>
            <button type="button" class="btn" @click="run('browse')">浏览…</button>
            <button type="button" class="btn" :disabled="scanning" @click="run('detect')">检测程序</button>
          </div>
          <small v-if="c.kind === 'codex' && c.path" class="wide cut program-path" :title="c.path">{{
            c.path
          }}</small>
          <div>
            默认模型
            <ModelPicker :key="c.id + c.kind + c.path" :config="picker" @choose="chooseDefault" @refresh="loadModels" />
            <small v-if="modelError" role="alert">{{ modelError }}</small>
          </div>
          <label>登录方式<input disabled value="使用 CLI 当前登录账户" /></label>
          <small class="wide">CLI 可能连接远程模型并保存历史。仅选择可信的本机程序。</small>
        </template>
      </div>
      <div class="flex options">
        <label
          ><input
            type="checkbox"
            v-model="c.primary"
            :disabled="!s.connections.length || c.id === s.model.id"
          />设为新对话默认连接</label
        >
        <label
          ><input
            type="checkbox"
            v-model="c.remember"
            @change="!c.remember && (c.rememberKey = false)"
          />在本机记住连接</label
        >
        <label v-if="c.kind === 'api' && c.remember"
          ><input type="checkbox" v-model="c.rememberKey" />在本机记住密钥</label
        >
      </div>
      <div class="flex test">
        <button type="button" class="btn" @click="run('test')">
          <I name="refresh" :size="15" />测试连接
        </button>
        <span v-if="status" class="ok">{{ status }}</span>
        <span v-else-if="error" role="alert">{{ error }}</span>
        <small v-else>{{ busy ? '正在检测…' : '测试仅发送固定短消息，可能消耗模型用量。' }}</small>
      </div>
    </fieldset>
  </div>
</template>
<style scoped>
.models {
  position: relative;
}
.add-connection {
  position: absolute;
  right: 0;
  bottom: calc(100% + 26px);
}
.profiles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(210px, 100%), 1fr));
  gap: 14px;
  padding-bottom: 28px;
  margin-bottom: 24px;
  border-bottom: 1px solid var(--border);
}
.profiles button {
  gap: 11px;
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 15px;
  min-width: 0;
  font-weight: 600;
}
.profiles button[aria-pressed='true'] {
  background: color-mix(in srgb, var(--tint) 50%, var(--paper));
  border-color: var(--blue);
}
.profiles small {
  display: block;
  font-size: 12px;
  margin-top: 3px;
}
.symbol {
  width: 38px;
  height: 38px;
  border-radius: 11px;
  display: grid;
  place-items: center;
  background: #eceaff;
  color: #7062d8;
}
.claude {
  background: #ffede4;
  color: #d56941;
}
.codex {
  background: #243149;
  color: white;
}
.default {
  color: var(--blue);
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 6px;
  background: var(--tint);
}
.segments {
  margin-top: 14px;
  width: max-content;
  max-width: 100%;
  padding: 3px;
  background: var(--bar);
  border-radius: 13px;
}
.segments button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 34px;
  width: 136px;
}
.segments [aria-pressed='true'] {
  color: var(--blue);
}
.models select {
  display: flex;
  max-width: 100%;
  width: 100%;
  margin-top: 8px;
  height: 43px;
}
.models .path {
  align-items: end;
}
.api-default {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  justify-items: start;
}
.api-default > input {
  grid-area: 2 / 1;
  width: 100%;
  margin-top: 8px;
  padding-right: 42px;
}
.api-default :deep(.picker.configured) {
  grid-area: 2 / 1;
  place-self: end;
  justify-content: center;
  gap: 5px;
  width: auto;
  min-width: 34px;
  height: 35px;
  margin: 4px;
  border: 0;
  background: transparent;
}
.api-default :deep(.picker.configured:hover) { background: var(--tint) }
.program-path {
  margin-top: -12px;
  direction: rtl;
  text-align: left;
  unicode-bidi: plaintext;
}
.models .target {
  display: block;
  margin: 7px 0 0;
  font-size: 12px;
}
.models .options {
  flex-wrap: wrap;
  gap: 20px;
}
.options label {
  display: flex;
  align-items: center;
  gap: 6px;
}
.options input {
  accent-color: var(--blue);
  width: 16px;
  height: 16px;
}
.test {
  margin-top: 24px;
  overflow-wrap: anywhere;
}
.test button {
  flex: none;
}
.ok {
  color: #16956f;
}
</style>
