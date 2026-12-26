<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ChatAttachment } from '../../packages/shared/agent'
import I from '../../packages/ui/Icon.vue'
import Portrait from '../../packages/ui/FeedPortrait.vue'
import { useHub } from './store'
import ModelPicker from './ModelPicker.vue'
import VoiceInput from './VoiceInput.vue'
import ChatAttachments from './ChatAttachments.vue'

defineProps<{ tab: string }>()
const s = useHub()
const a = computed(() => s.feed.preview?.author)
const input = ref('')
const field = ref<HTMLInputElement>()
const dictating = ref(false)
const attachments = ref<ChatAttachment[]>([])
const drops = ref<InstanceType<typeof ChatAttachments>>()
const confirming = ref(false)
watch(() => s.feed.conversation, () => {
  attachments.value = []
  input.value = ''
})
async function send() {
  if (dictating.value || drops.value?.busy || confirming.value) return
  const provider = s.feed.model
  if (!provider?.id) {
    s.show('model')
    return
  }
  if (!input.value.trim() || s.feed.working) return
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
      files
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
      <span class="sp"></span
      ><button class="sm" @click="s.show('model')"><I name="settings" :size="15" />模型设置</button>
    </div>
    <div class="scroll sp" role="log">
      <button class="btn" v-if="!s.feed.conversation.length" @click="s.openFeed('summary')">
        今日摘要
      </button>
      <section v-for="(msg, index) in s.feed.conversation" :key="index">
        <p class="question">{{ msg.question }}</p>
        <strong><I name="spark" class="blue" /> X 订阅助手</strong>
        <p>{{ msg.reply || '正在生成…' }}</p>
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
    <ChatAttachments ref="drops" v-model="attachments" @ready="field?.focus()" />
    <form class="r fields" @submit.prevent="send">
      <input v-show="!dictating" ref="field" class="sp" v-model="input" :readonly="confirming" placeholder="继续提问…" aria-label="继续提问" />
      <VoiceInput v-if="!s.feed.working && !confirming" v-model="dictating" :field="field" />
      <button v-show="!dictating" class="btn primary" :disabled="s.feed.working || drops?.busy || confirming || !input.trim()" title="发送">
        <I name="arrow" />
      </button>
    </form>
    <div v-if="!dictating && s.feed.model?.id" class="r choices">
      <ModelPicker compact :session="{ connection: s.feed.model.id, model: s.feed.model.model, effort: s.feed.choice?.effort,
        running: s.feed.working || confirming, messages: s.feed.conversation }"
        @choose="s.feed.choose" @fresh="s.feed.conversation = []" />
    </div>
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
.profilebox p,
.feedchat p {
  margin: 12px 0 16px;
  line-height: 1.7;
  white-space: pre-wrap;
}
.profilebox .fields {
  margin-top: 25px;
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
.feedchat {
  display: flex;
  position: relative;
  flex: 1;
  min-height: 0;
  flex-direction: column;
  gap: 18px;
}
.question {
  background: var(--tint);
  border-radius: 14px 14px 3px 14px;
  padding: 10px 14px;
  width: fit-content;
  margin-left: auto !important;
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
