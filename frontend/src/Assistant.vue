<script setup lang="ts">
import { ref, watch, nextTick, reactive } from 'vue'
import I from '../../packages/ui/Icon.vue'
import { useHub, call } from './store'
import { schedule } from '../../packages/shared/schedule'
import { dayKey, type Item } from '../../packages/shared/model'
import {
  availableTools, findTasks, proposeChange, taskFields, taskLabel,
  type AssistantReply, type PlanAction, type TaskChange,
} from '../../packages/shared/planActions'
import { localPlan } from '../../packages/shared/localPlan'
import TaskProposal from './TaskProposal.vue'
const s = useHub(),
  text = ref(''),
  loading = ref(false),
  area = ref<HTMLElement>()
const props = defineProps<{ visible: boolean }>()
type Msg = {
  ask: string
  answer: string
  draft?: Item[]
  snapshot?: string
  change?: TaskChange
  error?: string
}
const messages = ref<Msg[]>([])
const snapshot = () => JSON.stringify([s.find('plan')?.hash, s.today, s.items.plan, s.habits])
watch(() => s.find('plan')?.enabled, enabled => {
  if (enabled) return
  for (const msg of messages.value) {
    if (!msg.change && !msg.draft?.length) continue
    msg.change = undefined
    msg.draft = undefined
    msg.answer = '工作规划已停用，草稿已失效。'
  }
})
async function scroll() {
  await nextTick()
  if (area.value) area.value.scrollTop = area.value.scrollHeight
}
function prepare(msg: Msg, action: PlanAction) {
  const app = s.find('plan')
  if (!app || !availableTools(app).includes(action.name))
    throw Error('工作规划工具不可用，请检查应用是否已安装并授权。')
  switch (action.name) {
    case 'plan_find_tasks':
      msg.answer = findTasks(s.items.plan, action.args)
      break
    case 'plan_schedule_today':
      msg.draft = schedule(s.tasks, s.today, new Date(), s.habits)
      msg.snapshot = snapshot()
      msg.answer = msg.draft.length
        ? `每项预留 ${s.habits.duration} 分钟，避开已有的固定日程。`
        : '今天没有需要安排的任务，或工作时段内已没有空闲时间。'
      break
    default:
      msg.change = proposeChange(s.items.plan, action, app.hash)
  }
}
function errorText(e: unknown) {
  return e instanceof Error
    ? e.message.replace(/^Error invoking remote method 'host': (?:Error: )?/, '')
    : String(e)
}
async function send(input: string, local = false) {
  if (loading.value || !input.trim()) return
  text.value = ''
  loading.value = true
  const msg = reactive<Msg>({ ask: input, answer: '' })
  messages.value.push(msg)
  scroll()
  try {
    const today = dayKey()
    if (local) return prepare(msg, { name: 'plan_schedule_today', args: {} })
    let reply: AssistantReply | undefined
    if (s.model.url) {
      reply = await call('assistant', { ...s.model }, input, s.instructions, s.active)
    }
    if (reply && 'action' in reply) return prepare(msg, reply.action)
    const fallback = localPlan(input, today)
    if (fallback) return prepare(msg, fallback)
    if (!reply) msg.answer = '可以说“今天下午5点开一小时的会”，或输入“搜索 + 关键词”查找任务。'
    else if (/记下了|已(?:经)?(?:为你|帮你|为您)?(?:记下|添加|创建|安排|保存|更新|修改|记录|设置|写入|加入|登记)/.test(reply.text))
      msg.answer = '模型没有调用工具，工作规划未更改。请说明任务标题、日期和时间。'
    else msg.answer = reply.text
  } catch (e) {
    msg.answer = errorText(e)
  } finally {
    loading.value = false
    scroll()
  }
}
async function confirmTask(msg: Msg) {
  if (!msg.change || loading.value) return
  const change = msg.change
  msg.error = ''
  loading.value = true
  try {
    const fields = taskFields(change.fields)
    const rows = await call('confirmTask', JSON.parse(JSON.stringify({ ...change, fields })))
    s.items.plan = rows
    s.date = fields.date
    msg.answer = (change.original ? '已在工作规划中修改' : '已添加到工作规划') + '\n' + taskLabel(fields)
    msg.change = undefined
  } catch (e) {
    msg.error = errorText(e)
  } finally {
    loading.value = false
    scroll()
  }
}
async function accept(m: Msg) {
  if (loading.value || !m.draft) return
  if (snapshot() !== m.snapshot || !availableTools(s.find('plan')).includes('plan_schedule_today')) {
    m.answer = '任务已变化，请重新生成。'
    m.draft = []
    return
  }
  loading.value = true
  try {
    const change = { hash: s.find('plan')?.hash, day: s.today, before: s.items.plan, draft: m.draft }
    s.items.plan = await call('confirmSchedule', JSON.parse(JSON.stringify(change)))
    s.date = s.today
    m.answer = '已在工作规划中更新 ' + change.draft.length + ' 项任务的时间。'
    m.draft = []
  } catch (e) {
    m.answer = '未能更新任务。' + errorText(e)
  } finally {
    loading.value = false
  }
}
watch(
  () => s.token,
  () => {
    if (s.request) send(s.request, /^(帮我规划|帮我安排)今天的工作$/.test(s.request))
  }
)
watch(() => props.visible, (visible) => {
  if (visible) scroll()
})
</script>
<template>
    <div class="chat">
      <div class="chat-tools r">
        <button class="sm" title="新对话" :disabled="loading" @click="messages = []">
          <I name="edit" :size="16" />新对话
        </button>
        <button class="sm" title="模型设置" @click="s.show('model')">
          <I name="settings" :size="16" />模型设置
        </button>
      </div>
      <div class="thread scroll sp" ref="area">
        <div v-if="!messages.length" class="empty">
          <p>
            {{ s.model.url ? '已配置模型，可在智能体偏好中调整发送内容。' : '本地助手 · 无需联网' }}
          </p>
          <button class="btn" style="margin-top: 15px" @click="send('帮我安排今天的工作', true)">
            帮我安排今天的工作
          </button>
          <button class="btn" style="margin-top: 12px" @click="s.show('search')">查找任务</button>
        </div>
        <div v-for="(msg, index) in messages" :key="index" class="message">
          <div class="bubble">{{ msg.ask }}</div>
          <div class="reply r"><I class="blue" name="spark" :size="19" />AWH 助手</div>
          <TaskProposal
            v-if="msg.change"
            :change="msg.change"
            :busy="loading"
            :error="msg.error"
            @confirm="confirmTask(msg)"
            @cancel="msg.change = undefined; msg.answer = '已取消，工作规划未更改。'"
          />
          <div v-else class="answer" role="status">{{ msg.answer || '正在处理…' }}</div>
          <template v-if="msg.draft?.length"
            ><div class="chatcard">
              <div class="r" style="gap: 9px">
                <I name="calendar" :size="17" class="blue" /><b>今日日程草稿</b>
                <div class="sp"></div>
                <div class="sm">{{ msg.draft.length }} 项</div>
              </div>
              <div class="evt" v-for="e in msg.draft" :key="e.id">
                <span
                  class="stripe"
                  :style="{ background: ['#3467ee', '#9568ea', '#24b49e', '#fa9a21'][e.tag || 0] }"
                ></span>
                <div>
                  <div class="sm">{{ e.time }} – {{ e.end }}</div>
                  <b>{{ e.title }}</b>
                </div>
              </div>
              <button class="btn primary" :disabled="loading" @click="accept(msg)">
                <I name="check" :size="16" />确认更新任务时间
              </button>
              <button class="btn" :disabled="loading" @click="msg.draft = []; msg.answer = '已取消排程。'">
                取消
              </button>
            </div>
            <div class="light">确认后会替换以上任务在工作规划中的原定时间。</div></template
          >
        </div>
      </div>
      <form class="compose" @submit.prevent="send(text)">
        <div class="context">
          {{
            s.model.url
              ? s.model.model + (availableTools(s.find('plan')).length ? ' · 工作规划工具' : '') + (s.instructions ? ' · 智能体偏好' : '')
              : '本地助手 · 工作规划'
          }}
        </div>
        <textarea
          rows="2"
          v-model="text"
          placeholder="输入问题，或说“今天下午5点开一小时的会”…"
          @keydown.enter.exact.prevent="!$event.isComposing && send(text)"
        ></textarea>
        <div class="r">
          <button
            type="button"
            class="sm"
            :disabled="loading"
            @click="send('规划今天的工作', true)"
          >
            <I name="calendar" :size="16" />本地排程
          </button>
          <div class="sp"></div>
          <button class="send" :disabled="loading || !text.trim()" title="发送">
            <I name="arrow" />
          </button>
        </div>
      </form>
    </div>
</template>

<style scoped>
.compose .context {
  background: var(--tint);
  color: var(--secondary);
  max-width: 100%;
  overflow-wrap: anywhere;
}
</style>
