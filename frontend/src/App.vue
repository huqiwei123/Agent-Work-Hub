<script setup lang="ts">
import { onMounted, watch, ref, nextTick } from 'vue'
import I from '../../packages/ui/Icon.vue'
import Home from './Home.vue'
import Market from './Market.vue'
import Modal from './Modal.vue'
import Assistant from './Assistant.vue'
import { useHub, call, icon } from './store'
import { dayKey } from '../../packages/shared/model'
const s = useHub()
const host = ref<HTMLElement>()
const nav = [
  ['home', 'grid', '工作台'],
  ['market', 'store', '应用市场'],
  ['bot', 'bot', '智能体'],
  ['folder', 'folder', '文件中心'],
]
const title = (id: string) => nav.find((n) => n[0] === id)?.[2] || s.find(id)?.name
function go(id: string) {
  if (id === 'bot' || id === 'folder') s.show(id)
  else s.navigate(id)
}
function place() {
  const el = host.value
  if (!el || s.modal) return call('place', '')
  const { x, y, width, height } = el.getBoundingClientRect()
  return call('place', s.active, {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  })
}
const observer = new ResizeObserver(() => void place())
watch(
  [host, () => s.active, () => s.modal, () => s.mini, () => s.assistant],
  async () => {
    observer.disconnect()
    await nextTick()
    document.querySelector('.tab.live')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    if (!host.value || s.modal) {
      await place()
      return
    }
    observer.observe(host.value)
    const id = s.active
    try {
      await call('open', id)
      await place()
    } catch (error) {
      s.close(id)
      s.fail(error)
    }
  },
  { flush: 'post' }
)
onMounted(async () => {
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || (e.ctrlKey && e.key.toLowerCase() === 'k')) {
      e.preventDefault()
      s.keyboard(e.key)
    }
  })
  setInterval(() => {
    const now = dayKey()
    if (now !== s.today) {
      s.today = s.date = now
    }
  }, 30000)
  await s.init()
})
</script>
<template>
  <div class="shell" :class="{ compact: s.mini }">
    <aside class="sidebar">
      <div class="brand">
        <img v-if="!s.mini" src="/logo.svg" width="35" alt="" /><span v-if="!s.mini">AWH</span
        ><span class="sp"></span
        ><button title="切换侧栏" class="muted" @click="s.mini = !s.mini"><I name="panel" /></button>
      </div>
      <button class="search" title="搜索" @click="s.show('search')">
        <I name="search" :size="17" /><template v-if="!s.mini"
          >搜索<span class="sp"></span><span class="key">Ctrl K</span></template
        >
      </button>
      <button
        v-for="[id, ic, name] in nav"
        :key="id"
        class="nav"
        :title="name"
        :class="{ active: s.active === id }"
        @click="go(id)"
      >
        <I :name="ic" :size="19" /><span v-if="!s.mini">{{ name }}</span>
      </button>
      <div class="hair"></div>
      <div class="r cap">
        <template v-if="!s.mini">我的应用<span class="sp"></span></template
        ><button title="添加应用" @click="go('market')"><I name="plus" :size="16" /></button>
      </div>
      <div class="sp scroll appList">
        <button
          v-for="a in s.loaded"
          :key="a.id"
          class="nav"
          :class="{ active: s.active === a.id }"
          :title="a.name"
          @click="s.navigate(a.id)"
          @contextmenu.prevent="s.manage(a)"
        >
          <img :src="icon(a.id)" width="19" alt="" /><span v-if="!s.mini" class="cut">{{ a.name }}</span>
        </button>
      </div>
      <button class="nav" title="设置" @click="s.show('settings')">
        <I name="settings" :size="19" /><span v-if="!s.mini">设置</span>
      </button>
      <div class="hair"></div>
      <button class="workspace" title="工作空间" @click="s.show('settings')">
        <span class="avatar">{{ s.user[0] }}</span>
        <div v-if="!s.mini" class="cut">
          {{ s.user }} 的工作空间
          <div class="sm"><span class="dot"></span>本地运行</div>
        </div>
        <span class="sp"></span><I v-if="!s.mini" name="swap" :size="16" />
      </button>
    </aside>
    <main>
      <header @dblclick.self="call('max')">
        <div class="arr">
          <button title="后退" :disabled="s.pos === 0" @click="s.jump(-1)">
            <I name="left" :size="17" /></button
          ><button title="前进" :disabled="s.pos === s.history.length - 1" @click="s.jump(1)">
            <I name="right" :size="17" />
          </button>
        </div>
        <div class="r tabs">
          <div v-for="id in s.tabs" :key="id" class="tab" :class="{ live: id === s.active }">
            <button class="r" @click="go(id)">
              <I
                v-if="id === 'home' || id === 'market'"
                :name="id === 'home' ? 'home' : 'store'"
                :size="16"
              /><img v-else :src="icon(id)" width="16" alt="" /><span class="cut">{{ title(id) }}</span>
            </button>
            <button v-if="id !== 'home'" :aria-label="'关闭' + title(id)" @click="s.close(id)">
              <I name="close" :size="13" />
            </button>
          </div>
        </div>
        <button title="打开应用" @click="s.show('search')"><I name="plus" :size="17" /></button
        ><span class="sp"></span>
        <button class="notify" title="今日提醒" @click="s.show('alerts')">
          <I name="bell" :size="19" /></button
        ><button class="aik r" @click="s.assistant = !s.assistant"><I name="spark" />AI 助手</button>
        <div class="sep"></div>
        <div class="controls r">
          <button
            v-for="(id, j) in ['min', 'max', 'quit']"
            :key="id"
            :title="['最小化', '最大化或还原', '关闭'][j]"
            @click="call(id)"
          >
            <I :name="id === 'quit' ? 'close' : id" :size="16" />
          </button>
        </div>
      </header>
      <div class="work" :class="{ withAI: s.assistant }">
        <section v-if="!s.ready" class="surface empty">正在读取工作空间…</section>
        <Home v-else-if="s.active === 'home'" />
        <Market v-else-if="s.active === 'market'" />
        <div v-else ref="host" class="surface"></div>
        <Assistant v-show="s.assistant" />
      </div>
    </main>
    <Modal v-if="s.modal" :key="s.modal" />
    <div v-if="s.status && !s.modal" class="toast" role="status">{{ s.status }}</div>
  </div>
</template>
