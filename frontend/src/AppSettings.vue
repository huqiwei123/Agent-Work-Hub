<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { isCreativeApp } from '../../packages/shared/creative'
import { isFeed } from '../../packages/shared/feed'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { appSource, icon, useHub } from './store'
import BrowserSettings from './BrowserSettings.vue'
import FeedSettings from './FeedSettings.vue'
import LocalOptions from './LocalOptions.vue'
import PlanCategories from './PlanCategories.vue'
import ReaderSettings from './ReaderSettings.vue'

const s = useHub()
const busy = defineModel<boolean>('busy', { required: true })
const panel = ref<HTMLElement>()
const app = computed(() => s.loaded.find((item) => item.id === s.configAppId) ?? s.loaded[0])

async function setCompletion(enabled: boolean) {
  busy.value = true
  try {
    await s.saveSettings({ notebookAutoComplete: enabled })
    s.notebookAutoComplete = enabled
  } catch (e) { s.fail(e) } finally { busy.value = false }
}

onMounted(() => {
  panel.value?.querySelector('.app-entry[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
})
onUnmounted(() => { s.configAppId = '' })
</script>

<template>
  <div v-if="app" ref="panel" class="app-settings">
    <GlassTrack class="app-list scroll" aria-label="已安装应用">
      <button
        v-for="item in s.loaded"
        :key="item.id"
        class="app-entry flex"
        :title="item.name"
        :aria-pressed="item.id === app.id"
        :disabled="busy"
        @click="s.configureApp(item.id)"
      >
        <img class="app-icon" width="24" :src="icon(item.id)" alt="" />
        <span class="cut">{{ item.name }}</span>
      </button>
    </GlassTrack>
    <fieldset :key="app.id" class="app-detail scroll" :disabled="busy" aria-labelledby="app-name">
      <div class="app-summary flex">
        <img class="app-icon" width="44" :src="icon(app.id)" alt="" />
        <div class="sp">
          <h2 id="app-name">{{ app.name }}</h2>
          <small>{{ appSource(app) }} · v{{ app.version }} · {{ app.id }}</small>
        </div>
        <small>已安装</small>
      </div>
      <FeedSettings v-if="isFeed(app)" />
      <BrowserSettings v-if="app.builtin && app.id === 'browser'" />
      <LocalOptions v-if="!app.builtin && app.settings?.length" :app="app" v-model:busy="busy" />
      <PlanCategories v-if="app.builtin && app.id === 'plan'" v-model:busy="busy" />
      <div v-if="app.builtin && app.id === 'routine'" class="setting">
        <span>习惯与提醒</span><button class="btn" @click="s.openRoutine('管理').catch(s.fail)">管理习惯</button>
      </div>
      <div v-if="app.builtin && app.id === 'notebook'" class="setting">
        <span>文档与文件夹</span><button class="btn" @click="s.page = undefined; s.navigate(app.id)">打开笔记本</button>
      </div>
      <div v-if="app.builtin && app.id === 'notebook'" class="setting">
        <span>AI 行内补全<small>自动模式会在停笔后将光标附近的文字发送给默认模型。</small></span>
        <GlassTrack class="segments" aria-label="AI 行内补全">
          <button :aria-pressed="!s.notebookAutoComplete" @click="setCompletion(false)">手动</button>
          <button :aria-pressed="s.notebookAutoComplete" @click="setCompletion(true)">自动</button>
        </GlassTrack>
      </div>
      <ReaderSettings v-if="app.builtin && app.id === 'reader'" />
      <div v-if="isCreativeApp(app) || (app.builtin && ['browser', 'bookmarks', 'vault'].includes(app.id))" class="setting">
        <span>{{ app.description }}</span>
        <button class="btn" @click="s.page = undefined; s.navigate(app.id)">打开{{ app.name }}</button>
      </div>
    </fieldset>
  </div>
  <p v-else>暂无已安装的应用。</p>
</template>

<style scoped>
.app-settings {
  display: grid;
  grid-template-columns: clamp(150px, 24%, 224px) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  flex: 1;
  min-height: 0;
}
.app-list {
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
  padding: 4px 6px 8px 4px;
  border-right: 1px solid var(--border);
  --glass-radius: 10px;
}
.app-entry {
  min-height: 46px;
  padding: 0 12px;
  font-weight: 500;
}
.app-entry[aria-pressed='false']:hover {
  background: var(--tint);
}
.app-settings .app-detail {
  padding: 4px 6px 12px clamp(18px, 2.5vw, 36px);
}
.app-summary .sp {
  min-width: 0;
  overflow-wrap: anywhere;
}
.app-summary h2 {
  font-size: 19px;
}
</style>
