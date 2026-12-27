<script setup lang="ts">
import ComposerMenu from './ComposerMenu.vue'
import CollaborationCard from './CollaborationCard.vue'
import { assistantToken } from '../../packages/shared/collaboration'
import { computed, nextTick, ref, toRef } from 'vue'
import I from '../../packages/ui/Icon.vue'
import Portrait from '../../packages/ui/FeedPortrait.vue'
import { useHub } from './store'
import ChatReply from './ChatReply.vue'
import ModelPicker from './ModelPicker.vue'
import VoiceInput from './VoiceInput.vue'
import ChatAttachments from './ChatAttachments.vue'
import AssistantBadge from './AssistantBadge.vue'

defineProps<{ tab: string }>()
const s = useHub()
const a = computed(() => s.feed.preview?.author)
const input = toRef(s.feed, 'draft')
const field = ref<HTMLInputElement>()
const dictating = ref(false)
const attachments = toRef(s.feed, 'attachments')
const drops = ref<InstanceType<typeof ChatAttachments>>()
const confirming = ref(false)
const menu = ref<InstanceType<typeof ComposerMenu>>()
const token = ref<string>()
function change() {
  const el = field.value!
  token.value = assistantToken(el.value.slice(0, el.selectionStart!), s.loaded, 'x-feed')
}
function choose(name: string) {
  if (!token.value) return
  const end = field.value!.selectionStart!
  const start = end - token.value.length
  input.value = input.value.slice(0, start) + name + ' ' + input.value.slice(end)
  token.value = undefined
  const cursor = start + name.length + 1
  nextTick(() => field.value?.setSelectionRange(cursor, cursor))
}
async function send() {
  token.value = undefined
  if (dictating.value || drops.value?.busy || confirming.value) return
  const provider = s.feed.model
  if (!provider?.id || !input.value.trim() || s.feed.working) return
  const rows = s.feed.conversation
  const question = input.value.trim()
  const files = attachments.value.map(file => ({ ...file }))
  if (files.length) {
    confirming.value = true
    const confirmed = await drops.value?.ask('确认发送',
      '将本次附件发送至 ' + (provider.url || provider.name) + '。CLI 或服务商可能保留记录。')
    confirming.value = false
    if (!confirmed) return
  }
  if (rows !== s.feed.conversation || s.feed.working || provider.id !== s.feed.model?.id) return
  attachments.value = []
  input.value = ''
  const previous = rows.at(-1)
  const context = previous?.reply.slice(0, 8000) || ''
  rows.push({ question, reply: '', posts: [] })
  s.feed.working = true
  try {
    rows.at(-1)!.reply = await s.feed.chat(
      context ? '上次回复（仅供参考）\n' + context + '\n\n用户问题\n' + question : question,
      files, question
    )
  } catch (e) {
    rows.at(-1)!.reply = String(e)
    if (files.length && rows === s.feed.conversation && !input.value && !attachments.value.length) {
      input.value = question
      attachments.value = files
    }
  } finally {
    if (rows === s.feed.conversation) s.feed.working = false
  }
}
</script>
<template>
  <section v-if="tab === 'profile'" class="profilebox">
    <template v-if="a">
      <Portrait :author="a" :size="58" />
      <h2>{{ a.name }}</h2>
      <p v-if="a.handle" class="muted">@{{ a.handle }}</p>
      <p>{{ a.bio }}</p>
      <p class="muted">
        <I name="folder" /> {{ a.group || '未分组' }}{{ a.star ? ' · 特别关注' : '' }}
      </p>
      <button class="blue" @click="s.openFeed('author', a.id)">查看博主主页</button>
      <div class="r fields">
        <button class="btn" @click="s.openFeed('edit', a.id)">编辑订阅</button>
        <button class="danger" @click="s.openFeed('remove', a.id)">取消订阅</button>
      </div>
    </template>
    <template v-else
      ><p>暂无订阅</p>
      <button class="btn" @click="s.openFeed('add')">添加订阅</button></template
    >
  </section>
  <section v-else class="feedchat" v-on="drops?.events ?? {}">
    <div class="r fields">
      <button class="sm" :disabled="s.feed.working || dictating || drops?.busy || confirming" @click="s.feed.conversation = []">
        <I name="edit" :size="15" />新对话
      </button>
    </div>
    <div class="scroll sp" role="log">
      <div v-if="!s.feed.conversation.length && s.activeApp" class="greeting">
        <AssistantBadge :app="s.activeApp" :size="42" icon-only />
        <h2>想了解哪些动态？</h2>
        <button class="btn" @click="s.openFeed('summary')">今日摘要</button>
      </div>
      <section v-for="(msg, index) in s.feed.conversation" :key="index">
        <strong v-if="!index && s.activeApp"><AssistantBadge :app="s.activeApp" /></strong>
        <div class="chat-question">{{ msg.question }}</div>
        <ChatReply :steps="msg.steps" :text="msg.reply || (msg.steps?.length ? '' : '正在生成…')" />
        <CollaborationCard v-for="p in msg.proposals" :key="p.ticket" :proposal="p" />
        <button
          class="src"
          v-for="(p, n) in msg.posts"
          :key="p.id"
          @click="s.openFeed('post', p.id)"
        >
          [{{ n + 1 }}] {{ p.text.slice(0, 30) }}
        </button>
      </section>
    </div>
    <small v-if="!s.feed.model?.id" class="muted">请先在「设置 → 模型连接」中配置模型。</small>
    <form class="compose" @submit.prevent="send">
      <ComposerMenu v-if="token && !dictating" ref="menu" source="x-feed" :files="[]" assistants-only :token="token" @choose="choose" @dismiss="token = undefined" />
      <ChatAttachments ref="drops" v-model="attachments" @ready="field?.focus()" />
      <div class="r fields">
        <input v-show="!dictating" ref="field" @input="change" @keydown="menu?.handleKey($event)" @blur="token = undefined" @click="token = undefined"
          aria-autocomplete="list" :aria-controls="menu?.id" :aria-activedescendant="menu?.activeId" class="sp" v-model="input" :readonly="confirming" placeholder="继续提问…" aria-label="继续提问" />
        <VoiceInput v-if="!s.feed.working && !confirming" v-model="dictating" :field="field" />
        <button v-show="!dictating" class="btn primary" :disabled="!s.feed.model?.id || s.feed.working || drops?.busy || confirming || !input.trim()" title="发送">
          <I name="arrow" />
        </button>
      </div>
      <div v-if="!dictating && s.feed.model?.id" class="r choices">
        <ModelPicker compact :session="{ connection: s.feed.model.id, model: s.feed.model.model, effort: s.feed.choice?.effort,
          running: s.feed.working || confirming, messages: s.feed.conversation }"
          @choose="s.feed.choose" />
      </div>
    </form>
  </section>
</template>
<style scoped>
.profilebox,
.feedchat {
  padding: 14px;
  overflow-wrap: anywhere;
}
.profilebox h2 {
  font-size: 19px;
  margin-top: 12px;
}
.profilebox p {
  margin: 12px 0 16px;
  line-height: 1.7;
  white-space: pre-wrap;
}
.profilebox .fields {
  margin-top: 25px;
}
.compose {
  anchor-name: --composer;
  padding: 8px 10px;
  border-color: var(--border);
}
.compose .fields {
  color: inherit;
}
.choices {
  gap: 8px;
  font-size: 12px;
  color: var(--secondary);
}
.choices :deep(.picker) {
  max-width: 100%;
  padding-inline: 0;
  background: transparent;
}
.compose .fields input {
  background: transparent;
  border: 0;
  padding: 0;
  outline: none;
}
.feedchat {
  display: flex;
  position: relative;
  flex: 1;
  min-height: 0;
  flex-direction: column;
  gap: 18px;
}
.greeting {
  min-height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}
.greeting h2 {
  font-size: 18px;
  margin: 14px 0 19px;
}
.src {
  display: block;
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
  max-width: 100%;
  color: var(--blue);
  font-size: 12px;
  padding-bottom: 5px;
}
</style>
