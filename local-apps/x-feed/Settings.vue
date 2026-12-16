<script setup lang="ts">
import { ref } from 'vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import I from '../../packages/ui/Icon.vue'
import { displayTime, type FeedState } from './state'
import Portrait from '../../packages/ui/FeedPortrait.vue'
const props = defineProps<{
  data: FeedState
  api: boolean
  source: string
  synced: number
  now: number
}>()
defineEmits<{ connect: []; filter: []; manage: []; disconnect: [] }>()
const notifications = ref(false)
const confirmation = ref<HTMLDialogElement>()
function preview() {
  const p = props.data.posts.find((p) => props.data.authors.some((a) => a.id === p.author))
  const a = props.data.authors.find((a) => a.id === p?.author)
  if (p && a)
    window.awh.request('feed-alert', {
      id: p.id,
      name: a.name + '（预览）',
      count: 1,
      text: props.data.showText ? p.text.slice(0, 90) : '',
    })
}
</script>
<template>
  <section class="x-settings">
    <GlassTrack class="x-tabs"
      ><button :aria-pressed="!notifications" @click="notifications = false">同步与阅读</button
      ><button :aria-pressed="notifications" @click="notifications = true">通知</button></GlassTrack
    >
    <template v-if="!notifications">
      <h3>数据源</h3>
      <div class="x-field">
        <div class="sp">
          <b>{{ source }}</b>
          <div v-if="synced" class="muted">最近同步 {{ displayTime(synced, now) }}</div>
        </div>
        <button v-if="api" class="x-danger" @click="confirmation?.showModal()">断开 API</button>
        <button class="btn" @click="$emit('connect')">管理数据源</button>
      </div>
      <h3>自动同步</h3>
      <label class="x-field"
        >打开应用时刷新<input type="checkbox" role="switch" v-model="data.refreshOnOpen"
      /></label>
      <label class="x-field"
        ><span>后台刷新<small>仅在 AWH 运行期间同步</small></span
        ><input type="checkbox" role="switch" v-model="data.background"
      /></label>
      <label class="x-field"
        >刷新间隔<select v-model.number="data.interval" :disabled="!data.background">
          <option v-for="n in [5, 15, 30, 60, 120]" :value="n">每 {{ n }} 分钟</option>
        </select></label
      >
      <h3>阅读</h3>
      <div class="x-field">
        显示的内容<button class="r muted" @click="$emit('filter')">
          {{ data.kinds.join('、') }}<I name="right" :size="15" />
        </button>
      </div>
      <label class="x-field"
        >推文划过后标为已读<input type="checkbox" role="switch" v-model="data.autoRead"
      /></label>
      <label class="x-field"
        >翻译语言<select v-model="data.language">
          <option>简体中文</option>
          <option>繁體中文</option>
          <option>English</option>
          <option>日本語</option>
        </select></label
      >
    </template>
    <template v-else>
      <h3>新推文通知</h3>
      <label class="x-field"
        >允许通知<input type="checkbox" role="switch" v-model="data.notify"
      /></label>
      <label class="x-field"
        >提醒范围<select :disabled="!data.notify" v-model="data.starredOnly">
          <option :value="true">仅特别关注</option>
          <option :value="false">全部订阅</option>
        </select></label
      >
      <label class="x-field"
        >在通知中显示推文正文<input
          type="checkbox"
          role="switch"
          :disabled="!data.notify"
          v-model="data.showText"
      /></label>
      <h3>特别关注</h3>
      <label class="x-field" v-for="a in data.authors.filter((x) => x.star)" :key="a.id"
        ><Portrait :author="a" :size="32" /><span class="cut sp">{{ a.name }}</span
        ><input
          type="checkbox"
          role="switch"
          v-model="a.alert"
          :disabled="!data.notify || !data.starredOnly"
      /></label>
      <div class="x-field">
        <button class="blue" @click="$emit('manage')">管理订阅 <I name="right" :size="15" /></button
        ><button
          class="btn"
          :disabled="!data.posts.length || !data.authors.length"
          @click="preview"
        >
          <I name="bell" />预览通知
        </button>
      </div>
    </template>
    <dialog class="x-dialog" ref="confirmation">
      <form method="dialog">
        <h2>断开 API 连接？</h2>
        <p>将移除本机保存的密钥，保留已订阅的博主和推文。RSS 订阅不受影响。</p>
        <div class="r x-gap">
          <span class="sp"></span><button class="btn">取消</button
          ><button class="btn primary x-delete" @click="$emit('disconnect')">断开连接</button>
        </div>
      </form>
    </dialog>
  </section>
</template>
