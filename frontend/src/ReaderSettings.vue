<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import type { Reader } from '../../apps/reader/feeds'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import CacheSetting from './CacheSetting.vue'
import ConfirmDialog from './ConfirmDialog.vue'
import { call, useHub } from './store'

type Preferences = Pick<Reader, 'size' | 'serif' | 'compact' | 'interval' | 'muted'>
const s = useHub()
const form = ref<Preferences>()
const info = ref<{ bytes: number; translating: boolean; legacy: boolean; notes: boolean; feeds: boolean; error: string }>()
const confirm = ref<InstanceType<typeof ConfirmDialog>>()
const input = ref<HTMLInputElement>()
const send = (action: string, value?: unknown) => call('tell', 'reader', 'reader-settings', { action, value }).catch(s.fail)

const off = window.desktop.listen(({ type, payload }) => {
  if (type !== 'action' || payload.id !== 'reader') return
  if (payload.type === 'reader-settings') {
    form.value ??= payload.data.preferences
    info.value = payload.data
  }
  if (payload.type === 'reader-export') s.toast(payload.data)
})
// The reader owns its live data, even when its tab is not open.
const opening = call('open', 'reader')
onMounted(() => opening.then(() => send('open')).catch(s.fail))
onUnmounted(() => {
  off()
  void opening.then(() => send('close')).catch(s.fail)
})
function update() {
  void send('update', { ...form.value })
}
async function clear() {
  if (!info.value) return
  const detail = '仅清除下载的原文和生成的译文。保留订阅自带的内容、阅读记录、收藏和批注。' +
    (info.value.legacy ? '部分旧文章没有单独保存摘要，清除后需联网重新加载。' : '') +
    (info.value.translating ? '正在进行的翻译将停止。' : '')
  if (await confirm.value!.ask('确认清除', detail)) await send('clear')
}
async function importFeed() {
  const file = input.value?.files?.[0]
  if (!file) return
  input.value!.value = ''
  if (file.size > 5 * 1024 * 1024) return s.toast('文件超过 5 MB')
  try {
    const text = await file.text()
    s.page = undefined
    s.navigate('reader')
    await send('import', text.replace(/^\uFEFF/, ''))
  } catch (e) { s.fail(e) }
}
</script>

<template>
  <template v-if="form && info">
    <h2 class="block">阅读与同步</h2>
    <label class="setting">正文字号
      <span class="flex">
        <input v-model.number="form.size" type="range" aria-label="正文字号" min="13" max="25" @change="update" />
        {{ form.size }} px
      </span>
    </label>
    <div class="setting">
      <span>字体</span>
      <GlassTrack class="segments" aria-label="字体">
        <button :aria-pressed="!form.serif" @click="form.serif = false; update()">无衬线</button>
        <button :aria-pressed="form.serif" @click="form.serif = true; update()">衬线</button>
      </GlassTrack>
    </div>
    <label class="setting">紧凑文章列表<input v-model="form.compact" type="checkbox" role="switch" @change="update" /></label>
    <label class="setting">应用打开时刷新
      <select v-model.number="form.interval" @change="update">
        <option :value="0">手动</option>
        <option v-for="n in [15, 30, 60, 180]" :key="n" :value="n">每 {{ n }} 分钟</option>
      </select>
    </label>
    <label class="wide">隐藏包含这些词的标题
      <input v-model="form.muted" placeholder="多个关键词用逗号分隔" @change="update" @keydown.esc="($event.target as HTMLInputElement).blur()" />
    </label>
    <CacheSetting :bytes="info.bytes" label="原文和译文缓存大小" @clear="clear">下载的原文和生成的译文</CacheSetting>
    <p v-if="info.error" role="alert">{{ info.error }}</p>
    <h2 class="block">导入与导出</h2>
    <div class="flex files">
      <input ref="input" hidden type="file" accept=".opml,.xml,.atom,.rss,.json" @change="importFeed" />
      <button class="btn" @click="input?.click()">导入订阅</button>
      <button class="btn" :disabled="!info.notes" @click="send('notes')">导出批注与摘录</button>
      <button class="btn" :disabled="!info.feeds" @click="send('opml')">导出 OPML</button>
    </div>
    <ConfirmDialog ref="confirm" />
  </template>
</template>

<style scoped>
input[type='range'] {
  width: clamp(85px, 14vw, 180px);
  padding: 0;
  border: 0;
  accent-color: var(--blue);
}
.files { flex-wrap: wrap; margin-top: 16px }
.setting { flex-wrap: wrap }
</style>
