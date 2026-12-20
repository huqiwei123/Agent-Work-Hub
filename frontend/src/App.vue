<script setup lang="ts">
import { computed, onMounted, onUnmounted, watch, ref, nextTick } from 'vue'
import I from '../../packages/ui/Icon.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import WindowControls from './WindowControls.vue'
import Home from './Home.vue'
import WidgetBoard from './WidgetBoard.vue'
import Market from './Market.vue'
import Modal from './Modal.vue'
import Assistant from './Assistant.vue'
import FileCenter from './FileCenter.vue'
import { useAgent } from './agent'
import SidebarApps from './SidebarApps.vue'
import RightSidebar from './RightSidebar.vue'
import Preferences from './Preferences.vue'
import UserAvatar from './UserAvatar.vue'
import { backgrounds } from './backgrounds'
import { useHub, call, icon } from './store'
import { dayKey } from '../../packages/shared/model'
import { clock, complete, scheduled } from '../../packages/shared/routine'
const s = useHub()
const wallpaper = computed(() => backgrounds.find((item) => item.id === s.appearance.background)?.src)
const agent = useAgent()
const host = ref<HTMLElement>()
const rightSidebar = ref<InstanceType<typeof RightSidebar>>()
const planBackdrop = ref('')
const userMenu = ref<HTMLElement>()
const menuOpen = ref(false)
const opener = ref<HTMLButtonElement>()
const preferences = ref<InstanceType<typeof Preferences>>()
watch(
  () => s.page,
  (page, old) => {
    if (!page && old && !s.modal) opener.value?.focus()
  },
  { flush: 'post' }
)
watch(
  [() => s.themeSource, () => s.dark, () => (s.preview ?? s.appearance).reduce],
  ([source, dark, reduce]) => call('theme', source, dark, reduce),
  { immediate: true }
)
watch(
  () => s.appearance.zoom,
  (zoom) => call('zoom', zoom),
  { immediate: true }
)
watch(
  () => s.general.rememberSize,
  (on) => call('windowPreference', on),
  { immediate: true }
)
function hideMenu() {
  userMenu.value?.hidePopover()
}
function selectUserAction(action: string) {
  hideMenu()
  s.show(action)
}
function moveFocus(step: number) {
  const buttons = Array.from(userMenu.value!.querySelectorAll('button'))
  const index = buttons.findIndex((button) => button === document.activeElement)
  buttons[(index + step + buttons.length) % buttons.length].focus()
}
watch(() => s.modal, hideMenu)
watch(() => s.modal, (current, previous) => {
  if (previous === 'help' && !current && !s.page) opener.value?.focus()
}, { flush: 'post' })
onUnmounted(() => window.removeEventListener('blur', hideMenu))
const nav = [
  ['home', 'grid', '工作台'],
  ['widgetBoard', 'layers', '组件台'],
  ['market', 'store', '应用市场'],
  ['bot', 'bot', '智能体'],
  ['folder', 'folder', '文件中心'],
]
const title = (id: string) => s.find(id)?.name
function go(id: string) {
  s.navigate(id)
}
function place() {
  const el = host.value
  if (!el || s.page || s.modal || (s.mini && menuOpen.value)) return call('place', '')
  const { x, y, width, height } = el.getBoundingClientRect()
  const scale = s.appearance.zoom / 100
  return call('place', s.active, {
    x: Math.round(x * scale),
    y: Math.round(y * scale),
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  })
}
const observer = new ResizeObserver(() => void place())
// In the collapsed sidebar the popover overlaps the native app view.
watch(menuOpen, () => {
  if (s.mini && host.value) void place()
})
let counted = ''
watch(
  () => s.active,
  () => {
    counted = ''
  }
)
watch(
  [
    host,
    () => s.active,
    () => s.find(s.active)?.hash,
    () => s.modal,
    () => s.mini,
    () => s.rightOpen,
    () => s.page,
  ],
  async (_, __, onCleanup) => {
    let stale = false
    onCleanup(() => { stale = true })
    observer.disconnect()
    await nextTick()
    if (stale) return
    document.querySelector('.tab.live')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    if (!host.value || s.modal || s.page) {
      // Native app views sit above the host dialog. Keep the current frame underneath it.
      if (host.value && !s.page && s.active === 'plan' && ['edit', 'timelineTask', 'newTodo'].includes(s.modal)) {
        const frame = await call('planBackdrop').catch(() => '')
        if (stale) return
        if (frame) {
          planBackdrop.value = frame
          await nextTick()
          await host.value?.querySelector('img')?.decode().catch(() => {})
          if (stale) return
        }
      } else planBackdrop.value = ''
      await place()
      return
    }
    observer.observe(host.value)
    const id = s.active
    try {
      await call('open', id)
      if (id === 'plan' && s.find(id)?.builtin) {
        await call('tell', id, 'plan-settings', {
          ...s.habits, clock12: s.general.clock12, categories: s.planCategories,
        })
      }
      await place()
      if (!stale) planBackdrop.value = ''
      if (id === s.active && counted !== id && !s.page && !s.modal) {
        counted = id
        s.countVisit(id)
      }
    } catch (error) {
      s.close(id)
      s.fail(error)
    }
  },
  { flush: 'post' }
)
onMounted(async () => {
  window.addEventListener('blur', hideMenu)
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.querySelector('select:open')) return
    if (s.page) {
      if (e.key === 'Escape' && !e.defaultPrevented && !e.isComposing) {
        // The same Escape must not cancel the create dialog restored on return.
        e.preventDefault()
        preferences.value?.back()
      }
      return
    }
    if (e.key === 'Escape' && menuOpen.value) return
    if (e.key === 'Escape' || (e.ctrlKey && e.key.toLowerCase() === 'k')) {
      e.preventDefault()
      s.keyboard(e.key)
    }
  })
  const reminded = new Set<string>()
  setInterval(() => {
    const now = dayKey()
    if (now !== s.today) {
      s.today = s.date = now
      reminded.clear()
    }
    const time = new Date()
    const pending = s.routines.filter(h => {
      const key = 'routine:' + h.id + '@' + h.reminder
      if (h.reminder !== clock(time) || reminded.has(key) || !scheduled(h, now) || complete(h, now)) return false
      reminded.add(key)
      return true
    })
    if (pending.length) {
      const text = '习惯打卡 · ' + pending.map(h => h.title).join('、')
      if (s.active === 'routine' && !s.page) void call('tell', 'routine', 'routine-reminder', text)
      else s.toast(text)
    }
    if (!s.alerts.enabled || (s.alerts.quiet && (time.getHours() >= 22 || time.getHours() < 8)))
      return
    const due = s.tasks.filter((t) => {
      const key = t.id + '@' + t.time
      const left = Date.parse(now + 'T' + t.time) - time.getTime()
      if (
        t.done ||
        !t.time ||
        !(left >= -30000 && left <= s.alerts.lead * 60000) ||
        reminded.has(key)
      )
        return false
      reminded.add(key)
      return true
    })
    if (due.length) s.toast(due.map((t) => t.time + ' ' + t.title).join('、'))
  }, 30000)
  await s.init()
  await agent.load()
})
</script>
<template>
  <Preferences v-if="s.page" ref="preferences" />
  <div
    v-show="!s.page"
    class="shell"
    :class="{ compact: s.mini, 'has-wallpaper': wallpaper }"
    :data-background="s.appearance.background"
  >
    <img v-if="wallpaper" class="wallpaper" :src="wallpaper" alt="" draggable="false" />
    <aside class="sidebar">
      <div class="brand">
        <img v-if="!s.mini" class="app-icon" src="/icon.png" width="40" alt="" /><span v-if="!s.mini">AWH</span
        ><span class="sp"></span
        ><button title="切换侧栏" class="muted" @click="s.mini = !s.mini">
          <I name="panel" />
        </button>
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
      <SidebarApps />
      <button
        class="workspace"
        :disabled="!s.ready"
        ref="opener"
        popovertarget="user-menu"
        :aria-label="s.user + '，用户菜单'"
        :title="s.user"
      >
        <UserAvatar :name="s.user" :avatar="s.profile.avatar" />
        <span v-if="!s.mini" class="cut">{{ s.user }}</span>
        <I v-if="!s.mini" name="down" :size="16" />
      </button>
      <div
        id="user-menu"
        class="menu-panel"
        ref="userMenu"
        popover="auto"
        role="group"
        aria-label="用户菜单"
        @beforetoggle="menuOpen = $event.newState === 'open'"
        @keydown.down.prevent="moveFocus(1)"
        @keydown.up.prevent="moveFocus(-1)"
      >
        <div class="r user-heading">
          <UserAvatar :name="s.user" :avatar="s.profile.avatar" />
          <span class="cut" :title="s.user">{{ s.user }}</span>
        </div>
        <hr />
        <button autofocus @click="selectUserAction('profile')"><I name="profile" />个人资料</button>
        <button @click="selectUserAction('settings')"><I name="settings" />设置</button>
        <button aria-haspopup="dialog" @click="selectUserAction('help')"><I name="help" />帮助</button>
        <hr />
        <button @click="selectUserAction('logout')"><I name="logout" />退出登录</button>
      </div>
    </aside>
    <main>
      <header @dblclick.self="call('max')">
        <GlassTrack actions class="arr" aria-label="浏览历史">
          <button title="后退" :disabled="s.pos === 0" @click="s.jump(-1)">
            <I name="left" :size="17" /></button
          ><button title="前进" :disabled="s.pos === s.history.length - 1" @click="s.jump(1)">
            <I name="right" :size="17" />
          </button>
        </GlassTrack>
        <GlassTrack v-if="s.ready && s.tabs.length" class="tabs" aria-label="应用标签">
          <div v-for="id in s.tabs" :key="id" class="tab" :class="{ live: id === s.active }">
            <button
              class="r"
              :aria-current="id === s.active ? 'page' : undefined"
              @click="go(id)"
            >
              <img class="app-icon" :src="icon(id)" width="16" alt="" />
              <span class="cut">{{ title(id) }}</span>
            </button>
            <button :aria-label="'关闭' + title(id)" @click="s.close(id)">
              <I name="close" :size="13" />
            </button>
          </div>
        </GlassTrack>
        <button title="打开应用" @click="s.show('search')"><I name="plus" :size="17" /></button
        ><span class="sp"></span>
        <button class="notify" title="今日提醒" @click="s.show('alerts')">
          <I name="bell" :size="19" />
        </button>
        <button
          v-if="s.activeApp && rightSidebar?.hasTabs"
          class="right-toggle"
          aria-controls="right-sidebar"
          :aria-expanded="s.rightOpen"
          :title="s.rightOpen ? '收起右侧栏' : '展开右侧栏'"
          @click="s.rightOpen = !s.rightOpen"
        >
          <I name="panel" :size="20" />
        </button>
        <div class="sep"></div>
        <WindowControls />
      </header>
      <div class="work">
        <section v-if="!s.ready" class="surface empty">正在读取工作空间…</section>
        <Home v-else-if="s.active === 'home'" />
        <WidgetBoard v-else-if="s.active === 'widgetBoard'" />
        <Market v-else-if="s.active === 'market'" />
        <Assistant v-else-if="s.active === 'bot' && agent.loaded" />
        <FileCenter v-else-if="s.active === 'folder'" />
        <div v-else-if="s.activeApp" ref="host" class="surface app-view">
          <img v-if="s.active === 'plan' && planBackdrop" :src="planBackdrop" alt="" draggable="false" />
        </div>
        <RightSidebar ref="rightSidebar" />
      </div>
    </main>
    <Modal v-if="s.modal" :key="s.modal" />
  </div>
  <div v-if="s.status && (!s.modal || s.page)" class="toast" role="status">{{ s.status }}</div>
</template>
