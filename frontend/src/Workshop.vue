<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, shallowRef, watch } from 'vue'
import BranchButton from '../../packages/ui/BranchButton.vue'
import { ArrowLeft, ArrowUp, History, Paperclip, Plus, Square, WandSparkles } from 'lucide-vue-next'
import type { Effort, Source } from '../../packages/shared/agent'
import type { AppInfo } from '../../packages/shared/model'
import { builtinError, type Artwork, type Draft, type Project, type WorkshopHistory, type WorkshopMessage } from '../../packages/shared/workshop'
import { call, icon, useHub } from './store'
import { errorText } from './agent'
import ModelPicker from './ModelPicker.vue'
import FileCenter from './FileCenter.vue'
import WorkshopOutput from './WorkshopOutput.vue'
import ConfirmDialog from './ConfirmDialog.vue'
import { drawArt } from './workshopArt'
import { savedSteps, type ChatStep } from '../../packages/shared/chatActivity'
import ChatReply from './ChatReply.vue'

const props = defineProps<{ mode: 'create' | 'edit' }>()
const emit = defineEmits<{ back: []; imported: [id: string, install: boolean] }>()
const s = useHub()
const picker = ref(props.mode === 'edit')
const filter = ref('')
const local = computed(() => s.apps.filter(a => !a.builtin && (a.name + a.id).toLowerCase().includes(filter.value.trim().toLowerCase())))
const officialMatch = computed(() => s.apps.some(a => a.builtin && [a.name, a.id].includes(filter.value.trim())))
const selected = ref<AppInfo>()
const target = computed(() => selected.value && ({ id: selected.value.id, hash: selected.value.hash }))
const previous = ref('')
const withData = ref(false)
const connection = ref(s.model.id), model = ref(s.model.model)
const effort = ref<Effort>()
const fast = ref(s.model.defaultFast)
const provider = computed(() => s.connections.find(c => c.id === connection.value))
const conversation = ref<string>(crypto.randomUUID())
const messages = ref<WorkshopMessage[]>([])
const steps = ref<ChatStep[]>([])
const pendingSince = ref(0)
const history = ref<WorkshopHistory[]>()
const text = ref(''), error = ref(''), stage = ref(''), stream = ref(''), running = ref('')
const building = ref(false), saving = ref(false), confirming = ref(false), picking = ref(false)
const files = ref<Source[]>([])
const busy = computed(() => !!running.value || saving.value)
const original = ref<Project>()
const draft = ref<Draft>()
const prior = ref<{ draft: Draft; art: Artwork }>()
function undo() {
  if (!prior.value) return
  draft.value = prior.value.draft
  art.value = prior.value.art
  prior.value = undefined
}
const art = ref<Artwork>({ icon: '', light: '', dark: '' })
const dialog = ref<InstanceType<typeof ConfirmDialog>>()
const log = ref<HTMLElement>()
const width = ref(35)
const plain = (value: unknown) => JSON.parse(JSON.stringify(value))
function snapshot() {
  return { messages: messages.value, text: text.value, files: files.value, art: art.value, draft: draft.value,
    original: original.value, prior: prior.value, error: error.value, connection: connection.value,
    model: model.value, effort: effort.value, fast: fast.value, withData: withData.value }
}
const parent = shallowRef<ReturnType<typeof snapshot>>()
function toggleBranch() {
  const saved = parent.value
  if (!saved) {
    if (busy.value) return
    parent.value = snapshot()
    messages.value = messages.value.slice()
    art.value = { ...art.value }
    if (draft.value) draft.value = plain(draft.value)
    prior.value = undefined
    text.value = error.value = ''
    files.value = []
    return
  }
  stop()
  messages.value = saved.messages
  text.value = saved.text
  files.value = saved.files
  art.value = saved.art
  draft.value = saved.draft
  prior.value = saved.prior
  error.value = saved.error
  withData.value = saved.withData
  choose(saved.connection, saved.model, saved.effort, saved.fast)
  original.value = saved.original
  parent.value = undefined
}
let disposed = false
watch(() => s.model.id, () => {
  if (!messages.value.length && !provider.value) choose(s.model.id, s.model.model, undefined, s.model.defaultFast)
})
function choose(id: string, name: string, level?: Effort, speed?: boolean) {
  if (connection.value !== id) original.value = undefined
  connection.value = id
  model.value = name
  effort.value = level
  fast.value = speed
}
function resize(e: PointerEvent) {
  const bar = e.currentTarget as HTMLElement
  const rect = bar.parentElement!.getBoundingClientRect()
  bar.setPointerCapture(e.pointerId)
  bar.onpointermove = event => {
    width.value = Math.min(58, Math.max(25, (event.clientX - rect.left) / rect.width * 100))
  }
  bar.onlostpointercapture = () => { bar.onpointermove = null }
}
async function ask(label: string, message: string) {
  confirming.value = true
  try {
    return await dialog.value!.ask(label, message)
  } finally {
    confirming.value = false
  }
}
async function start(app?: AppInfo, row?: WorkshopHistory) {
  if (app?.builtin) { error.value = builtinError; return }
  if (row?.app && !app) { error.value = '本地应用已移除'; return }
  if (draft.value && !(await ask('放弃草稿', '未导入的程序和预览数据将丢弃，保留对话记录。'))) return
  filter.value = text.value = error.value = previous.value = ''
  files.value = []
  withData.value = false
  prior.value = undefined
  draft.value = original.value = history.value = undefined
  art.value = { icon: '', light: '', dark: '' }
  messages.value = row?.messages ?? []
  conversation.value = row?.id ?? crypto.randomUUID()
  selected.value = app
  picker.value = !app && !row && props.mode === 'edit'
  const last = row?.messages.at(-1)
  choose(row?.connection ?? s.model.id, last?.model ?? s.model.model, last?.effort, row ? last?.fast : s.model.defaultFast)
  if (app) {
    try { previous.value = await call('workshopPrevious', target.value) }
    catch (e) { error.value = errorText(e) }
  }
}
async function showHistory() {
  error.value = ''
  try { history.value = await call('workshopHistory') }
  catch (e) { error.value = errorText(e) }
}
async function saveHistory(app = selected.value?.id) {
  if (parent.value) return
  await call('workshopHistory', plain({
    id: conversation.value, app, connection: connection.value, updated: Date.now(),
    messages: messages.value.map(m => ({ ...m, steps: savedSteps(m.steps) })),
  }))
}
function stop() {
  if (running.value) void call('stopChat', running.value)
  running.value = ''
}
const unlisten = window.desktop.listen(({ type, payload }) => {
  if (type !== 'workshop' || payload.id !== running.value) return
  if (payload.stage) stage.value = payload.stage
  if (payload.steps) steps.value = payload.steps
  if (payload.chunk) stream.value += payload.chunk
})
onUnmounted(() => { disposed = true; stop(); unlisten() })
watch([messages, stream, stage], () => nextTick(() => {
  if (log.value) log.value.scrollTop = log.value.scrollHeight
}), { deep: true })
async function send(generate = false, instruction = '') {
  const input = instruction || text.value.trim()
  if (busy.value || !input || !provider.value) return
  error.value = ''
  const current = selected.value
  if (current?.builtin || (current && s.find(current.id)?.builtin)) { error.value = builtinError; return }
  const requestId = crypto.randomUUID()
  const attachments = files.value
  const consent = [
    current && !original.value && '本轮及此对话后续修改会向所选模型提供「' + current.name + '」的应用清单、脚本和样式。源码可能含敏感内容，请确认有权分享。不会附带运行数据库。',
    attachments.length && '本轮将附带所选文件内容，服务商可能保留记录。',
  ].filter(Boolean)
  if (consent.length && !(await ask('确认发送至 ' + provider.value.name, consent.join('\n')))) return
  steps.value = []
  pendingSince.value = Date.now()
  running.value = requestId
  building.value = generate
  stage.value = '准备应用规范'
  stream.value = ''
  try {
    if (current && !original.value) {
      const source: Project = await call('workshopSource', target.value)
      if (running.value !== requestId) return
      if (source.js.length + source.css.length > 120000 &&
        !await ask('继续发送源码', '该应用的源码较大，可能经过打包或压缩，修改能力受限。发送完整源码可能增加模型费用。')) return
      if (running.value !== requestId) return
      original.value = source
    }
    if (running.value !== requestId) return
    const last = draft.value
    const result = await call('workshopTurn', connection.value, plain({
      id: requestId, model: model.value, effort: effort.value, fast: fast.value, input, target: target.value, phase: generate ? 'build' : 'plan',
      history: messages.value.map(({ ask, answer, model, steps }) => ({ ask, answer, model, steps: savedSteps(steps) })), files: attachments,
      draft: last && { manifest: last.manifest, js: last.js, css: last.css },
    }))
    if (running.value !== requestId || disposed) return
    if (result.draft) {
      if (last) prior.value = { draft: last, art: { ...art.value } }
      const next: Draft = result.draft
      stage.value = '生成图标和卡片背景'
      const symbol = next.symbol || last?.symbol || '✨'
      const color = next.color || last?.color || '#4774df'
      if (next.symbol || next.color || !current?.iconImage || !current.cardImages?.light) {
        const images = drawArt(symbol, color)
        if (next.symbol || (!current?.iconImage && !art.value.icon)) art.value.icon = images.icon
        if (next.color || (!current?.cardImages?.light && !art.value.light)) {
          art.value.light = images.light
          art.value.dark = images.dark
        }
      }
      draft.value = { ...next, color, symbol }
    }
    messages.value.push({ ask: input, answer: result.answer, model: model.value, effort: effort.value, fast: fast.value, steps: result.steps })
    if (!instruction) text.value = ''
    files.value = []
    await saveHistory()
  } catch (e) {
    if (running.value === requestId) error.value = errorText(e)
  } finally {
    if (running.value === requestId) running.value = ''
  }
}
async function publish(install: boolean, restore = false) {
  if (busy.value || (!restore && !draft.value)) return
  const app = selected.value
  if (app?.builtin || (app && s.find(app.id)?.builtin)) { error.value = builtinError; return }
  if (app) {
    const message = restore
      ? '恢复到 v' + previous.value + (withData.value ? '，将覆盖当前应用数据和配置。' : '，保留当前数据和配置。')
      : '将备份「' + app.name + '」及其数据，更新到 v' + draft.value!.manifest.version + '。'
    if (!await ask(restore ? '恢复版本' : '确认更新', message + '更新后需要重新确认安装授权。')) return
  }
  saving.value = true
  error.value = ''
  try {
    const result = restore ? await call('workshopRestore', target.value, withData.value) :
      await call('workshopPublish', target.value, plain(draft.value), plain(art.value))
    if (messages.value.length) await saveHistory(result.id).catch(s.fail)
    await s.applyCatalog(result.catalog)
    if (!disposed) emit('imported', result.id, install)
  } catch (e) {
    error.value = errorText(e)
  } finally { saving.value = false }
}
async function back() {
  if (parent.value) return toggleBranch()
  if (history.value) { history.value = undefined; return }
  if (draft.value && !await ask('离开工坊', '未导入的草稿将丢弃，保留对话记录。')) return
  emit('back')
}
</script>

<template>
  <section class="content studio surface">
    <ConfirmDialog ref="dialog" />
    <div class="r top">
      <button class="btn" :disabled="saving || confirming" @click="back"><ArrowLeft :size="16" />{{ parent ? '返回原对话' : history ? '返回' : '应用市场' }}</button>
      <h1>应用工坊</h1>
      <span class="muted cut sp">{{ history ? '历史记录' : picker ? '修改应用' : selected?.name ?? '创建应用' }}</span>
      <BranchButton v-if="!history && !picker" :inherited="parent?.messages.length"
        :disabled="saving || confirming || picking || (!parent && busy)" @click="toggleBranch" />
      <button v-if="!history && !parent" class="btn" :disabled="busy" @click="showHistory"><History :size="16" />历史记录</button>
      <button v-if="!parent" class="btn" :disabled="busy" @click="start()"><Plus :size="16" />新建对话</button>
    </div>
    <div v-if="history" class="library scroll">
      <p v-if="!history.length" class="muted">暂无开发记录</p>
      <button v-for="row in history" :key="row.id" class="r entry" @click="start(row.app ? s.find(row.app) : undefined, row)">
        <span class="sp cut">{{ row.messages[0].ask }}</span>
        <small>{{ row.app ? s.find(row.app)?.name ?? '已移除' : '创建应用' }} · {{ new Date(row.updated).toLocaleString() }}</small>
      </button>
    </div>
    <div v-else-if="picker" class="library scroll">
      <h2>选择要修改的本地应用</h2>
      <input v-model="filter" type="search" placeholder="搜索本地应用" />
      <p v-if="officialMatch" class="danger" role="alert">{{ builtinError }}</p>
      <p v-else-if="!local.length" class="muted">{{ filter ? '未找到匹配的本地应用' : '暂无可修改的第三方应用' }}</p>
      <button v-for="app in local" :key="app.id" class="entry r" @click="start(app)">
        <img :src="icon(app.id)" width="38" height="38" alt="" />
        <strong class="sp cut">{{ app.name }}</strong><small>v{{ app.version }}</small>
        <span>{{ app.enabled ? '已安装' : '未安装' }}</span>
      </button>
    </div>
    <div v-show="!history && !picker" class="columns" :style="{ '--split': width + '%' }">
      <div class="conversation">
        <div ref="log" class="log scroll">
          <div v-if="!messages.length && !running" class="intro">
            <WandSparkles :size="26" class="blue" />
            <h2>{{ selected ? '想修改哪些功能？' : '想创建什么应用？' }}</h2>
            <p v-if="selected">{{ selected.name }} · v{{ selected.version }}</p>
            <button v-else class="example" @click="text = '创建一个饮水记录应用，可以设置每日目标、快捷记录喝水量，并查看近七天趋势。'">
              试试「记录每日饮水，查看每周趋势」
            </button>
            <button v-if="!selected" class="btn" @click="emit('back'); s.show('create')">使用清单模板</button>
            <button v-else-if="!parent" class="btn" @click="start()">重新选择应用</button>
            <template v-if="previous">
              <label><input type="checkbox" v-model="withData" /> 同时恢复备份数据和配置</label>
              <button class="btn" @click="publish(!!selected?.enabled, true)">恢复 v{{ previous }}</button>
            </template>
          </div>
          <article v-for="(m, index) in messages" :key="index">
            <div class="chat-question">{{ m.ask }}</div>
            <ChatReply :steps="m.steps" :text="m.answer" />
          </article>
          <article v-if="running">
            <b class="blue">{{ stage }}{{ building && stream ? ' · ' + stream.length + ' 字符' : '' }}</b>
            <ChatReply :steps="steps" :pending-since="pendingSince" :text="building ? '' : stream" />
          </article>
        </div>
        <button v-if="messages.length && !draft && !busy" class="btn primary build" @click="send(true, selected ? '按以上方案修改应用' : '按以上方案创建应用')">
          {{ selected ? '开始修改' : '开始创建' }}
        </button>
        <button v-if="prior && !busy" class="btn build" @click="undo">恢复上一版草稿</button>
        <div class="composer">
          <div class="r refs" v-if="files.length">
            <button v-for="(file,i) in files" :key="file.id" class="cut" @click="files.splice(i,1)">{{ file.path }} ×</button>
          </div>
          <textarea v-model="text" :disabled="busy" :placeholder="draft ? '继续描述修改需求…' : '描述你的需求…'"
            @keydown.enter.exact="!$event.isComposing && ($event.preventDefault(), send(!!draft))"></textarea>
          <div class="r controls">
            <button title="引用文件和图片" :disabled="busy" @click="picking = true"><Paperclip :size="17" /></button>
            <ModelPicker v-if="s.connections.length" :session="{ connection, model, effort, fast, running, messages }" @choose="choose" />
            <button v-else class="blue" @click="s.show('model')">配置模型</button>
            <span class="sp"></span>
            <button v-if="running" class="send" aria-label="停止生成" @click="stop"><Square :size="14" /></button>
            <button v-else class="send" aria-label="发送需求" :disabled="!text.trim() || !provider || busy" @click="send(!!draft)"><ArrowUp :size="18" /></button>
          </div>
        </div>
      </div>
      <div class="divider" @pointerdown="resize"></div>
      <FileCenter v-if="picking" picker :workshop="files" @attach="files = $event" @close="picking = false" />
      <WorkshopOutput v-else v-model:art="art" :app="selected" :draft="draft" :original="original" :busy="busy"
        :hidden="confirming || !!history || picker || !!s.modal || !!s.page" :split="width"
        @publish="publish" @regenerate="send(true, $event)" @error="error = $event" />
    </div>
    <div v-if="error" role="alert" class="danger r">{{ error }}<button @click="error = ''">×</button></div>
  </section>
</template>

<style scoped>
.studio { display: flex; flex-direction: column; min-height: 0; overflow: hidden; gap: 16px; padding-top: 20px; padding-bottom: 22px }
.top { gap: 12px }
.top h1 { font-size: 19px; white-space: nowrap }
.library { margin: 3vh auto 0; width: min(640px, 100%); overflow: auto }
.library input { width: 100%; margin: 18px 0; padding: 12px; border-radius: 12px; background: var(--paper) }
.entry { width: 100%; text-align: left; padding: 15px; gap: 16px; border-radius: 14px; margin-bottom: 8px }
.entry:hover { background: var(--paper) }
.entry small { color: var(--secondary) }
.columns { flex: 1; min-height: 0; display: grid; grid-template-columns: clamp(280px, var(--split), 58%) 16px minmax(0, 1fr); grid-template-rows: minmax(0,1fr) }
.divider { cursor: col-resize; touch-action: none; display: grid; place-content: center }
.divider::after { content: ''; width: 4px; border-radius: 4px; height: 48px; background: var(--border) }
.conversation { display: flex; flex-direction: column; min-height: 0; gap: 12px }
.log { flex: 1; min-height: 0; overflow: auto; padding: 6px 12px 12px 0; font-size: 14px }
.intro { display: flex; flex-direction: column; align-items: start; gap: 18px; padding: 22px 6px 0 }
.intro h2, .library h2 { font-size: 20px }
.example { font-size: 13px; color: var(--secondary); text-align: left }
.example:hover { color: var(--blue) }
article { line-height: 1.75; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text }
.build { align-self: flex-end }
.composer { border-radius: 17px; padding: 12px; border: 1px solid var(--border); background: color-mix(in srgb, var(--paper) 80%, transparent); backdrop-filter: blur(18px) }
.refs { flex-wrap: wrap; font-size: 12px }
.composer textarea { width: 100%; min-height: 84px; resize: none; background: none; border: 0; outline: none; box-shadow: none; padding: 3px }
.controls { gap: 10px; margin-top: 8px }
.send { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 50%; background: var(--blue); color: white }
.send:disabled { opacity: .4 }
.danger { overflow-wrap: anywhere; gap: 8px; font-size: 13px }
</style>
