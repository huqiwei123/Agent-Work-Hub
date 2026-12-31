<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import I from '../../packages/ui/Icon.vue'
import { feedId, official, parseFeed, redirectURI } from '../../packages/shared/feed'
import { call, useHub } from './store'
import { featureConnection } from '../../packages/shared/featureModels'

const props = defineProps<{ provider?: 'official' | 'custom' }>()
const emit = defineEmits<{ close: [] }>()
const s = useHub()
const kind = props.provider ?? s.feed.connection
const ai = props.provider ? undefined : s.feed.prompt
const model = ai?.task === '翻译' ? featureConnection(s.connections, s.featureModels, 'feedTranslate') : s.feed.model
const modelHost = model && (URL.canParse(model.url) ? new URL(model.url).hostname : model.name)
function close() {
  if (props.provider) emit('close')
  else s.modal = ''
}
const titles = {
  official: '连接 X 官方 API',
  custom: '连接兼容服务',
  rss: '添加 RSS 订阅源',
  import: '导入 X 关注列表',
}
const url = ref(''),
  key = ref(''),
  remember = ref(false),
  busy = ref(false),
  error = ref(''),
  result = ref('')
const language = ref(ai?.language || '简体中文')
const cached = computed(() => ai?.cached?.includes(language.value))
const group = ref('')
let checkedRSS: { url: string; feed: ReturnType<typeof parseFeed> } | undefined
let closed = false
onUnmounted(() => {
  closed = true
  if (kind === 'import' && busy.value && s.active !== 'browser') void call('feedCancel').catch(() => {})
})
async function submit(test = false) {
  if (busy.value) return
  error.value = result.value = ''
  busy.value = true
  try {
    if (ai) {
      if (!model?.id) {
        s.modal = ''
        s.show('model')
        return
      }
      if (ai.task === '翻译') {
        const { id, text } = ai.posts[0]
        const data = { id, source: text, language: language.value, defaultLanguage: ai.language }
        if (cached.value) await s.feed.tell('translated', data)
        else void call('feedTranslate', model.id, data, model.model).catch(s.fail)
        close()
        return
      }
      if (model.id !== s.feed.model?.id) throw Error('模型连接已变化，请重新确认。')
      const instruction = ai.task === '解读'
        ? '用中文解读这条推文，区分原文与推断。'
        : '用中文总结下列推文，标注来源序号。'
      const content = ai.posts.map((p, i) => '[' + (i + 1) + '] ' + p.text).join('\n\n')
      const conversation = s.feed.conversation
      s.modal = ''
      s.rightOpen = true
      s.feed.panel = 'assistant'
      conversation.push({
        question: ai.task + ' · ' + ai.posts.length + ' 条推文',
        posts: ai.posts,
        reply: '',
      })
      const row = conversation.at(-1)!
      try {
        await s.feed.chat(instruction + '\n\n' + content)
      } catch (e) {
        row.reply = '请求失败，' + String(e)
      }
    } else if (kind === 'import') {
      const response = await call('feedAuthorize', key.value)
      await s.feed.tell('following', response)
    } else {
      const config = { kind, url: url.value, key: key.value, remember: remember.value }
      if (kind === 'rss' && (test || checkedRSS?.url !== config.url)) {
        const response = await call('feedConfig', config, true)
        if (closed) return
        checkedRSS = { url: config.url, feed: parseFeed(response.xml, response.id) }
      }
      const rss = checkedRSS?.feed
      if (!rss || !test) await call('feedConfig', config, test)
      if (closed) return
      if (test) {
        result.value = rss
          ? '已识别 ' + rss.posts.length + ' 条推文 · ' + rss.author.name
          : '连接成功'
        return
      }
      await s.feed.tell('configured', { kind, rss, group: group.value })
    }
    if (!closed) close()
  } catch (e) {
    error.value = String(e).replace(/^Error: Error invoking remote method 'host': (Error: )?/, '')
    if (closed && kind === 'import' && s.active === 'browser') s.toast(error.value)
  } finally {
    if (kind === 'import' && s.active === 'browser' && !s.page && !s.modal && s.tabs.includes(feedId))
      s.navigate(feedId)
    busy.value = false
  }
}
</script>
<template>
  <form :class="provider ? 'api-form' : 'modal'" @submit.prevent="submit()">
    <div v-if="!provider" class="r titlebar">
      <h2>{{ kind ? titles[kind] : !model?.id ? '尚未连接模型' : ai?.task }}</h2>
      <span class="sp"></span
      ><button type="button" aria-label="关闭对话框" @click="s.modal = ''">
        <I name="close" />
      </button>
    </div>
    <template v-if="ai">
      <template v-if="model?.id">
        <label v-if="ai.task === '翻译'"
          >翻译成<select v-model="language">
            <option>简体中文</option>
            <option>繁體中文</option>
            <option>English</option>
            <option>日本語</option>
          </select></label
        >
        <div class="excerpt">
          <p v-for="p in ai.posts" :key="p.id">{{ p.text }}</p>
        </div>
        <p v-if="cached" class="muted">已缓存此语言的译文，将直接在本机显示。</p>
        <p v-else class="muted">
          确认后仅将以上 {{ ai.posts.length }} 条正文发送给 {{ model.model || '自动选择' }}（{{
            modelHost
          }}），不附加个人资料或图片。
        </p>
      </template>
      <p v-else-if="ai.task === '翻译' && s.featureModels.feedTranslate">请在「模型连接 → 功能默认模型」中重新选择推文翻译模型。尚未发送任何推文。</p>
      <p v-else>请先在工作台配置模型连接。尚未发送任何推文。</p>
    </template>
    <template v-else-if="kind === 'import'">
      <p>
        在 AWH 内置浏览器中登录 X，授权读取公开资料和关注列表，可能消耗 API 额度。关闭授权标签页可取消。勾选后仅在 AWH 订阅，不会更改 X 关注关系。
      </p>
      <label>原生应用 Client ID<input v-model.trim="key" required autocomplete="off" /></label>
      <small class="muted">请在 X 开发者控制台登记回调地址 {{ redirectURI }}</small>
    </template>
    <template v-else>
      <label v-if="kind !== 'official'"
        >{{ kind === 'rss' ? 'RSS / Atom 地址' : '兼容 X API v2 的根地址' }}
        <input
          v-model.trim="url"
          type="url"
          :disabled="busy"
          @input="result = ''"
          :placeholder="kind === 'rss' ? 'https://…' : official"
          required
          autocomplete="off"
        />
      </label>
      <label v-if="kind === 'rss' && s.feed.preview?.groups.length"
        >订阅分组<select v-model="group">
          <option value="">未分组</option>
          <option v-for="g in s.feed.preview.groups">{{ g }}</option>
        </select></label
      >
      <label v-if="kind !== 'rss'"
        >Bearer Token<input
          v-model.trim="key"
          :disabled="busy"
          @input="result = ''"
          type="password"
          required
          autocomplete="off"
      /></label>
      <div class="r fields">
        <input id="feed-remember" v-model="remember" type="checkbox" /><label for="feed-remember"
          >在本机加密记住{{ kind === 'rss' ? '地址' : '密钥' }}</label
        >
      </div>
      <p class="muted">
        {{
          kind === 'rss'
            ? '订阅源应包含 X 推文链接。未记住的地址下次登录需重新添加。'
            : '测试会查询 @X。测试和同步 API 订阅可能产生费用，公开 RSS 不使用密钥。'
        }}
      </p>
    </template>
    <div v-if="error" role="alert" class="danger">{{ error }}</div>
    <div v-if="result" role="status" class="blue">{{ result }}</div>
    <div class="r fields">
      <button type="button" class="btn" @click="close">取消</button><span class="sp"></span>
      <button
        v-if="kind && kind !== 'import'"
        type="button"
        class="btn"
        :disabled="busy"
        @click="submit(true)"
      >
        测试连接
      </button>
      <button class="btn primary" :disabled="busy || (!!ai && ai.task !== '翻译' && s.feed.working)">
        {{
          busy
            ? '正在处理…'
            : ai
              ? !model?.id
                ? '连接模型'
                : ai.task === '翻译'
                  ? cached ? '显示译文' : '翻译'
                  : '确认发送'
              : kind === 'import'
                ? '前往 X 授权'
                : kind === 'rss'
                  ? '添加订阅'
                  : '连接'
        }}
      </button>
    </div>
  </form>
</template>
<style scoped>
.api-form {
  display: grid;
  gap: 14px;
  padding-block: 16px;
}
.excerpt {
  padding: 14px;
  border-radius: 12px;
  background: var(--bar);
  line-height: 1.65;
  max-height: 34vh;
  overflow: auto;
  white-space: pre-wrap;
}
.excerpt p + p {
  margin-top: 14px;
}
</style>
