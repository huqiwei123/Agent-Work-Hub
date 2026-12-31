<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { assistantToken } from '../../packages/shared/collaboration'
import CollaborationCard from './CollaborationCard.vue'
import ChatReply from './ChatReply.vue'
import ChatTool from './ChatTool.vue'
import { FilePenLine, Globe, Pencil, TextSelect } from 'lucide-vue-next'
import I from '../../packages/ui/Icon.vue'
import { useHub, call } from './store'
import { errorText, fileReference, useAgent } from './agent'
import ChatHistory from './ChatHistory.vue'
import BranchButton from '../../packages/ui/BranchButton.vue'
import ChatTitleEditor from './ChatTitleEditor.vue'
import AssistantBadge from './AssistantBadge.vue'
import { type LibraryFile, type NoteChoice, type Source, chatInput, contextLimit, selectionLines, sourceName } from '../../packages/shared/agent'
import { activeReferences, noteReference, referenceToken } from './noteReferences'
import TaskProposal from './TaskProposal.vue'
import RoutineProposal from './RoutineProposal.vue'
import BoardProposal from './BoardProposal.vue'
import NotebookProposal from './NotebookProposal.vue'
import MapProposal from './MapProposal.vue'
import { createBoardTool } from '../../apps/whiteboard/draft'
import { createHabitTool } from '../../packages/shared/routineDraft'
import ConfirmDialog from './ConfirmDialog.vue'
import ChatAttachments from './ChatAttachments.vue'
import ChatImageTag from './ChatImageTag.vue'
import FileCenter from './FileCenter.vue'
import ComposerMenu from './ComposerMenu.vue'
import ComposerText from './ComposerText.vue'
import { slashToken, toolOptions } from './toolCommands'
import ModelPicker from './ModelPicker.vue'
import VoiceInput from './VoiceInput.vue'
import ConversationRail from '../../packages/ui/ConversationRail.vue'

const props = defineProps<{ compact?: boolean; floating?: boolean }>()
const s = useHub(),
  a = useAgent()
const chat = computed(() => a.selected)
const railEntries = computed(() => chat.value.messages.map((message, i) => ({
  id: message.time + '-' + i,
  title: message.ask || message.files[0]?.path || '附件',
  preview: (message.answer || message.progress || '').slice(0, 400),
})))
const reader = computed(() => Boolean(props.compact && a.reader))
const pdf = computed(() => reader.value && s.sidebarId === 'pdf')
const notebook = computed(() => reader.value && s.sidebarId === 'notebook')
const browser = computed(() => reader.value && s.sidebarId === 'browser')
const assistantName = computed(() => notebook.value ? '笔记助手' : '阅读助手')
function askExample(question: string) {
  chat.value.text = question
  submit()
}
const routine = computed(() => props.compact && s.sidebarApp?.builtin && s.sidebarApp.id === 'routine')
const whiteboard = computed(() => props.compact && s.sidebarApp?.builtin && s.sidebarApp.id === 'whiteboard')
const mapTools = computed(() => props.compact ? a.tools.flatMap(tool =>
  typeof tool !== 'string' && tool.preview === 'mindmap' ? [tool.name] : []) : [])
function fillExample(prompt: string) {
  chat.value.text = prompt
  input.value?.focus()
}
const appName = computed(() => s.find(chat.value.app)?.name || chat.value.app || '工作规划')
function toolDescription(name: string) {
  const tool = a.tools.find(t => typeof t !== 'string' && t.name === name)
  return typeof tool === 'object' ? tool.description : name
}
const area = ref<HTMLElement>(),
  input = ref<HTMLTextAreaElement>()
const dictating = ref(false)
watch(() => s.token, () => { if (reader.value) input.value?.focus() }, { flush: 'post' })
const narrow = window.matchMedia('(max-width: 1120px)')
const history = ref(!props.compact && !narrow.matches)
const historyToggle = ref<HTMLButtonElement>()
const sideHistory = ref<HTMLElement>()
function closeSideHistory(event: KeyboardEvent) {
  if (!reader.value || !history.value || event.isComposing || event.defaultPrevented) return
  event.stopPropagation()
  event.preventDefault()
  sideHistory.value?.hidePopover()
  historyToggle.value?.focus()
}
function historyVisibility(event: ToggleEvent) {
  history.value = event.newState === 'open'
}
function resize() {
  if (!props.compact) history.value = !narrow.matches
}
narrow.addEventListener('change', resize)
onUnmounted(() => narrow.removeEventListener('change', resize))
const chatHistory = ref<InstanceType<typeof ChatHistory>>()
const editing = ref(false)
const picking = ref(false),
  focus = ref<Source>()
const menu = ref<InstanceType<typeof ComposerMenu>>()
const match = ref<{ token: string; start: number }>()
const attaching = ref(false)
const branchBusy = computed(() => dictating.value || attaching.value || drops.value?.busy ||
  (chat.value.inherited ? chat.value.running === 'saving' : !!chat.value.running))
const drops = ref<InstanceType<typeof ChatAttachments>>()
const cli = computed(() => !reader.value && a.connection?.kind !== 'api' ? a.connection : undefined)
const commands = computed(() => props.compact ? a.tools : [])
const options = computed(() => s.sidebarApp ? toolOptions(s.sidebarApp, commands.value) : [])
const placeholder = computed(() => {
  if (chat.value.running && chat.value.messages.at(-1)?.status === 'pending') return '输入补充或修正，按 Enter 立即发送'
  if (props.floating) {
    if (reader.value && !a.reading) return browser.value ? '打开网页后即可提问' : pdf.value ? '打开 PDF 后即可提问'
      : notebook.value ? '打开普通笔记或文件夹后即可提问' : '打开文章后即可提问'
    return commands.value.length || cli.value ? '提出修改要求、@ 提及文件、输入 / 运行命令' : '提出问题、@ 提及文件'
  }
  if (browser.value) return '划选网页文字自动引用，右键引用图片，$ 引用文件'
  if (notebook.value) return '输入消息，$ 引用笔记或文件，@ 助手' + (commands.value.length ? '，/ 工具' : '')
  if (commands.value.length) return '输入消息，$ 文件，@ 助手，/ 工具' + (cli.value ? '或技能' : '')
  if (reader.value) return '向' + assistantName.value + '提问，$ 引用文件'
  if (props.compact) return '输入消息，$ 引用文件，@ 选择助手'
  return '输入消息，$ 或 @ 引用文件' + (cli.value ? '，/ 引用技能' : '')
})
watch(cli, () => { match.value = undefined })
const welcome = computed(() => !chat.value.messages.length && !picking.value)
const fileSize = computed(() => chat.value.files.reduce((size, f) => size + f.end - f.start, 0))
const used = computed(() => fileSize.value + chat.value.text.length +
  chat.value.attachments.reduce((size, file) => size + file.text.length, 0))
const usage = computed(() => Math.round(100 * used.value / contextLimit))
const tooLong = computed(() => used.value > contextLimit)
let following = true
function scroll() {
  if (area.value && following) area.value.scrollTop = area.value.scrollHeight
}
watch(
  () => chat.value.id,
  () => {
    if (props.compact) history.value = false
    picking.value = !props.compact && a.pendingPicker
    if (picking.value) a.pendingPicker = false
    editing.value = false
    match.value = undefined
    following = true
    nextTick(() => {
      scroll()
      if (!props.floating && (!props.compact || !s.pair || document.hasFocus())) input.value?.focus()
    })
  },
  { immediate: true }
)
watch(() => {
  const last = chat.value.messages.at(-1)
  return [last?.answer, last?.steps?.length, last?.progress, last?.proposals?.length]
}, scroll, { flush: 'post' })
watch(
  () => [chat.value.running, chat.value.messages.length],
  () => {
    if (chat.value.running) following = true
    scroll()
  },
  { flush: 'post' }
)
function pick(file?: Source) {
  match.value = undefined
  focus.value = file
  picking.value = true
}
function changeText(event: Event) {
  chat.value.warning = ''
  const field = event.target as HTMLTextAreaElement
  if (chat.value.skill && field.value.split(/\s/, 1)[0] !== chat.value.skill) chat.value.skill = undefined
  const end = field.selectionStart
  const prefix = field.value.slice(0, end)
  const slash = slashToken(prefix)
  if (notebook.value && chat.value.noteReferences.length)
    chat.value.noteReferences = activeReferences(field.value, chat.value.noteReferences)
  const token = slash && (commands.value.length || (cli.value && slash === prefix))
    ? slash : referenceToken(prefix, chat.value.skill) || assistantToken(prefix, s.loaded, props.compact ? s.sidebarId : undefined)
  match.value = !picking.value && token ? { token, start: end - token.length } : undefined
}
function keyDown(event: KeyboardEvent) {
  if (event.isComposing || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return
  const field = input.value
  if (notebook.value && event.key === 'Backspace' && field && field.selectionStart === field.selectionEnd) {
    const prefix = field.value.slice(0, field.selectionStart)
    const row = chat.value.noteReferences.find(ref => prefix.endsWith(ref.token) || prefix.endsWith(ref.token + ' '))
    if (row) field.setSelectionRange(prefix.lastIndexOf(row.token), field.selectionEnd)
  }
  if (!menu.value?.handleKey(event) && event.key === 'Enter') {
    event.preventDefault()
    submit()
  }
}
async function choose(name: string, file?: LibraryFile, tool?: string, note?: NoteChoice) {
  if (!match.value || attaching.value) return
  const { start, token } = match.value
  match.value = undefined
  const target = chat.value
  const original = target.text
  if (file) {
    attaching.value = true
    try {
      const ref = await fileReference(file, confirmation.value!.ask)
      if (!ref || chat.value !== target || original !== target.text || !input.value) return
      target.files.push(ref)
    } catch (e) {
      return s.toast(errorText(e))
    } finally {
      attaching.value = false
    }
  }
  if (note) {
    if (!notebook.value || !token.startsWith('$') || target.noteReferences.some(n => n.id === note.id)) return
    const ref = noteReference(note, target.noteReferences)
    target.noteReferences.push(ref)
    name = ref.token
  }
  const insert = file ? '' : name + ' '
  if (!file && !note && !name.startsWith('@')) {
    if (!tool) target.skill = name
    else if (start === 0) target.skill = undefined
  }
  target.text = original.slice(0, start) + insert + original.slice(start + token.length)
  const cursor = start + insert.length
  nextTick(() => {
    input.value?.focus()
    input.value?.setSelectionRange(cursor, cursor)
  })
}
function submit() {
  if (tooLong.value || picking.value || dictating.value || attaching.value || drops.value?.busy) return
  match.value = undefined
  if (!props.compact && !chat.value.attachments.length && !chat.value.files.length && a.fileSearch(chat.value.text)) {
    chat.value.text = ''
    pick()
    return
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
function collapseHistory() {
  if (props.compact) sideHistory.value?.hidePopover()
  else if (narrow.matches) history.value = false
}
const confirmation = ref<InstanceType<typeof ConfirmDialog>>()
function retry(index: number) {
  const row = chat.value.messages[index]
  chat.value.text = row.ask
  chat.value.skill = row.skill
  chat.value.files = row.files.map((f) => ({ ...f }))
  chat.value.noteReferences = row.noteReferences?.slice() ?? []
  if (chat.value.web) chat.value.web.selection = row.quote ?? ''
  if (!row.files.length) submit()
}
</script>

<template>
  <section class="agent" :class="{ small: compact }" v-on="!picking && drops ? drops.events : {}">
    <ConfirmDialog ref="confirmation" />
    <button
      v-if="!compact && history && !chat.inherited"
      class="dismiss"
      aria-label="收起会话列表"
      @click="history = false"
    ></button>
    <ChatHistory
      v-if="!compact"
      ref="chatHistory"
      :open="history && !chat.inherited"
      :reader="false"
      @choose="collapseHistory"
      @rename="editing = true"
    />
    <div class="chat" :class="{ welcome }" :key="chat.id" @keydown.esc="closeSideHistory">
      <div v-if="chat.inherited && !floating" class="r branch-bar" :class="compact ? 'chat-tools' : 'toolbar'">
        <BranchButton :inherited="chat.inherited.length" :disabled="branchBusy" @click="a.toggleBranch" />
        <span class="cut">已继承 {{ chat.inherited.length }} 轮 · 关闭后丢弃</span>
      </div>
      <div v-else-if="compact && !floating" class="chat-tools r">
        <button class="sm" title="新对话" @click="a.start()"><I name="edit" :size="16" />新对话</button>
        <BranchButton :disabled="branchBusy" @click="a.toggleBranch" />
        <template v-if="reader">
          <button ref="historyToggle" class="sm" :title="browser ? '离开此网页后清除对话' : notebook ? '当前范围的对话' : '本文对话'"
            :aria-expanded="history" aria-controls="side-history" popovertarget="side-history">
            <I name="history" :size="16" />{{ browser ? '临时对话' : '历史对话' }}
            <I name="down" class="history-chevron" :size="13" />
          </button>
          <template v-if="chat.messages.length">
            <button class="sm" popovertarget="reader-delete" :disabled="!!chat.running">删除对话</button>
            <div id="reader-delete" popover="auto" class="menu-panel" role="alertdialog" aria-label="删除对话" @keydown.esc.stop>
              <b>{{ browser ? '删除当前网页对话？' : notebook ? '删除当前笔记对话？' : '删除当前阅读对话？' }}</b>
              <p class="muted">仅删除本机记录，服务商保留的记录不受影响。</p>
              <div class="r fields">
                <span class="sp"></span>
                <button class="btn" popovertarget="reader-delete" popovertargetaction="hide" autofocus>取消</button>
                <button class="btn" :disabled="!!chat.running" @click="a.remove(chat)">
                  <span class="danger">确认删除</span>
                </button>
              </div>
            </div>
          </template>
        </template>
      </div>
      <div v-if="!floating && !chat.inherited && (!compact || chat.messages.length)" class="toolbar r">
        <button v-if="!compact" title="切换会话列表" @click="history = !history"><I name="panel" /></button>
        <ChatTitleEditor v-if="editing" :chat="chat" @close="editing = false" />
        <button v-else-if="chat.messages.length" class="r chat-title" title="重命名当前对话" @click="editing = true">
          <b class="cut" :title="chat.title">{{ chat.title }}</b>
          <Pencil :size="14" />
        </button>
        <b v-else class="cut">新建对话</b>
        <template v-if="!compact">
          <span class="sp"></span>
          <BranchButton :disabled="branchBusy" @click="a.toggleBranch" />
          <button v-if="!history" title="新对话" @click="a.start()"><I name="edit" /></button>
          <button class="chat-options" title="对话选项" @click="chatHistory?.showMenu($event)"><I name="more" /></button>
        </template>
      </div>
      <template v-if="reader && !floating">
        <div class="history-anchor"></div>
        <div id="side-history" ref="sideHistory" popover="auto" @beforetoggle="historyVisibility">
          <ChatHistory v-if="history" open reader @choose="collapseHistory" />
        </div>
      </template>
      <div class="body">
        <FileCenter
          v-if="picking"
          picker
          :focus="focus"
          @close="closePicker()"
        />
        <div v-else-if="welcome" v-show="!floating" class="greeting">
          <AssistantBadge v-if="compact && s.sidebarApp" :app="s.sidebarApp" :size="42" icon-only />
          <I v-else name="spark" class="blue" :size="48" />
          <h2 v-if="chat.inherited">想沿着哪个方向继续聊？</h2>
          <h2 v-else-if="browser">{{ !a.reading ? '打开网页后即可提问' : chat.web?.selection ? '想了解这段话的什么？' : '想了解这个网页的什么？' }}</h2>
          <h2 v-else-if="notebook">{{ !a.reading ? '打开普通笔记、文件夹或全部文档' : a.reading.count === 0 ? '想写一篇什么笔记？' : a.reading.count ? '想从笔记中找什么？' : a.reading.selection ? '想怎么处理选中的内容？' : '想怎样处理这篇笔记？' }}</h2>
          <h2 v-else-if="pdf">{{ !a.reading ? '打开 PDF 后即可提问' : a.reading.selection ? '想了解选中内容的什么？' : '想了解这份 PDF 的什么？' }}</h2>
          <h2 v-else-if="reader">{{ !a.reading ? '打开一篇文章开始提问' : a.reading.selection ? '想了解这段话的什么？' : '想了解这篇文章的什么？' }}</h2>
          <h2 v-else-if="whiteboard">想画点什么？</h2>
          <h2 v-else-if="mapTools.length">想把什么画成导图？</h2>
          <h2 v-else>{{ routine ? '想养成什么习惯？' : '今天想做点什么？' }}</h2>
          <div v-if="!chat.inherited" class="r shortcuts" :inert="dictating">
            <button v-if="notebook && a.reading && !chat.text" class="btn" @click="fillExample('帮我新建一篇笔记，内容是')">新建笔记</button>
            <template v-if="notebook && a.reading?.count && !chat.text">
              <button class="btn" @click="fillExample('帮我找出提到以下内容的笔记：')">查找笔记</button>
              <button class="btn" @click="askExample('这些笔记主要涉及哪些主题？按主题归纳并标注来源。')">归纳主题</button>
            </template>
            <template v-else-if="browser && a.reading && !chat.text">
              <button v-if="chat.web?.includePage" class="btn" @click="askExample('概括当前网页的要点')">概括网页</button>
              <button v-if="chat.web?.selection" class="btn" @click="askExample('解释选中的文字')">解释选文</button>
              <button v-if="chat.attachments.some(file => file.image)" class="btn" @click="askExample('解读我选中的图片')">解读图片</button>
            </template>
            <template v-else-if="pdf && a.reading && !chat.text">
              <button v-if="a.reading.selection" class="btn" @click="askExample('请结合上下文解释我选中的内容，并注明页码')">解释选区</button>
              <button v-else class="btn" @click="askExample('概括这份 PDF 的核心观点，注明对应页码')">总结全文</button>
              <button class="btn" @click="askExample('提取关键数据和结论，标明出处页码')">提取要点</button>
            </template>
            <template v-else-if="reader && a.reading && a.reading.count !== 0 && !chat.text">
              <button v-if="notebook" class="btn" @click="fillExample('在这篇笔记末尾追加以下内容')">追加内容</button>
              <button v-if="notebook" class="btn" @click="fillExample(a.reading.selection ? '把选中的文字改为' : '将这篇笔记中的「」替换为「」')">修改文字</button>
              <button v-if="a.reading.selection" type="button" class="btn" @click="askExample('结合上下文解释选中的文字')">解释选文</button>
              <button class="btn" @click="askExample('概括全文的核心观点和依据')">概括全文</button>
              <button v-if="a.reading.pictures" class="btn" @click="askExample('按顺序解读文章配图，说明它们与正文的关系')">解读配图</button>
            </template>
            <button v-if="!compact" class="btn" @click="pick()">
              <I class="blue" name="folder" :size="16" />引用文件
            </button>
            <button v-if="a.canSchedule && !chat.text" class="btn" @click="chat.connection ? askExample('帮我安排今天的工作') : a.send(chat, true)">
              <I name="calendar" :size="16" />帮我安排今天的工作
            </button>
            <button v-if="routine && !chat.text" class="btn" @click="fillExample('帮我创建一个练吉他的习惯，每周一、三、五晚上练 20 分钟，20:30 提醒我')">
              <I name="spark" class="blue" :size="16" />每周练三次吉他
            </button>
            <template v-if="mapTools.length && !chat.text">
              <button class="btn" @click="fillExample('画一张学习摄影的思维导图，分成器材、曝光、构图、后期和实战练习，每个方向展开两层。')">摄影学习导图</button>
              <button class="btn" @click="fillExample('用海洋配色画一张新产品上线时间轴，按六周倒排各阶段的交付物和验收要点。')">产品上线时间轴</button>
              <button class="btn" @click="fillExample('用鱼骨图分析用户流失的可能原因，按获客、体验、价格和服务分类，每类给出三个待验证的假设。')">用户流失鱼骨图</button>
              <button class="btn" @click="fillExample('画一张独立工作室的组织结构图，把产品、研发和运营三个小组分解到具体岗位。')">工作室组织结构图</button>
            </template>
            <template v-if="whiteboard && !chat.text">
              <button class="btn" @click="fillExample('帮我画一张稿件审核流程图，从提交初稿到编辑审稿，审核通过就发布，未通过就退回修改后重新送审。')">画稿件审核流程图</button>
              <button class="btn" @click="fillExample('为新产品上线画一张双侧思维导图，分为目标用户、核心功能、发布计划、效果评估，每个主题展开两层。')">画产品上线思维导图</button>
              <button class="btn" @click="fillExample('画一张电商系统架构图，从左到右展示客户端、网关、订单、支付、库存、消息队列和数据库，标明请求与异步事件。')">设计电商系统架构图</button>
              <button class="btn" @click="fillExample('新建一张产品复盘白板，用六张便签整理值得保留的做法、遇到的问题和下一步行动。')">用便签做产品复盘</button>
            </template>
            <button v-if="!compact" class="btn" @click="s.show('create')"><I name="tasks" :size="16" />创建清单</button>
          </div>
        </div>
        <div
          v-else
          class="thread scroll sp"
          ref="area"
          @scroll="area && (following = area.scrollHeight - area.scrollTop - area.clientHeight < 60)"
        >
          <div v-for="(msg, index) in chat.messages" :key="index" class="message" data-rail-row>
            <div v-if="!index" class="reply r">
              <AssistantBadge v-if="compact && s.sidebarApp" :app="s.sidebarApp" />
              <template v-else><I class="blue" name="spark" :size="20" />AWH 助手</template>
            </div>
            <div class="bubble chat-question">
              <small v-if="msg.quote" class="article-quote muted">{{ msg.quote }}</small>
              <div v-if="msg.files.length" class="r refs">
                <button v-for="f in msg.files" :key="f.id || f.path" class="chat-reference" :title="f.path" @click="openFile(f)">
                  <I name="file" :size="15" /><span class="cut">{{ sourceName(f, msg.files) }}</span>
                  <span v-if="f.selectedLines">已选 {{ f.selectedLines }} 行</span>
                </button>
              </div>
              <ComposerText :text="msg.ask" :source="compact ? s.sidebarId : undefined" :options="options" :skill="msg.skill" :references="msg.noteReferences" />
            </div>
            <ChatReply
              :notebook
              :images="msg.images" :live-images="msg.liveImages" @image-load="scroll"
              @picture="(url, src) => a.loadedPicture(msg, url, src)"
              :steps="msg.steps"
              :pending-since="msg.status === 'pending' && chat.running ? msg.time : undefined"
              :total="msg.totalSeconds"
              :text="msg.answer || (msg.status === 'pending' ? msg.progress || '' : '')"
              :plain="!msg.answer || (msg.status === 'local' && !msg.noteResult) || msg.status === 'error'"
            >
              <div v-if="msg.toolText">{{ msg.toolText }}</div>
              <ChatTool v-if="msg.tool" :name="msg.tool" :detail="msg.normalized || appName" :state="msg.toolState">
                <div v-if="msg.status === 'error'">处理失败</div>
                <div v-else-if="msg.tool === 'plan_find_tasks' && msg.toolState === 'done'">已在本机查询，结果未发送给模型。</div>
                <div v-else-if="msg.date">{{ msg.tool === 'plan_delete_task' ? '已删除' : '已写入' }} {{ msg.date }}</div>
                <div v-else-if="msg.change || msg.draft?.length">尚未写入工作规划</div>
              </ChatTool>
              <h2 v-if="msg.noteResult" class="written-title">{{ msg.noteResult.title }}</h2>
            </ChatReply>
            <small v-if="msg.noteResult" class="muted">{{ msg.noteResult.status }}</small>
            <template v-if="compact">
              <CollaborationCard v-for="(p, i) in msg.proposals" :key="p.ticket" :proposal="p" @state="a.updateProposal(chat, msg, i, $event)" />
            </template>
            <p v-if="!compact && (msg.appHash || msg.proposals?.some(p => !p.result))" class="muted">请在「{{ appName }}」的助手侧栏中确认。</p>
            <RoutineProposal
              v-else-if="routine && msg.appCall?.tool === createHabitTool"
              v-model:args="msg.appCall.args"
              :busy="!!chat.running"
              @confirm="a.confirm(chat, msg)"
              @cancel="a.cancel(chat, msg, '已取消，未创建习惯。')"
            />
            <MapProposal
              v-else-if="msg.appCall && mapTools.includes(msg.appCall.tool)"
              v-model:args="msg.appCall.args"
              :busy="!!chat.running"
              @confirm="a.confirm(chat, msg)"
              @cancel="a.cancel(chat, msg, '已取消，未创建导图。')"
            />
            <BoardProposal
              v-else-if="whiteboard && msg.appCall?.tool === createBoardTool"
              :args="msg.appCall.args"
              :busy="!!chat.running"
              @confirm="a.confirm(chat, msg)"
              @cancel="a.cancel(chat, msg, '已取消，未创建白板。')"
            />
            <NotebookProposal
              v-else-if="notebook && msg.appCall"
              :action="msg.appCall"
              :blank-note="msg.blankNote"
              :busy="!!chat.running"
              @picture="(url, src) => a.loadedPicture(msg, url, src)"
              @confirm="a.confirm(chat, msg, $event)"
              @cancel="a.cancel(chat, msg, '已取消，笔记未更改。')"
            />
            <div v-else-if="msg.query" class="chatcard app-call">
              <b>查询任务</b>
              <div>{{ msg.query.date || '全部日期' }} · {{ msg.query.keyword || '全部标题' }}</div>
              <button class="btn primary" :disabled="!!chat.running" @click="a.confirm(chat, msg)">确认查询</button>
              <button class="btn" :disabled="!!chat.running" @click="a.cancel(chat, msg, '已取消查询。')">取消</button>
            </div>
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
            <div v-if="notebook && msg.sources?.length" class="note-sources">
              <small class="muted">参考笔记 · {{ msg.sources.length }}</small>
              <button v-for="(source, i) in msg.sources" :key="source.id" class="r" :title="source.title"
                @click="call('tell', 'notebook', 'notebook-open-source', source.id)">
                <span class="blue">[{{ i + 1 }}]</span><span class="cut">{{ source.title }}</span>
              </button>
            </div>
            <NotebookProposal
              v-if="notebook && msg.noteReply?.open && msg.noteReply.version === a.reading?.version"
              :action="msg.noteReply.action" :blank-note="msg.blankNote" :busy="!!chat.running"
              @picture="(url, src) => a.loadedPicture(msg, url, src)"
              @confirm="a.writeReply(chat, msg, $event)" @cancel="msg.noteReply.open = false"
            />
            <span v-if="msg.status === 'stopped'" class="muted">{{ msg.redirected ? '已收到后续指示' : '已停止' }}</span>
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
            <button v-if="msg.date && msg.tool !== 'plan_delete_task' && s.enabled('plan')" class="blue" @click="openPlan(msg.date)">
              在工作规划中查看
            </button>
            <div
              v-if="msg.status === 'chat' || msg.status === 'error' || msg.status === 'stopped'"
              class="r response-tools"
            >
              <details v-if="msg.files.length">
                <summary>{{ msg.files.length }} 个引用来源</summary>
                <button v-for="f in msg.files" :key="f.id || f.path" @click="openFile(f)">{{ sourceName(f, msg.files) }}</button>
              </details>
              <div class="reply r">
                <span v-if="msg.model" class="cut muted" :title="msg.model">{{ msg.model }}</span>
                <time class="muted">{{ new Date(msg.time).toTimeString().slice(0, 5) }}</time>
              </div>
              <button v-if="msg.answer" title="复制" @click="copy(msg.answer)"><I name="copy" :size="16" /></button>
              <button v-if="notebook && msg.noteReply && !msg.noteReply.written && msg.noteReply.version === a.reading?.version"
                title="原样写入当前笔记" aria-label="原样写入当前笔记" :disabled="!!chat.running || msg.noteReply.open"
                @click="a.previewReply(msg)"><FilePenLine :size="16" /></button>
              <button title="重试" :disabled="!!chat.running || !!chat.text.trim() || !!chat.attachments.length" @click="retry(index)">
                <I name="refresh" :size="16" />
              </button>
            </div>
          </div>
        </div>
        <ConversationRail v-if="!picking && !floating && chat.messages.length"
          :area="area" :entries="railEntries" :compact="compact" :ephemeral="browser"
          :scope="s.root + ':' + chat.id" />
        <form v-if="floating || !reader || a.reading" class="compose" @submit.prevent="submit">
          <ComposerMenu v-if="match && !dictating" ref="menu" :key="match.token[0] + chat.connection"
            :source="compact ? s.sidebarId : undefined" :assistants-only="reader && !floating"
            :token="match.token" :files="chat.files" :references="chat.noteReferences" :tools="commands" :cli="match.start === 0 ? cli : undefined"
            @choose="choose" @dismiss="match = undefined" />
          <ChatAttachments :key="chat.id" ref="drops" v-model="chat.attachments" @update:model-value="chat.warning = ''"
            @ready="input?.focus()">
            <div v-if="browser && chat.web && a.reading" class="reading-context">
              <button type="button" class="chat-reference web-page" :aria-pressed="chat.web.includePage"
                :title="(chat.web.includePage ? '取消引用网页正文 · ' : '引用网页正文 · ') + a.reading.title"
                @click="chat.web.includePage = !chat.web.includePage; chat.warning = ''">
                <Globe :size="15" aria-hidden="true" />
                <span class="cut">{{ chat.web.includePage ? a.reading.title : '引用网页正文' }}</span>
                <I v-if="chat.web.includePage" name="check" :size="14" />
              </button>
              <span v-if="chat.web.selection" class="chat-reference article-quote" :title="chat.web.selection">
                <TextSelect :size="15" aria-hidden="true" />
                <span class="cut">{{ chat.web.selection }}</span>
                <button type="button" class="remove" title="清除选文" @click="chat.web.selection = ''; chat.warning = ''">
                  <I name="close" :size="14" />
                </button>
              </span>
            </div>
            <div v-else-if="reader && a.reading" class="reading-context">
              <span class="chat-reference" :title="a.reading.title">
                <I :name="a.reading.count !== undefined ? 'folder' : 'file'" :size="15" />
                <span class="cut">{{ pdf && a.reading.selectionOnly ? '仅选区 · ' : pdf ? '全文 · ' : '' }}{{ a.reading.title }}</span>
                <span v-if="a.reading.count !== undefined">· {{ a.reading.count }} 篇</span>
              </span>
              <span v-if="a.reading.selection" class="chat-reference article-quote" :title="a.reading.selection">
                <TextSelect :size="15" aria-hidden="true" />
                {{ pdf ? (a.reading.pictures ? '已框选区域' : '已选文字') : '已选 ' + selectionLines(a.reading.selection) + ' 行' }}
                <button type="button" class="remove" title="清除选文" @click="call('tell', s.sidebarId, s.sidebarId + '-clear-selection')">
                  <I name="close" :size="14" />
                </button>
              </span>
            </div>
            <div v-if="chat.files.length" class="refs">
              <template v-for="f in chat.files" :key="f.id || f.path">
              <ChatImageTag v-if="f.image" :file="f" @remove="removeFile(f)">
                <button type="button" class="pin" title="固定到本对话" :aria-pressed="f.pinned" @click="f.pinned = !f.pinned">
                  <I name="file" :size="15" />
                  <I name="pin" :class="{ blue: f.pinned }" :size="15" />
                </button>
                <button type="button" :aria-label="f.path" @click="pick(f)">图片</button>
              </ChatImageTag>
              <span v-else class="chat-reference">
                <button type="button" class="pin" title="固定到本对话" :aria-pressed="f.pinned" @click="f.pinned = !f.pinned">
                  <I name="file" :size="15" />
                  <I name="pin" :class="{ blue: f.pinned }" :size="15" />
                </button>
                <button type="button" class="r cut" :title="f.path" @click="pick(f)">
                  <span class="cut">{{ sourceName(f, chat.files) }}</span>
                  <span v-if="f.selectedLines">已选 {{ f.selectedLines }} 行</span>
                </button>
                <button type="button" class="remove" title="移除引用" :aria-label="'移除引用 ' + f.path" @click="removeFile(f)">
                  <I name="close" :size="14" />
                </button>
              </span>
              </template>
            </div>
          </ChatAttachments>
          <slot name="floating-tools" :branch-busy="branchBusy" />
          <ComposerText draft :text="chat.text" :source="compact ? s.sidebarId : undefined" :options="options" :skill="chat.skill" :references="chat.noteReferences">
            <textarea
              ref="input"
              :rows="floating ? 1 : 2"
              :disabled="floating && reader && !a.reading"
              v-model="chat.text"
              :readonly="dictating || attaching"
              aria-label="输入消息"
              aria-autocomplete="list"
              :aria-controls="menu?.id"
              :aria-activedescendant="menu?.activeId"
              :placeholder="placeholder"
              @input="changeText"
              @keydown="keyDown"
              @blur="menu?.leave($event)"
              @click="match = undefined"
            />
          </ComposerText>
          <div v-if="!floating" class="r choices" :class="{ dictating }">
            <div class="r model-options">
              <ModelPicker :compact="compact" />
            </div>
            <div class="r composer-actions">
              <span v-if="!reader" class="usage r" :class="{ danger: tooLong }"
                :title="'消息与引用文本 · ' + used + ' / ' + contextLimit + ' 字符'">
                <svg width="17" height="17" viewBox="0 0 20 20" aria-hidden="true">
                  <circle cx="10" cy="10" r="8" pathLength="100" stroke-dasharray="75 100" opacity=".25" />
                  <circle cx="10" cy="10" r="8" pathLength="100" :stroke-dasharray="Math.min(usage, 100) * .75 + ' 100'" />
                </svg>{{ usage }}%
              </span>
              <button
                v-if="!reader"
                class="folder"
                type="button"
                title="引用文件"
                @click="pick()"
              >
                <I name="folder" :size="19" />
              </button>
              <span class="sp"></span>
              <VoiceInput v-if="!chat.running && !picking && !attaching" v-model="dictating" :field="input" />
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
                v-if="!chat.running || chatInput(chat.text, chat.attachments)"
                class="send"
                type="submit"
                :title="chat.running ? '立即发送补充或修正' : '发送'"
                aria-label="发送"
                :disabled="!chatInput(chat.text, chat.attachments) || tooLong || picking || attaching || drops?.busy ||
                  (!!chat.running && (chat.running === 'saving' || chat.messages.at(-1)?.status !== 'pending'))"
              >
                <I name="arrow" />
              </button>
            </div>
          </div>
          <div v-if="tooLong">内容过长，请减少文件或选择片段。</div>
          <div v-else-if="chat.warning">
            {{ chat.warning }} <button v-if="!compact" type="button" class="blue" @click="s.show('model')">模型设置</button>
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
.chat {
  min-width: 0;
  color: inherit;
  padding: 0 24px 24px;
}
.toolbar {
  height: 56px;
  flex: none;
  gap: 14px;
  font-size: 15px;
  color: var(--secondary);
}
.small .toolbar {
  height: 38px;
  font-size: 14px;
}
.branch-bar > span { font-size: 12px; color: var(--secondary) }
.chat-tools { flex-wrap: wrap; row-gap: 2px }
.chat-title {
  min-width: 0;
  gap: 8px;
  min-height: 30px;
}
.chat-title svg {
  flex: none;
}
.toolbar b {
  color: color-mix(in srgb, currentColor 50%, var(--ink, #1e2837));
  font-weight: 600;
}
.night .toolbar b {
  color: inherit;
}
.chat-options {
  anchor-name: --chat-current;
}
.body {
  position: relative;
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
.message {
  padding: 10px 0;
  font-size: 15px;
}
.body > .conversation-rail { --rail-left: 0px; }
.body > .thread:has(+ .conversation-rail) { margin-left: 42px; }
.small .body > .conversation-rail { --rail-left: -10px; }
.small .body > .thread:has(+ .conversation-rail) { margin-left: 16px; }
.message .reply {
  color: light-dark(#925f15, #ebcb8b);
  font-size: 14px;
  margin-bottom: 0;
}
.response-tools .reply {
  font-size: 12px;
  min-width: 0;
  font-weight: 400;
}
.message:not(:hover, :focus-within) .response-tools:not(:has([open])) {
  opacity: 0;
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
  position: relative;
  anchor-name: --composer;
  border-color: var(--border);
  border-radius: 13px;
  padding: 12px 14px;
  box-shadow: 0 4px 16px #2850ac0c;
}
.compose .draft {
  flex: none;
  font-size: 15px;
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}
.compose textarea {
  display: block;
  position: relative;
  min-height: 64px;
  field-sizing: content;
  max-height: 125px;
}
.compose .choices {
  color: var(--secondary);
  flex-wrap: wrap;
  gap: 2px 10px;
  font-size: 13.5px;
}
.model-options {
  min-width: 0;
  max-width: 100%;
  column-gap: inherit;
}
.composer-actions {
  flex: 1 0 auto;
  column-gap: inherit;
}
.usage {
  flex: none;
  gap: 5px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.usage svg {
  fill: none;
  stroke: currentColor;
  stroke-width: 2.4;
  transform: rotate(135deg);
}
.choices.dictating .model-options,
.choices.dictating .composer-actions > :not(.listening) {
  display: none;
}
.choices :deep(.picker) {
  min-width: 0;
  flex-shrink: 1;
  max-width: none;
  gap: 5px;
  padding-inline: 5px;
  background: transparent;
  font-weight: 600;
}
.composer-actions > button {
  flex: none;
}
.choices .folder,
.choices .send {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  display: grid;
  place-items: center;
}
.choices .folder:hover, .choices :deep(.picker:hover) {
  background: var(--menu-hover);
}
.stop {
  height: 11px;
  width: 11px;
  background: white;
  border-radius: 2px;
}
.compose .refs,
.reading-context {
  display: contents;
}
.web-page[aria-pressed=true] {
  color: var(--blue);
  background: color-mix(in srgb, var(--blue) 10%, transparent);
}
.web-page[aria-pressed=false] {
  border: 1px dashed var(--muted);
}
.web-page svg {
  flex: none;
}
.chat-reference .r {
  gap: 5px;
}
.pin:is(:hover, :focus-visible, [aria-pressed="true"]) svg:first-child,
.pin:not(:hover, :focus-visible, [aria-pressed="true"]) svg:last-child {
  display: none;
}
.small > dialog,
.small :deep(.files > dialog) {
  width: calc(100cqw - 24px);
  margin-right: 12px;
}
.bubble .refs {
  gap: 6px;
  flex-wrap: wrap;
  max-height: 100px;
  overflow: auto;
  margin-bottom: 8px;
}
.small .chat {
  padding: 0 16px 16px;
}
.chat-tools > [aria-expanded] {
  padding-inline: 6px;
}
.chat-tools > [aria-expanded=true] {
  color: var(--blue);
  background: var(--tint);
}
[aria-expanded=true] .history-chevron {
  transform: rotate(180deg);
}
.history-anchor {
  flex: none;
  height: 0;
  anchor-name: --history-start;
}
#side-history {
  position: fixed;
  position-anchor: --history-start;
  inset: calc(anchor(bottom) + 6px) auto auto anchor(left);
  width: anchor-size(width);
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 12px;
  background: var(--paper);
  color: inherit;
  box-shadow: 0 8px 24px #10182824, 0 2px 6px #10182814;
}
/* Keep confirmation inside the sidebar, clear of the native article view. */
[popovertarget="reader-delete"].sm {
  anchor-name: --reader-delete;
  margin-inline-start: auto;
}
#reader-delete {
  position-anchor: --reader-delete;
  inset: anchor(bottom) anchor(right) auto auto;
  margin: 4px 0 0;
  width: 300px;
  padding: 15px;
}
#reader-delete p {
  font-size: 13px;
  margin: 6px 0 14px;
}
.small .choices {
  flex-wrap: nowrap;
  column-gap: 5px;
  font-size: 12px;
}
.small .model-options {
  column-gap: 3px;
}
.small .model-options :deep(.quick) {
  padding-inline: 3px;
}
.small .compose {
  padding: 10px;
}
.note-sources {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 3px;
  margin-top: 12px;
}
.note-sources .r {
  gap: 6px;
}
.note-sources button {
  max-width: 100%;
  min-width: 0;
  padding: 5px 8px;
  border-radius: 8px;
  background: var(--paper);
  font-size: 13px;
}
.note-sources button:hover {
  background: var(--menu-hover);
}
.bubble .article-quote {
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
  margin: 5px 0;
  padding-left: 8px;
  border-left: 2px solid var(--blue);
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
.small .message,
.small .draft {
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
    inset: 56px 0 0;
    z-index: 2;
  }
  .agent:not(.small) .dismiss ~ .chat .toolbar {
    padding-left: 234px;
  }
  .dismiss ~ .chat .body {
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
