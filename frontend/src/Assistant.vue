<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import MarkdownIt from 'markdown-it'
import I from '../../packages/ui/Icon.vue'
import { useHub, call } from './store'
import { useAgent } from './agent'
import { dayKey, offset } from '../../packages/shared/model'
import { type Source, contextLimit, sourceName } from '../../packages/shared/agent'
import TaskProposal from './TaskProposal.vue'
import RoutineProposal from './RoutineProposal.vue'
import { createHabitTool } from '../../packages/shared/routineDraft'
import ConfirmDialog from './ConfirmDialog.vue'
import FileCenter from './FileCenter.vue'
import ModelPicker from './ModelPicker.vue'

const props = defineProps<{ compact?: boolean }>()
const s = useHub(),
  a = useAgent()
const chat = computed(() => a.selected)
const routine = computed(() => props.compact && s.activeApp?.builtin && s.activeApp.id === 'routine')
function habitExample() {
  chat.value.text = '帮我创建一个练吉他的习惯，每周一、三、五晚上练 20 分钟，20:30 提醒我'
  input.value?.focus()
}
const hasMenu = computed(() => !props.compact || a.tools.length > 0)
const appName = computed(() => s.find(chat.value.app)?.name || chat.value.app || '工作规划')
function toolDescription(name: string) {
  const tool = a.tools.find(t => typeof t !== 'string' && t.name === name)
  return typeof tool === 'object' ? tool.description : name
}
const area = ref<HTMLElement>(),
  input = ref<HTMLTextAreaElement>()
const narrow = window.matchMedia('(max-width: 1120px)')
const history = ref(!props.compact && !narrow.matches)
function resize() {
  history.value = !props.compact && !narrow.matches
}
narrow.addEventListener('change', resize)
onUnmounted(() => narrow.removeEventListener('change', resize))
const filter = ref(''),
  rename = ref(''),
  editing = ref(false)
const picking = ref(false),
  focus = ref<Source>(),
  tools = ref(false)
const md = new MarkdownIt({ html: false, breaks: true }).disable(['image', 'link', 'autolink'])
const groups = computed(() => {
  const groups = new Map<string, typeof a.list>()
  for (const row of a.list) {
    const term = filter.value.trim().toLowerCase()
    if (
      term &&
      ![row.title, ...row.messages.flatMap((m) => [m.ask, m.answer])].some((t) =>
        t.toLowerCase().includes(term)
      )
    )
      continue
    const date = dayKey(new Date(row.updated))
    const label =
      date === s.today
        ? '今天'
        : date === offset(s.today, -1)
          ? '昨天'
          : date >= offset(s.today, -7)
            ? '过去 7 天'
            : '更早'
    if (!groups.has(label)) groups.set(label, [])
    groups.get(label)!.push(row)
  }
  return groups
})
const welcome = computed(() => !chat.value.messages.length && !picking.value)
const fileSize = computed(() => chat.value.files.reduce((size, f) => size + f.end - f.start, 0))
const tooLong = computed(() => fileSize.value + chat.value.text.length > contextLimit)
let following = true
function scroll() {
  if (area.value && following) area.value.scrollTop = area.value.scrollHeight
}
watch(
  () => chat.value.id,
  () => {
    picking.value = !props.compact && a.pendingPicker
    if (picking.value) a.pendingPicker = false
    editing.value = tools.value = false
    following = true
    nextTick(() => {
      scroll()
      input.value?.focus()
    })
  },
  { immediate: true }
)
watch(() => chat.value.messages.at(-1)?.answer, scroll, { flush: 'post' })
watch(
  () => [chat.value.running, chat.value.messages.length],
  () => {
    if (chat.value.running) following = true
    scroll()
  },
  { flush: 'post' }
)
function pick(file?: Source) {
  if (props.compact) {
    a.pendingPicker = true
    a.enter(chat.value)
    return
  }
  focus.value = file
  picking.value = true
}
function changeText() {
  chat.value.warning = ''
  if (chat.value.text.endsWith('@') && !picking.value) {
    chat.value.text = chat.value.text.slice(0, -1)
    pick()
  }
  tools.value = hasMenu.value && chat.value.text === '/'
}
function submit() {
  if (tooLong.value || picking.value) return
  tools.value = false
  if (a.fileSearch(chat.value.text)) {
    chat.value.text = ''
    pick()
    return
  }
  if (chat.value.text.startsWith('/')) {
    const command = chat.value.text.slice(1).trim()
    if ((!props.compact && command === '创建清单') || (a.canSchedule && command === '本地排程')) {
      chat.value.text = ''
      return command === '创建清单' ? s.show('create') : a.send(chat.value, true)
    }
  }
  return a.send(chat.value)
}
function openFile(file: Source) {
  a.reveal = file
  s.navigate('folder')
}
function openPlan(date: string) {
  s.navigate('plan')
  s.date = date
  nextTick(() => call('tell', 'plan', 'show-date', date))
}
async function copy(text: string) {
  await navigator.clipboard.writeText(text)
  s.toast('已复制')
}
function closePicker() {
  picking.value = false
  input.value?.focus()
}
function removeFile(file: Source) {
  chat.value.files = chat.value.files.filter((x) => x !== file)
  chat.value.warning = ''
}
function runTool(plan: boolean) {
  tools.value = false
  if (chat.value.text === '/') chat.value.text = ''
  return plan ? a.send(chat.value, true) : s.show('create')
}
function openChat(row?: typeof chat.value) {
  if (row) a.enter(row)
  else a.start()
  if (narrow.matches) history.value = false
}
function editTitle() {
  rename.value = chat.value.title
  editing.value = true
}
function commitTitle() {
  if (rename.value.trim()) {
    chat.value.title = rename.value.trim()
    a.save(chat.value)
  }
  editing.value = false
}
const confirmation = ref<InstanceType<typeof ConfirmDialog>>()
async function remove() {
  const target = chat.value
  if (await confirmation.value?.ask('删除对话', '删除本机 AWH 对话记录？此操作不会删除 CLI 或服务商保留的记录。'))
    await a.remove(target)
}
function retry(index: number) {
  const row = chat.value.messages[index]
  chat.value.text = row.ask
  chat.value.files = row.files.map((f) => ({ ...f }))
  if (!row.files.length) submit()
}
</script>

<template>
  <section class="agent" :class="{ small: compact }">
    <ConfirmDialog v-if="!compact" ref="confirmation" />
    <button
      v-if="!compact && history"
      class="dismiss"
      aria-label="收起会话列表"
      @click="history = false"
    ></button>
    <aside v-if="!compact && history" class="history">
      <button
        title="新对话"
        class="btn new"
        @click="openChat()"
      >
        <I name="edit" :size="17" />新建对话
      </button>
      <label class="r"><I name="search" :size="17" /><input v-model="filter" placeholder="搜索对话" /></label>
      <div class="scroll sp">
        <section v-for="[label, rows] in groups" :key="label">
          <div class="group">{{ label }}</div>
          <button
            v-for="row in rows"
            :key="row.id"
            class="r topic"
            :class="{ active: chat === row }"
            @click="openChat(row)"
          >
            <span class="sp">
              <span class="cut">{{ row.title }}</span>
              <small class="cut muted">{{ a.modelLabel(row) }}</small>
            </span>
            <span v-if="row.running" class="dot"></span>
            <I v-else-if="chat === row" name="more" :size="16" />
          </button>
        </section>
      </div>
      <button class="r settings" @click="s.show('model')"><I name="settings" :size="17" />模型连接</button>
    </aside>
    <div class="chat" :class="{ welcome }" :key="chat.id">
      <div v-if="compact" class="chat-tools r">
        <button class="sm" title="新对话" @click="a.start()"><I name="edit" :size="16" />新对话</button>
        <button class="sm" title="模型设置" @click="s.show('model')">
          <I name="settings" :size="16" />模型设置
        </button>
        <button title="在智能体中打开" @click="a.enter(chat)"><I name="expand" :size="16" /></button>
      </div>
      <div v-else class="toolbar r">
        <button title="切换会话列表" @click="history = !history"><I name="panel" /></button>
        <input
          v-if="editing"
          v-model="rename"
          aria-label="对话标题"
          maxlength="60"
          autofocus
          @keydown.enter="commitTitle"
          @keydown.esc.stop="editing = false"
        />
        <b v-else class="cut">{{ chat.title || '新建对话' }}</b>
        <button v-if="editing" class="blue" @click="commitTitle">保存</button>
        <span class="sp"></span>
        <button v-if="!history" title="新对话" @click="a.start()"><I name="edit" /></button>
        <button popovertarget="chat-menu" title="对话选项"><I name="more" /></button>
        <div
          popover="auto"
          id="chat-menu"
          class="menu-panel"
          @click="($event.currentTarget as HTMLElement).hidePopover()"
        >
          <button @click="a.start()"><I name="plus" />新建无引用对话</button>
          <button :disabled="!chat.messages.length" @click="editTitle"><I name="edit" />重命名</button>
          <button :disabled="!chat.messages.length || !!chat.running" @click="remove">
            <I name="close" />删除对话
          </button>
        </div>
      </div>
      <div class="body">
        <FileCenter
          v-if="picking"
          picker
          :focus="focus"
          @close="closePicker()"
        />
        <div v-else-if="welcome" class="greeting">
          <I name="spark" class="blue" :size="compact ? 28 : 48" />
          <h2>{{ routine && chat.tools ? '想养成什么习惯？' : '今天想做点什么？' }}</h2>
          <div class="r shortcuts">
            <button v-if="!compact" class="btn" @click="pick()">
              <I class="blue" name="folder" :size="16" />引用文件
            </button>
            <button v-if="a.canSchedule" class="btn" @click="a.send(chat, true)">
              <I name="calendar" :size="16" />帮我安排今天的工作
            </button>
            <button v-if="routine && chat.tools && !chat.text" class="btn" @click="habitExample">
              <I name="spark" class="blue" :size="16" />每周练三次吉他
            </button>
            <button v-if="!compact" class="btn" @click="s.show('create')"><I name="tasks" :size="16" />创建清单</button>
          </div>
        </div>
        <div
          v-else
          class="thread scroll sp"
          ref="area"
          @scroll="area && (following = area.scrollHeight - area.scrollTop - area.clientHeight < 60)"
        >
          <div v-for="(msg, index) in chat.messages" :key="index" class="message">
            <div class="bubble">
              <div v-if="msg.files.length" class="r refs">
                <button v-for="f in msg.files" :key="f.path" :title="f.path" @click="openFile(f)">
                  <I name="file" :size="15" class="blue" />{{ sourceName(f, msg.files) }}
                </button>
              </div>
              {{ msg.ask }}
            </div>
            <div class="reply r">
              <I class="blue" name="spark" :size="20" />AWH 助手
              <span v-if="msg.model" class="cut muted" :title="msg.model">{{ msg.model }}</span>
              <time class="muted">{{ new Date(msg.time).toTimeString().slice(0, 5) }}</time>
            </div>
            <details v-if="msg.tool" class="response-tools">
              <summary>{{ appName }} · {{ msg.appHash ? '等待确认' : '操作详情' }}</summary>
              <code>{{ msg.tool }}</code>
              <div v-if="msg.status === 'error'">处理失败</div>
              <div v-else-if="msg.tool === 'plan_find_tasks'">已在本机查询，结果未发送给模型。</div>
              <div v-else-if="msg.date">已写入 {{ msg.date }}</div>
              <div v-else-if="msg.change || msg.draft?.length">尚未写入工作规划</div>
            </details>
            <p v-if="msg.appHash && !compact" class="muted">请在「{{ appName }}」的助手侧栏中确认。</p>
            <RoutineProposal
              v-else-if="routine && msg.appCall?.tool === createHabitTool"
              v-model:args="msg.appCall.args"
              :busy="!!chat.running"
              @confirm="a.confirm(chat, msg)"
              @cancel="a.cancel(chat, msg, '已取消，未创建习惯。')"
            />
            <div v-else-if="msg.appCall" class="chatcard app-call">
              <b>{{ appName }} · {{ toolDescription(msg.appCall.tool) }}</b>
              <div v-for="(value, key) in msg.appCall.args" :key="key">{{ key }}　{{ value }}</div>
              <button class="btn primary" :disabled="!!chat.running" @click="a.confirm(chat, msg)">确认执行</button>
              <button class="btn" :disabled="!!chat.running" @click="a.cancel(chat, msg, '已取消，未执行操作。')">取消</button>
            </div>
            <TaskProposal
              v-else-if="msg.change"
              :change="msg.change"
              :busy="!!chat.running"
              :error="msg.error"
              @confirm="a.confirm(chat, msg)"
              @cancel="a.cancel(chat, msg, '已取消，工作规划未更改。')"
            />
            <div v-else-if="msg.status === 'chat'" class="answer markdown" v-html="md.render(msg.answer)" />
            <div v-else class="answer" role="status">
              {{ msg.answer || (msg.status === 'pending' ? '正在处理…' : '') }}
            </div>
            <span v-if="msg.status === 'stopped'" class="muted">已停止</span>
            <div v-if="compact && msg.draft?.length" class="chatcard">
              <b>今日日程草稿 · {{ msg.draft.length }} 项</b>
              <div class="evt" v-for="e in msg.draft" :key="e.id">
                <span class="stripe"></span>
                <div>
                  <div class="sm">{{ e.time }} – {{ e.end }}</div>
                  <b>{{ e.title }}</b>
                </div>
              </div>
              <div v-if="msg.error" role="alert">{{ msg.error }}</div>
              <button class="btn primary" :disabled="!!chat.running" @click="a.confirm(chat, msg)">
                确认更新任务时间
              </button>
              <button class="btn" :disabled="!!chat.running" @click="a.cancel(chat, msg, '已取消排程。')">
                取消
              </button>
            </div>
            <button v-if="msg.date && s.enabled('plan')" class="blue" @click="openPlan(msg.date)">
              在工作规划中查看
            </button>
            <div
              v-if="msg.status === 'chat' || msg.status === 'error' || msg.status === 'stopped'"
              class="r response-tools"
            >
              <details v-if="msg.files.length">
                <summary>{{ msg.files.length }} 个引用来源</summary>
                <button v-for="f in msg.files" :key="f.path" @click="openFile(f)">{{ f.path }}</button>
              </details>
              <button title="复制" @click="copy(msg.answer)"><I name="copy" :size="16" /></button>
              <button
                v-for="(code, k) in msg.answer.matchAll(/\x60\x60\x60[^\n]*\n([\s\S]*?)\x60\x60\x60/g)"
                :key="k"
                @click="copy(code[1])"
              >
                复制代码 {{ k + 1 }}
              </button>
              <button title="重试" :disabled="!!chat.running || !!chat.text.trim()" @click="retry(index)">
                <I name="refresh" :size="16" />
              </button>
            </div>
          </div>
        </div>
        <form class="compose" @submit.prevent="submit">
          <div v-if="chat.files.length" class="r refs">
            <span v-for="f in chat.files" :key="f.path">
              <button :title="f.path" @click="pick(f)" type="button">
                <I name="file" class="blue" :size="15" />{{ sourceName(f, chat.files) }}
              </button>
              <button
                type="button"
                title="固定到本对话"
                :class="{ blue: f.pinned }"
                @click="f.pinned = !f.pinned"
              >
                <I name="pin" :size="14" />
              </button>
              <button
                type="button"
                title="移除引用"
                @click="removeFile(f)"
              >
                <I name="close" :size="14" />
              </button>
            </span>
            <small v-if="fileSize">{{ fileSize }} 字符</small>
          </div>
          <textarea
            ref="input"
            rows="2"
            v-model="chat.text"
            aria-label="输入消息"
            :placeholder="routine && chat.tools ? '描述想养成的习惯，例如每天睡前阅读' : hasMenu ? '输入消息，使用 @ 引用文件，/ 选择操作' : '输入消息，使用 @ 引用文件'"
            @input="changeText"
            @keydown.enter.exact.prevent="!$event.isComposing && submit()"
          />
          <div class="r choices">
            <button
              class="plus"
              type="button"
              :title="compact ? '在智能体中引用文件' : '引用文件'"
              @click="pick()"
            >
              <I name="plus" />
            </button>
            <button v-if="hasMenu" class="r" type="button" @click="tools = !tools">
              <I name="filter" :size="16" />工具<I name="down" :size="13" />
            </button>
            <ModelPicker :compact="compact" />
            <span class="sp"></span>
            <button
              v-if="chat.running && chat.running !== 'saving'"
              type="button"
              class="send"
              title="停止生成"
              @click="a.stop(chat)"
            >
              <span class="stop"></span>
            </button>
            <button
              v-else
              class="send"
              title="发送"
              :disabled="!chat.text.trim() || tooLong || picking || !!chat.running"
            >
              <I name="arrow" />
            </button>
          </div>
          <div v-if="hasMenu && tools" class="r choices tools">
            <label v-if="a.tools.length"><input type="checkbox" v-model="chat.tools" />{{ appName }}工具</label>
            <button
              v-if="a.canSchedule"
              type="button"
              @click="runTool(true)"
            >
              本地排程
            </button>
            <button
              v-if="!compact"
              type="button"
              @click="runTool(false)"
            >
              创建清单
            </button>
          </div>
          <div v-if="tooLong">内容过长，请减少文件或选择片段。</div>
          <div v-else-if="chat.warning === 'confirm' && a.connection" class="consent">
            将 {{ chat.files.length }} 个文件的所选内容发送至 {{ a.connection.url || a.connection.name }}。CLI 或服务商可能保留记录。
            <button type="button" class="blue" @click="a.send(chat, false, true)">确认发送</button>
            <button type="button" @click="chat.warning = ''">取消</button>
          </div>
          <div v-else-if="chat.warning">
            {{ chat.warning }} <button type="button" class="blue" @click="s.show('model')">模型设置</button>
          </div>
        </form>
      </div>
    </div>
  </section>
</template>
<style scoped>
.agent {
  display: flex;
  flex: 1;
  min-height: 0;
  min-width: 0;
  position: relative;
  container-type: inline-size;
}
.history {
  flex: none;
  width: 232px;
  background: color-mix(in srgb, var(--bar) 58%, var(--paper));
  border-right: 1px solid var(--border);
  padding: 20px 14px 10px;
  display: flex;
  flex-direction: column;
}
.history .new {
  color: var(--blue);
  height: 40px;
  gap: 9px;
}
.history label,
.settings,
.topic {
  gap: 10px;
  padding: 0 12px;
  height: 39px;
  border-radius: 9px;
  color: var(--secondary);
}
.history label {
  margin: 8px 0 0;
}
.history input {
  width: 100%;
  border: none;
  background: transparent;
  padding: 5px 0;
}
.group {
  padding: 21px 0 7px 12px;
  font-size: 12px;
  color: var(--muted);
}
.topic {
  height: 55px;
  width: 100%;
  margin-bottom: 2px;
  color: inherit;
}
.topic .sp {
  min-width: 0;
}
.topic .cut {
  display: block;
}
.topic small {
  font-size: 12px;
  margin-top: 3px;
}
.topic.active,
.topic:hover {
  background: var(--tint);
  color: var(--blue);
}
.settings {
  border-top: 1px solid var(--border);
  padding-top: 10px;
  height: 46px;
  border-radius: 0;
}
.chat {
  min-width: 0;
  color: inherit;
  padding: 0 24px 24px;
}
.toolbar {
  height: 64px;
  flex: none;
  gap: 14px;
  font-size: 16px;
  color: var(--secondary);
}
.toolbar b {
  color: color-mix(in srgb, currentColor 50%, var(--ink, #1e2837));
  font-weight: 600;
}
.night .toolbar b {
  color: inherit;
}
.toolbar [popovertarget] {
  anchor-name: --chat-menu;
}
#chat-menu {
  margin: 0;
  inset: auto;
  position-anchor: --chat-menu;
  top: anchor(bottom);
  right: anchor(right);
  min-width: 174px;
  font-size: 14px;
}
#chat-menu button {
  gap: 9px;
  display: flex;
  width: 100%;
  align-items: center;
  padding: 0 10px;
}
.body {
  margin: 0 auto;
  max-width: 820px;
  display: flex;
  flex-direction: column;
  flex: 1;
  width: 100%;
  min-height: 0;
}
.welcome .body {
  max-width: 756px;
  justify-content: center;
  padding-bottom: min(15vh, 150px);
  overflow: auto;
}
.greeting {
  text-align: center;
  margin-bottom: 29px;
}
.greeting > .blue {
  filter: drop-shadow(0 5px 17px #538cff40);
}
h2 {
  font-size: 27px;
  margin: 14px 0 19px;
}
.shortcuts {
  justify-content: center;
  gap: 12px;
  flex-wrap: wrap;
}
.shortcuts .btn {
  font-size: 13px;
  color: var(--secondary);
  border-radius: 10px;
}
.shortcuts .btn:nth-child(2) svg {
  color: #199168;
}
.shortcuts .btn:last-child svg {
  color: #8065cf;
}
.bubble {
  white-space: pre-wrap;
  margin: 20px 0 22px;
  font-size: 15px;
}
.reply {
  font-size: 15px;
}
.reply span,
.reply time {
  font-size: 12px;
  font-weight: 400;
}
.answer {
  font-size: 15.5px;
  overflow-wrap: anywhere;
  line-height: 1.75;
}
.markdown {
  white-space: normal;
}
.markdown :deep(> :first-child) {
  margin-top: 0;
}
.markdown :deep(> :last-child) {
  margin-bottom: 0;
}
.markdown :deep(pre),
.markdown :deep(table) {
  display: block;
  overflow: auto;
  max-width: 100%;
  background: var(--bar);
  padding: 12px;
  border-radius: 10px;
}
.markdown :deep(td),
.markdown :deep(th) {
  padding: 6px 10px;
  border: 1px solid var(--border);
}
.response-tools {
  gap: 14px;
  font-size: 12px;
  color: var(--muted);
  margin-top: 9px;
  flex-wrap: wrap;
}
.response-tools summary {
  cursor: pointer;
}
.response-tools details button {
  display: block;
}
.agent:not(.small) .answer,
.agent:not(.small) .response-tools,
.agent:not(.small) .chatcard {
  margin-left: 29px;
}
.chatcard {
  margin-top: 0;
  max-width: 540px;
}
.app-call {
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.app-call > div {
  margin: 8px 0;
}
.compose {
  border-color: var(--border);
  border-radius: 20px;
  padding: 16px;
  box-shadow: 0 4px 16px #2850ac0c;
}
.compose textarea {
  font-size: 15px;
  line-height: 1.5;
  min-height: 46px;
  field-sizing: content;
  max-height: 125px;
  flex: none;
}
.compose .choices {
  color: var(--secondary);
  gap: 12px;
  font-size: 13.5px;
  flex-wrap: wrap;
}
.choices .r {
  gap: 5px;
}
.choices .plus,
.choices .send {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  display: grid;
  place-items: center;
}
.plus {
  border: 1px solid var(--border);
}
.stop {
  height: 11px;
  width: 11px;
  background: white;
  border-radius: 2px;
}
.refs {
  gap: 7px;
  flex-wrap: wrap;
  max-height: 100px;
  overflow: auto;
}
.refs > span,
.refs > button {
  display: flex;
  gap: 5px;
  align-items: center;
  border-radius: 8px;
  padding: 4px 9px;
  background: var(--paper);
  border: 1px solid var(--border);
  font-size: 12.5px;
  color: var(--secondary);
  max-width: 100%;
}
.refs button {
  overflow-wrap: anywhere;
}
.refs svg {
  margin-right: 3px;
}
.bubble .refs {
  margin-bottom: 8px;
}
.consent {
  overflow-wrap: anywhere;
}
.consent button {
  margin-left: 8px;
}
.small .chat {
  padding: 0 16px 16px;
}
.small .choices {
  gap: 5px;
  font-size: 12px;
}
.small .compose {
  padding: 10px;
}
.small h2 {
  font-size: 18px;
}
.small .body {
  padding-bottom: 0;
}
.small .greeting {
  margin: auto;
}
.small .answer,
.small .bubble,
.small textarea {
  font-size: 14px;
}
.small .shortcuts {
  flex-direction: column;
}
.dismiss {
  display: none;
}
@container (max-width:900px) {
  .dismiss {
    display: block;
    position: absolute;
    inset: 64px 0 0;
    z-index: 2;
  }
  .history {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    z-index: 3;
    background: var(--paper);
    box-shadow: 5px 0 18px #17284a12;
  }
  .history + .chat .toolbar {
    padding-left: 230px;
  }
  .history + .chat .body {
    pointer-events: none;
    opacity: 0.55;
  }
}
@media (max-height: 720px) {
  .welcome .body {
    padding-bottom: 16px;
  }
  .chat {
    padding-bottom: 14px;
  }
}
</style>
