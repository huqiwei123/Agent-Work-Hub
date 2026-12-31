<script setup lang="ts">
import ComposerMenu from './ComposerMenu.vue'
import ComposerText from './ComposerText.vue'
import CollaborationCard from './CollaborationCard.vue'
import { proposalState } from '../../packages/shared/chatActivity'
import { assistantToken } from '../../packages/shared/collaboration'
import { computed, nextTick, ref, toRef } from 'vue'
import I from '../../packages/ui/Icon.vue'
import Portrait from '../../packages/ui/FeedPortrait.vue'
import { useHub } from './store'
import ChatReply from './ChatReply.vue'
import ModelPicker from './ModelPicker.vue'
import VoiceInput from './VoiceInput.vue'
import ChatAttachments from './ChatAttachments.vue'
import { chatInput, type LibraryFile } from '../../packages/shared/agent'
import { errorText, fileReference } from './agent'
import { referenceToken } from './noteReferences'
import ConfirmDialog from './ConfirmDialog.vue'
import AssistantBadge from './AssistantBadge.vue'
import ConversationRail from '../../packages/ui/ConversationRail.vue'
import BranchButton from '../../packages/ui/BranchButton.vue'

defineProps<{ tab: string; floating?: boolean }>()
const s = useHub()
const area = ref<HTMLElement>()
const session = computed(() => s.feed.conversation && crypto.randomUUID())
const railEntries = computed(() => s.feed.conversation.map((message, i) => ({
  id: String(i), title: message.question, preview: message.reply?.slice(0, 400) || '',
})))
const a = computed(() => s.feed.preview?.author)
const input = toRef(s.feed, 'draft')
const field = ref<HTMLInputElement>()
const dictating = ref(false)
const attachments = toRef(s.feed, 'attachments')
const files = toRef(s.feed, 'files')
const attaching = ref(false)
const confirmation = ref<InstanceType<typeof ConfirmDialog>>()
const drops = ref<InstanceType<typeof ChatAttachments>>()
const branchBusy = computed(() => dictating.value || attaching.value || drops.value?.busy ||
  (s.feed.inherited == null && s.feed.working))
const menu = ref<InstanceType<typeof ComposerMenu>>()
const token = ref<string>()
function change() {
  const el = field.value!
  const prefix = el.value.slice(0, el.selectionStart!)
  token.value = referenceToken(prefix) || assistantToken(prefix, s.loaded, 'x-feed')
}
async function choose(name: string, file?: LibraryFile) {
  if (!token.value || attaching.value) return
  const end = field.value!.selectionStart!
  const start = end - token.value.length
  token.value = undefined
  const original = input.value
  if (file) {
    const rows = s.feed.conversation
    attaching.value = true
    try {
      const ref = await fileReference(file, confirmation.value!.ask)
      if (!ref || !field.value || rows !== s.feed.conversation || original !== input.value) return
      files.value.push(ref)
    } catch (e) {
      return s.toast(errorText(e))
    } finally {
      attaching.value = false
    }
  }
  const insert = file ? '' : name + ' '
  input.value = original.slice(0, start) + insert + original.slice(end)
  const cursor = start + insert.length
  nextTick(() => {
    field.value?.focus()
    field.value?.setSelectionRange(cursor, cursor)
  })
}
async function send() {
  token.value = undefined
  if (dictating.value || attaching.value || drops.value?.busy) return
  const provider = s.feed.model
  const question = chatInput(input.value, attachments.value)
  if (!provider?.id || !question) return
  const rows = s.feed.conversation
  const dropped = attachments.value.map(file => ({ ...file }))
  const references = files.value
  attachments.value = []
  files.value = []
  input.value = ''
  rows.push({ question, reply: '', posts: [], files: references })
  const row = rows.at(-1)!
  try {
    await s.feed.chat(question, dropped, question)
  } catch (e) {
    row.reply = String(e)
    if ((dropped.length || references.length) && rows === s.feed.conversation &&
        !input.value && !attachments.value.length && !files.value.length) {
      input.value = question
      attachments.value = dropped
      files.value = references
    }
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
  <section v-else :key="session" class="feedchat" v-on="drops?.events ?? {}">
    <ConfirmDialog ref="confirmation" />
    <div v-if="!floating" class="r fields">
      <button v-if="s.feed.inherited == null" class="sm" :disabled="s.feed.working || dictating || attaching || drops?.busy" @click="s.feed.conversation = []">
        <I name="edit" :size="15" />新对话
      </button>
      <BranchButton :inherited="s.feed.inherited" :disabled="branchBusy" @click="token = undefined; s.feed.toggleBranch()" />
      <small v-if="s.feed.inherited != null" class="muted cut">已继承 {{ s.feed.inherited }} 轮 · 关闭后丢弃</small>
    </div>
    <div ref="area" class="scroll sp" role="log">
      <div v-if="!s.feed.conversation.length && s.sidebarApp" class="greeting">
        <AssistantBadge :app="s.sidebarApp" :size="42" icon-only />
        <h2>想了解哪些动态？</h2>
        <button class="btn" @click="s.openFeed('summary')">今日摘要</button>
      </div>
      <section v-for="(msg, index) in s.feed.conversation" :key="index" data-rail-row>
        <strong v-if="!index && s.sidebarApp"><AssistantBadge :app="s.sidebarApp" /></strong>
        <div class="chat-question">
          <div v-if="msg.files?.length" class="r refs">
            <span v-for="file in msg.files" :key="file.id" class="chat-reference" :title="file.path">
              <I name="file" :size="15" /><span class="cut">{{ file.path }}</span>
            </span>
          </div>
          <ComposerText :text="msg.question" source="x-feed" />
        </div>
          <ChatReply :images="msg.images" :live-images="msg.liveImages" :steps="msg.steps" :pending-since="msg.pendingSince" :text="msg.reply" />
        <span v-if="msg.stopped" class="muted">{{ msg.stopped === 'redirected' ? '已收到后续指示' : '已停止' }}</span>
        <CollaborationCard v-for="(p, i) in msg.proposals" :key="p.ticket" :proposal="p" @state="proposalState(msg.steps, i, $event)" />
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
    <small v-if="!floating && !s.feed.model?.id" class="muted">{{ s.sidebarApp?.policy?.model ? '指定连接已失效，请在智能体管理中重新选择。' : '请先在「设置 → 模型连接」中配置模型。' }}</small>
    <ConversationRail v-if="!floating && s.feed.conversation.length" :area="area" :entries="railEntries"
      :scope="session" compact ephemeral />
    <form class="compose" @submit.prevent="send">
      <ComposerMenu v-if="token && !dictating" ref="menu" :key="token[0]" source="x-feed" :files="files" :assistants-only="!floating" :token="token" @choose="choose" @dismiss="token = undefined" />
      <ChatAttachments ref="drops" v-model="attachments" @ready="field?.focus()">
        <span v-for="file in files" :key="file.id" class="chat-reference" :title="file.path">
          <I name="file" :size="15" /><span class="cut">{{ file.path }}</span>
          <button type="button" class="remove" title="移除引用" :aria-label="'移除引用 ' + file.path"
            @click="files = files.filter(f => f !== file)"><I name="close" :size="14" /></button>
        </span>
      </ChatAttachments>
      <slot name="floating-tools" :branch-busy="branchBusy" />
      <div class="r fields">
        <ComposerText v-show="!dictating" draft single-line class="sp" :text="input" source="x-feed">
          <input ref="field" @input="change" @keydown="menu?.handleKey($event)" @blur="menu?.leave($event)" @click="token = undefined"
            aria-autocomplete="list" :aria-controls="menu?.id" :aria-activedescendant="menu?.activeId" v-model="input" :readonly="attaching"
            :placeholder="s.feed.working ? '输入补充或修正，按 Enter 立即发送' : floating ? '提出问题、@ 提及文件' : '继续提问，$ 引用文件'" aria-label="继续提问" />
        </ComposerText>
        <VoiceInput v-if="!floating && !s.feed.working && !attaching" v-model="dictating" :field="field" />
        <button v-if="!floating && s.feed.working" type="button" class="btn" title="停止生成" @click="s.feed.stop()">停止</button>
        <button v-show="!dictating && !floating" class="btn primary" :disabled="!s.feed.model?.id || attaching || drops?.busy || !chatInput(input, attachments)"
          :title="s.feed.working ? '立即发送补充或修正' : '发送'" aria-label="发送">
          <I name="arrow" />
        </button>
      </div>
      <div v-if="!floating && !dictating && s.feed.model?.id" class="r choices">
        <ModelPicker compact :session="{ connection: s.feed.model.id, model: s.feed.model.model, effort: s.feed.choice?.effort,
          fast: s.feed.choice ? s.feed.choice.fast : s.feed.model.defaultFast,
          running: s.feed.working, messages: s.feed.conversation, inheritedCount: s.feed.inherited }"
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
  display: block;
  width: 100%;
  border-radius: 0;
  background: transparent !important;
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
.feedchat > .conversation-rail { --rail-left: 4px; }
.feedchat > [role=log]:has(~ .conversation-rail) { margin-left: 16px; }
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
