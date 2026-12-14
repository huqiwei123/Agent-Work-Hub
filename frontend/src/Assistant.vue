<script setup lang="ts">
import { ref, watch, nextTick } from 'vue'
import I from '../../packages/ui/Icon.vue'
import { useHub, call } from './store'
import { schedule } from '../../packages/shared/schedule'
import type { Item } from '../../packages/shared/model'
const s = useHub(),
  text = ref(''),
  loading = ref(false),
  area = ref<HTMLElement>()
type Msg = { ask: string; answer: string; draft?: Item[]; snapshot?: string }
const messages = ref<Msg[]>([])
const snapshot = () => JSON.stringify([s.today, s.items.plan, s.items.day])
async function scroll() {
  await nextTick()
  if (area.value) area.value.scrollTop = area.value.scrollHeight
}
async function send(input: string, local = false) {
  if (loading.value || !input.trim()) return
  text.value = ''
  loading.value = true
  const msg: Msg = { ask: input, answer: '' }
  messages.value.push(msg)
  scroll()
  try {
    if (s.model.url && !local) {
      msg.answer = await call('model', { ...s.model }, input)
    } else if (/查找|搜索/.test(input)) {
      const needle = input.replace(/.*?(搜索|查找)(笔记|任务)?/, '').trim()
      const hits = [...s.items.note, ...s.items.plan].filter((t) =>
        (t.title + ' ' + (t.body || '')).includes(needle)
      )
      msg.answer = hits.length
        ? '本地匹配：\n' + hits.map((t) => '· ' + t.title).join('\n')
        : '没有找到相关任务或笔记。'
    } else if (local || /安排|规划|日程|待办|计划|日历/.test(input)) {
      if (!s.enabled('plan') || !s.enabled('day')) msg.answer = '请先在市场加载工作规划和日历。'
      else {
        msg.draft = schedule(s.tasks, s.items.day, s.today)
        msg.snapshot = snapshot()
        msg.answer = msg.draft.length
          ? '已避开现有日程，每项预留 30 分钟，任务之间留出 15 分钟休息。'
          : '今天没有需要安排的任务，或 22:00 前已没有空闲时段。'
      }
    } else
      msg.answer =
        '本地助手可以安排今天的待办，或按“搜索 + 关键词”查找笔记和任务。自由对话请先在设置中配置模型。'
  } catch (e) {
    msg.answer = '模型请求未完成，请检查设置后重试。' + String(e)
  } finally {
    messages.value = [...messages.value.map((m) => (m.ask === input && !m.answer ? { ...msg } : m))]
    loading.value = false
    scroll()
  }
}
async function accept(m: Msg) {
  if (loading.value || !m.draft) return
  if (snapshot() !== m.snapshot || !s.enabled('day')) {
    m.answer = '任务或日程已变化，请重新生成。'
    m.draft = []
    return
  }
  loading.value = true
  try {
    await s.put('day', [...s.items.day, ...m.draft])
    s.date = s.today
    m.answer = '已将 ' + m.draft.length + ' 项安排添加到今天的日历。'
    m.draft = []
  } finally {
    loading.value = false
  }
}
watch(
  () => s.token,
  () => {
    if (s.request) send(s.request, s.request === '帮我规划今天的工作')
  }
)
watch(() => s.assistant, scroll)
</script>
<template>
  <aside class="drawer">
    <div class="drawerhead r">
      <I name="spark" class="blue" :size="19" /><b>AI 助手</b>
      <div class="sp"></div>
      <button title="新对话" :disabled="loading" @click="messages = []"><I name="edit" /></button
      ><button title="模型设置" @click="s.show('settings')"><I name="settings" /></button
      ><button title="收起" @click="s.assistant = false"><I name="close" /></button>
    </div>
    <div class="chat">
      <div class="thread scroll sp" ref="area">
        <div v-if="!messages.length" class="empty">
          <p>{{ s.model.url ? '已配置模型，发送时只提交本次输入的文字。' : '本地助手 · 无需联网' }}</p>
          <button
            class="btn"
            style="margin-top: 15px"
            @click="send('把今天的待办排进日历，避开会议。', true)"
          >
            帮我安排今天的工作
          </button>
          <button class="btn" style="margin-top: 12px" @click="s.show('search')">查找笔记与待办</button>
        </div>
        <div v-for="(msg, index) in messages" :key="index" class="message">
          <div class="bubble">{{ msg.ask }}</div>
          <div class="reply r"><I class="blue" name="spark" :size="19" />AWH 助手</div>
          <div class="answer">{{ msg.answer || '正在处理…' }}</div>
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
                <I name="plus" :size="16" />确认添加到日历
              </button>
            </div>
            <div class="light">确认前不会修改你的日历。</div></template
          >
        </div>
      </div>
      <form class="compose" @submit.prevent="send(text)">
        <div class="context">
          {{ s.model.url ? s.model.model + ' · 仅发送输入文字' : '本地助手 · 规则排程' }}
        </div>
        <textarea
          rows="2"
          v-model="text"
          placeholder="输入问题或安排今天的待办…"
          @keydown.enter.exact.prevent="!$event.isComposing && send(text)"
        ></textarea>
        <div class="r">
          <button type="button" class="sm" :disabled="loading" @click="send('规划今天的工作', true)">
            <I name="calendar" :size="16" />本地排程
          </button>
          <div class="sp"></div>
          <button class="send" :disabled="loading || !text.trim()" title="发送">
            <I name="arrow" />
          </button>
        </div>
      </form>
    </div>
  </aside>
</template>
