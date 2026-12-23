<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { Catalog } from '../../packages/shared/model'
import { appSource, call, useHub } from './store'
import { cardPhoto, resetCard, tiltCard } from './cardEffects'
import CardIcon from './CardIcon.vue'
import Workshop from './Workshop.vue'
import I from '../../packages/ui/Icon.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
const s = useHub(),
  filter = ref('全部应用'),
  q = ref('')
const uploading = ref(false)
const mode = ref<'create' | 'edit'>()
async function imported(id: string, install: boolean) {
  mode.value = undefined
  filter.value = '本地应用'
  q.value = ''
  await nextTick()
  const card = results.value?.querySelector('[data-app="' + id + '"]')
  card?.scrollIntoView({ block: 'nearest' })
  card?.querySelector('button')?.focus({ preventScroll: true })
  const app = s.find(id)
  if (install && app && !app.enabled) s.manage(app)
  else s.toast('已添加到本地应用，请确认安装')
}
const results = ref<HTMLElement>()
const list = computed(() =>
  s.apps.filter(
    (a) =>
      (filter.value === '全部应用' || (filter.value === '已安装' ? a.enabled : appSource(a) === filter.value)) &&
      (a.name + a.id).toLowerCase().includes(q.value.trim().toLowerCase())
  )
)
watch([filter, q], () => results.value?.scrollTo(0, 0))
async function scan() {
  await s.applyCatalog(await call('scan'))
  s.toast('应用目录已刷新')
}
async function folder() {
  const err = await call('folder', 'apps')
  if (err) s.toast(err)
}
async function upload() {
  if (uploading.value) return
  uploading.value = true
  try {
    const result: { id: string; catalog: Catalog } | null = await call('importApp')
    if (!result) return
    await s.applyCatalog(result.catalog)
    await imported(result.id, false)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    s.toast(message.replace(/^Error invoking remote method 'host': Error: /, ''))
  } finally {
    uploading.value = false
  }
}
</script>
<template>
  <Workshop v-if="mode" :mode="mode" @back="mode = undefined" @imported="imported" />
  <div v-else class="content market surface">
    <div class="r titlebar">
      <h1>应用市场</h1>
      <div class="sp"></div>
      <button class="btn" :disabled="uploading" @click="upload" title="选择 .js 脚本或应用包中的 manifest.json">
        <I name="arrow" :size="16" />上传应用
      </button>
      <button class="btn" @click="folder"><I name="folder" :size="16" />打开应用目录</button
      ><button class="btn" title="刷新" @click="scan"><I name="refresh" :size="16" /></button>
    </div>
    <div class="meet">
      <img class="art" src="/artwork.svg" alt="" />
      <h2>用 AI 打造专属应用</h2>
      <p>描述你的想法，让 AI 为你创建或改进应用。</p>
      <div class="r workshop-actions">
        <button class="btn primary" @click="mode = 'create'">
          <I name="spark" :size="16" />创建应用
        </button>
        <button class="btn primary" @click="mode = 'edit'"><I name="edit" :size="16" />修改应用</button>
      </div>
    </div>
    <div class="switch">
      <GlassTrack class="segments" aria-label="应用筛选">
        <button
          v-for="title in ['全部应用', '官方应用', '本地应用', '已安装']"
          :key="title"
          :aria-pressed="filter === title"
          @click="filter = title"
        >
          {{ title }}
        </button>
      </GlassTrack>
      <div class="sp"></div>
      <label class="search"
        ><I name="search" :size="16" /><input v-model="q" type="search" placeholder="搜索应用"
      /></label>
    </div>
    <div ref="results" class="market-list scroll" role="region" aria-label="应用列表" tabindex="0">
      <details v-if="s.issues.length" class="danger">
        <summary>有 {{ s.issues.length }} 个应用无法注册</summary>
        <p v-for="issue in s.issues" :key="issue">{{ issue }}</p>
      </details>
      <div class="shelf">
        <div
          v-for="a in list"
          :key="a.id"
          :data-app="a.id"
          class="product-slot card-slot"
          @pointermove="tiltCard"
          @pointerleave="resetCard"
          @pointercancel="resetCard"
        >
          <div class="product glass-marker tilt-card">
            <span v-if="a.cardImages?.light || a.cardImages?.dark" class="card-photo"
              aria-hidden="true" :style="{ backgroundImage: 'url(' + cardPhoto(a, s.dark) + ')' }"></span>
            <span class="card-sheen" aria-hidden="true"></span>
            <div class="r">
              <CardIcon :app="a.id" :size="46" />
              <div class="sp cut">
                <h3 class="cut" :title="a.name">{{ a.name }}</h3>
                <div class="sm">{{ appSource(a) }}</div>
              </div>
            </div>
            <p class="cut">{{ a.description || a.id }}</p>
            <div class="product-actions" role="group" :aria-label="a.name">
              <button v-if="a.enabled" class="chip glass-marker" @click="s.navigate(a.id)">打开</button>
              <button v-if="a.enabled" class="chip glass-marker configure" @click="s.configureApp(a.id)">
                配置
              </button>
              <button v-if="!a.builtin" class="chip glass-marker" :class="{ uninstall: a.enabled }" @click="s.manage(a)">
                {{ a.enabled ? '卸载' : '安装' }}
              </button>
              <button v-if="!a.builtin" class="chip glass-marker uninstall" @click="s.manage(a, 'removeApp')">
                移除
              </button>
            </div>
          </div>
        </div>
      </div>
      <div v-if="!list.length" class="empty muted">
        {{
          q
            ? '未找到匹配的应用，请更换关键词。'
            : '没有此类应用。可点击「上传应用」选择 .js 脚本或 manifest.json。'
        }}
      </div>
    </div>
  </div>
</template>

<style scoped>
.workshop-actions { position: relative; gap: 10px }
.workshop-actions .btn { height: 35px }
.market {
  display: flex;
  flex-direction: column;
  overflow: clip;
  padding-bottom: 0;
  container-type: inline-size;
}
.market-list {
  flex: 1;
  min-height: 0;
  overflow-x: hidden;
  overscroll-behavior-y: contain;
  margin-inline: calc(-1 * var(--pad));
  padding: 0 0 36px var(--pad);
}
.market-list > * {
  width: 100cqw;
}
</style>
