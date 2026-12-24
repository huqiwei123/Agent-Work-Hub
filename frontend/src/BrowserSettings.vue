<script setup lang="ts">
import { ref } from 'vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { browserPreferences, homepage, type BrowserPreferences } from '../../packages/shared/browser'
import { call, useHub } from './store'

const s = useHub()
const prefs = ref<BrowserPreferences>()
const error = ref('')
call('settings').then(settings => prefs.value = browserPreferences(settings.browser)).catch(s.fail)

async function save(restore: boolean) {
  if (!prefs.value) return
  const url = homepage(prefs.value.homepage)
  if (url === undefined) {
    error.value = '请输入有效的 HTTP 或 HTTPS 网址'
    return
  }
  error.value = ''
  prefs.value = { homepage: url, restore }
  try {
    await s.saveSettings({ browser: prefs.value })
  } catch (e) { s.fail(e) }
}
</script>

<template>
  <template v-if="prefs">
    <div class="setting">
      <span>启动时<small v-if="prefs.restore">完整网址将保存在本机</small></span>
      <GlassTrack class="segments" aria-label="浏览器启动方式">
        <button :aria-pressed="!prefs.restore" @click="save(false)">打开默认网页</button>
        <button :aria-pressed="prefs.restore" @click="save(true)">恢复上次的标签页</button>
      </GlassTrack>
    </div>
    <label class="wide">默认网页
      <input v-model="prefs.homepage" placeholder="留空使用内置起始页" spellcheck="false" autocomplete="off"
        :aria-invalid="!!error" @change="save(prefs.restore)" @keydown.enter.prevent="($event.target as HTMLInputElement).blur()" />
    </label>
    <p v-if="error" role="alert">{{ error }}</p>
  </template>
</template>

<style scoped>
.setting { flex-wrap: wrap }
.wide { margin-block: 18px }
</style>
