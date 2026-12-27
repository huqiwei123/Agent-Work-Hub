<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { feedId, publicHosts, type feedDefaults } from '../../packages/shared/feed'
import { call, useHub } from './store'
import CacheSetting from './CacheSetting.vue'
import ConfirmDialog from './ConfirmDialog.vue'
import FeedDialog from './FeedDialog.vue'

const s = useHub()
const form = ref<typeof feedDefaults>()
const preview = computed(() => s.feed.preview)
const provider = ref<'official' | 'custom'>()
const confirm = ref<InstanceType<typeof ConfirmDialog>>()
onMounted(() => call('open', feedId).catch(s.fail))
watch(preview, value => {
  if (value) form.value ??= { ...value.preferences }
}, { immediate: true })
function save() {
  void s.feed.tell('preferences', { ...form.value }).catch(s.fail)
}
async function clear() {
  const detail = '仅清除所有语言的推文译文，保留订阅、原文、阅读记录和收藏。' +
    (preview.value?.translating ? '正在进行的翻译将停止。' : '')
  if (await confirm.value!.ask('确认清除', detail)) await call('clearFeedTranslations').catch(s.fail)
}
async function disconnect() {
  if (await confirm.value!.ask('断开 API', '移除本机保存的 API 密钥，保留订阅和推文。RSS 订阅不受影响。'))
    await s.feed.tell('disconnect').catch(s.fail)
}
</script>

<template>
  <template v-if="form && preview">
    <h2 class="block">同步与阅读</h2>
    <div class="setting">
      <span>公开 RSS<small>同步时向 {{ publicHosts[0] }} 发送公开用户名，失败后依次尝试 {{ publicHosts.slice(1).join('、') }}。浏览仅提供封面的视频时，将该条公开推文的 ID 发给 api.fxtwitter.com 获取播放地址。</small></span>
      <span>免费</span>
    </div>
    <label class="setting">打开时刷新<input v-model="form.refreshOnOpen" type="checkbox" role="switch" @change="save" /></label>
    <label class="setting">后台刷新<input v-model="form.background" type="checkbox" role="switch" @change="save" /></label>
    <label v-if="form.background" class="setting">
      <span>刷新间隔<small>公开 RSS 自动刷新间隔至少 40 分钟</small></span>
      <select v-model.number="form.interval" @change="save">
        <option v-for="n in [5, 15, 30, 40, 60, 120, 360]" :key="n" :value="n">每 {{ n }} 分钟</option>
      </select>
    </label>
    <label class="setting">划过推文后标为已读<input v-model="form.autoRead" type="checkbox" role="switch" @change="save" /></label>
    <label class="setting">翻译语言
      <select v-model="form.language" @change="save">
        <option>简体中文</option><option>繁體中文</option><option>English</option><option>日本語</option>
      </select>
    </label>
    <CacheSetting :bytes="preview.translationBytes" :busy="preview.translating" label="推文译文缓存大小" @clear="clear">
      推文译文
    </CacheSetting>
    <h2 class="block">新推文通知</h2>
    <label class="setting">允许通知<input v-model="form.notify" type="checkbox" role="switch" @change="save" /></label>
    <template v-if="form.notify">
      <label class="setting">提醒范围
        <select v-model="form.starredOnly" @change="save">
          <option :value="true">仅特别关注</option><option :value="false">全部订阅</option>
        </select>
      </label>
      <label class="setting">显示推文正文<input v-model="form.showText" type="checkbox" role="switch" @change="save" /></label>
    </template>
    <h2 class="block">API 连接</h2>
    <div class="setting">
      <span v-if="preview.api">{{ preview.api === 'official' ? 'X 官方 API' : '兼容服务' }}</span>
      <span v-else>未连接<small>公开 RSS 无需配置 API</small></span>
      <button v-if="preview.api" class="btn danger" @click="disconnect">断开 API</button>
      <select v-else v-model="provider" aria-label="选择 API 服务">
        <option :value="undefined">选择服务</option>
        <option value="official">X 官方 API</option>
        <option value="custom">兼容服务</option>
      </select>
    </div>
    <FeedDialog v-if="provider" :key="provider" :provider="provider" @close="provider = undefined" />
    <ConfirmDialog ref="confirm" />
  </template>
</template>

<style scoped>
.setting { flex-wrap: wrap }
</style>
