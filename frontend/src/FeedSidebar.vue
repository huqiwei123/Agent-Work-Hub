<script setup lang="ts">
import { computed, ref } from 'vue'
import I from '../../packages/ui/Icon.vue'
import { feedId } from '../../packages/shared/feed'
import { call, icon, useHub } from './store'

defineProps<{ tab: string }>()
const s = useHub()
const a = computed(() => s.feed.preview?.author)
const input = ref('')
async function send() {
  if (!s.model.url) {
    s.show('model')
    return
  }
  if (!input.value.trim() || s.feed.working) return
  const rows = s.feed.conversation
  const question = input.value.trim()
  input.value = ''
  const previous = rows.at(-1)
  const context = previous?.reply.slice(0, 8000) || ''
  rows.push({ question, reply: '', posts: [] })
  s.feed.working = true
  try {
    rows.at(-1)!.reply = await call(
      'model',
      { ...s.model },
      question,
      context ? '上次回复仅作为参考：\n' + context : ''
    )
  } catch (e) {
    rows.at(-1)!.reply = String(e)
  } finally {
    if (rows === s.feed.conversation) s.feed.working = false
  }
}
</script>
<template>
  <section v-if="tab === 'profile'" class="profilebox">
    <template v-if="a">
      <div class="initial">{{ Array.from(a.name)[0] }}</div>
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
  <section v-else-if="tab === 'info'" class="profilebox">
    <img :src="icon(feedId)" width="46" alt="" />
    <h2>X</h2>
    <p class="muted">官方内置 · v{{ s.activeApp?.version }}</p>
    <p>{{ s.activeApp?.description }}</p>
    <template v-if="s.feed.preview">
      <p>数据源　{{ s.feed.preview.source }}</p>
      <p>订阅　{{ s.feed.preview.count }} 位博主</p>
      <p v-if="s.feed.preview.synced">
        最近同步　{{ new Date(s.feed.preview.synced).toLocaleString() }}
      </p>
    </template>
    <div class="r fields">
      <button class="btn" @click="s.openFeed('settings')">同步设置</button
      ><button class="btn" @click="s.configureApp(feedId)">应用配置</button>
    </div>
  </section>
  <section v-else class="feedchat">
    <div class="r fields">
      <button class="sm" :disabled="s.feed.working" @click="s.feed.conversation = []">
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
        <strong><I name="spark" class="blue" /> AWH 助手</strong>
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
    <form class="r fields" @submit.prevent="send">
      <input class="sp" v-model="input" placeholder="继续提问…" aria-label="继续提问" />
      <button class="btn primary" :disabled="s.feed.working || !input.trim()" title="发送">
        <I name="arrow" />
      </button>
    </form>
  </section>
</template>
<style scoped>
.initial {
  display: grid;
  place-items: center;
  width: 58px;
  height: 58px;
  background: linear-gradient(135deg, #405daa, #152445);
  color: white;
  font-weight: 650;
  font-size: 22px;
  border-radius: 50%;
}
.profilebox,
.feedchat {
  padding: 14px;
  overflow-wrap: anywhere;
}
.profilebox img {
  border-radius: 30%;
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
.feedchat {
  display: flex;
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
