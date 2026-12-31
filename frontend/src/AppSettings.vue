<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { isCreativeApp } from '../../packages/shared/creative'
import { isFeed } from '../../packages/shared/feed'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import I from '../../packages/ui/Icon.vue'
import SystemFontPicker from '../../packages/ui/SystemFontPicker.vue'
import { covers, names } from '../../apps/notebook/art'
import FontSize from '../../apps/notebook/FontSize.vue'
import { fontSizes } from '../../apps/notebook/book'
import { systemFonts } from './systemFonts'
import { appSource, icon, useHub } from './store'
import FeatureModels from './FeatureModels.vue'
import BrowserSettings from './BrowserSettings.vue'
import CalloutSettings from './CalloutSettings.vue'
import FeedSettings from './FeedSettings.vue'
import LocalOptions from './LocalOptions.vue'
import PlanCategories from './PlanCategories.vue'
import ReaderSettings from './ReaderSettings.vue'

const s = useHub()
const busy = defineModel<boolean>('busy', { required: true })
const panel = ref<HTMLElement>()
const app = computed(() => s.loaded.find((item) => item.id === s.configAppId) ?? s.loaded[0])

const fonts = ref<Awaited<ReturnType<typeof systemFonts>>>()
const fontSize = ref(s.notebookFontSize)
async function loadFonts() {
  fonts.value = await systemFonts()
}
async function setFontSize(size: number) {
  fontSize.value = size
  try {
    await s.saveSettings({ notebookFontSize: size })
    s.notebookFontSize = size
  } catch (e) {
    fontSize.value = s.notebookFontSize
    s.fail(e)
  }
}
async function setNotebook(patch: Partial<Pick<typeof s,
  'notebookAutoComplete' | 'notebookSpellcheck' | 'notebookOutlineRuler' | 'notebookFont' | 'notebookCover'>>) {
  busy.value = true
  try {
    await s.saveSettings(patch)
    Object.assign(s, patch)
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
      <FeatureModels v-if="app.builtin" :app="app.id" :disabled="busy" />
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
      <details v-if="app.builtin && app.id === 'notebook'" class="default-cover">
        <summary class="setting">
          <span>新笔记默认封面</span>
          <span class="flex">
            <img v-if="s.notebookCover" :src="covers[s.notebookCover]" alt="" />
            {{ s.notebookCover ? names[s.notebookCover] : '无封面' }}
            <I name="down" :size="16" />
          </span>
        </summary>
        <div role="group" aria-label="选择默认封面">
          <button v-for="(src, key) in covers" :key="key" :title="names[key]" :aria-pressed="s.notebookCover === key"
            @click="setNotebook({ notebookCover: key })"><img :src="src" :alt="names[key]" loading="lazy" /></button>
          <button :aria-pressed="!s.notebookCover" @click="setNotebook({ notebookCover: '' })">无封面</button>
        </div>
      </details>
      <div v-if="app.builtin && app.id === 'notebook'" class="setting">
        <span>笔记默认字体
          <small class="font-preview cut" :style="{ fontFamily: s.notebookFont ? JSON.stringify(s.notebookFont) : undefined,
            fontSize: fontSize + 'px' }">山间清风 Aa 123</small>
        </span>
        <SystemFontPicker label="笔记默认字体" placeholder="系统默认" reset="系统默认"
          :value="s.notebookFont" :fonts="fonts" @load="loadFonts" @choose="setNotebook({ notebookFont: $event })" />
      </div>
      <div v-if="app.builtin && app.id === 'notebook'" class="setting">
        <span>笔记默认字号</span>
        <FontSize v-model="fontSize" label="笔记默认字号" reset="还原" :can-reset="fontSize !== fontSizes.base"
          @commit="setFontSize(fontSize)" @reset="setFontSize(fontSizes.base)" />
      </div>
      <label v-if="app.builtin && app.id === 'notebook'" class="setting">
        <span>拼写检查<small>在笔记标题和正文中标出可能的拼写错误。</small></span>
        <input type="checkbox" role="switch" aria-label="拼写检查" :checked="s.notebookSpellcheck"
          @change="setNotebook({ notebookSpellcheck: ($event.target as HTMLInputElement).checked })" />
      </label>
      <label v-if="app.builtin && app.id === 'notebook'" class="setting">
        <span>滚动大纲尺<small>悬停在正文右侧的刻度上查看章节。关闭后使用普通滚动条，不影响侧栏大纲。</small></span>
        <input type="checkbox" role="switch" aria-label="滚动大纲尺" :checked="s.notebookOutlineRuler"
          @change="setNotebook({ notebookOutlineRuler: ($event.target as HTMLInputElement).checked })" />
      </label>
      <div v-if="app.builtin && app.id === 'notebook'" class="setting">
        <span>AI 行内补全<small>自动模式会在停笔后将光标附近的文字发送给行内补全模型。</small></span>
        <GlassTrack class="segments" aria-label="AI 行内补全">
          <button :aria-pressed="!s.notebookAutoComplete" @click="setNotebook({ notebookAutoComplete: false })">手动</button>
          <button :aria-pressed="s.notebookAutoComplete" @click="setNotebook({ notebookAutoComplete: true })">自动</button>
        </GlassTrack>
      </div>
      <CalloutSettings v-if="app.builtin && app.id === 'notebook'" v-model:busy="busy" />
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
.default-cover summary { cursor: pointer }
.default-cover summary img { width: 94px; height: 36px; border-radius: 7px; object-fit: cover }
.default-cover[open] svg { transform: rotate(180deg) }
.default-cover > div { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 10px; padding: 14px 4px }
.default-cover button { padding: 0; background: var(--tint); border-radius: 8px; height: 50px; text-align: center }
.default-cover button img { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: inherit }
.default-cover button:hover, .default-cover [aria-pressed=true] { outline: 2px solid var(--blue); outline-offset: 2px }
.setting :deep(.font-picker), .setting .note-size { flex: none; width: min(215px, 48%) }
.font-preview { line-height: 40px }
</style>
