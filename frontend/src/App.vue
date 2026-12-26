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
import Wallpaper from './Wallpaper.vue'
import { backgrounds } from './backgrounds'
import { useHub, call, icon } from './store'
import { dayKey } from '../../packages/shared/model'
import { feedId } from '../../packages/shared/feed'
import { clock, complete, scheduled } from '../../packages/shared/routine'
const s = useHub()
const wallpaper = computed(() => backgrounds.find((item) => item.id === s.appearance.background))
const agent = useAgent()
const host = ref<HTMLElement>()
const rightSidebar = ref<InstanceType<typeof RightSidebar>>()
const backdrop = ref<{ id: string; src: string }>()
const userMenu = ref<HTMLElement>()
const menuOpen = ref(false)
const menuOverApp = computed(() => s.mini && menuOpen.value && !!host.value)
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
async function openApp(id: string) {
  await call('open', id)
  if (id === 'notebook' && s.find(id)?.builtin)
    await call('tell', id, 'notebook-completion', s.notebookAutoComplete)
  if (id === 'plan' && s.find(id)?.builtin) {
    await call('tell', id, 'plan-settings', {
      ...s.habits, clock12: s.general.clock12, categories: s.planCategories, folded: s.timelineFolded.plan,
    })
  }
}
const pulling = ref('')
const marker = ref<{ index: number; side: 'before' | 'after' }>()
let drag: { pointer: number; id: string; bar: DOMRect; x: number; y: number } | undefined
let suppressClick = false
let scrollFrame = 0
function startTab(e: PointerEvent, id: string) {
  if (!e.isPrimary || e.button !== 0) return
  suppressClick = false
  const tab = e.currentTarget as HTMLElement
  drag = { pointer: e.pointerId, id, bar: tab.closest('header')!.getBoundingClientRect(), x: e.clientX, y: e.clientY }
  tab.setPointerCapture(e.pointerId)
}
function markTab(strip: HTMLElement, clientX: number) {
  if (!drag) return
  const from = s.dockedTabs.indexOf(drag.id)
  let index = 0
  for (const [i, tab] of Array.from(strip.children).entries()) {
    if (i === from) continue
    const { left, width } = tab.getBoundingClientRect()
    if (clientX < left + width / 2 + (i < from ? 1 : -1)) break
    index++
  }
  marker.value = index === from ? undefined : { index, side: index < from ? 'before' : 'after' }
  const { left, right } = strip.getBoundingClientRect()
  const step = clientX < left + 24 ? -8 : clientX > right - 24 ? 8 : 0
  if (step && (step < 0 ? strip.scrollLeft > 0 : strip.scrollLeft + strip.clientWidth < strip.scrollWidth)) {
    scrollFrame = requestAnimationFrame(() => {
      strip.scrollLeft += step
      markTab(strip, clientX)
    })
  }
}
function moveTab(e: PointerEvent) {
  if (drag?.pointer !== e.pointerId) return
  const { id, bar, x, y } = drag
  if (!suppressClick && Math.hypot(e.clientX - x, e.clientY - y) <= 6) return
  suppressClick = true
  cancelAnimationFrame(scrollFrame)
  const outside = e.clientY < bar.top - 6 || e.clientY > bar.bottom + 6 ||
    e.clientX < bar.left - 6 || e.clientX > bar.right + 6
  pulling.value = outside ? id : ''
  if (outside) marker.value = undefined
  else markTab((e.currentTarget as HTMLElement).parentElement!, e.clientX)
}
function cancelTab() {
  cancelAnimationFrame(scrollFrame)
  drag = undefined
  pulling.value = ''
  marker.value = undefined
}
async function dropTab(e: PointerEvent) {
  if (drag?.pointer !== e.pointerId) return
  moveTab(e)
  const { id } = drag
  const detach = !!pulling.value
  const target = marker.value
  cancelTab()
  if (target) return s.reorderTab(id, target.index)
  if (!detach) return
  try {
    await openApp(id)
    if (s.dockedTabs.includes(id)) await call('appWindow', id)
  } catch (error) { s.fail(error) }
}
function place() {
  const el = host.value
  if (!el || s.page || s.modal || (menuOverApp.value && backdrop.value?.id === s.active)) return call('place', '')
  const { x, y, width, height } = el.getBoundingClientRect()
  // Keep protected views live beside the menu when no frame is available.
  const inset = menuOverApp.value ? Math.max(0, userMenu.value!.getBoundingClientRect().right - x + 6) : 0
  const scale = s.appearance.zoom / 100
  return call('place', s.active, {
    x: Math.round((x + inset) * scale),
    y: Math.round(y * scale),
    width: Math.round((width - inset) * scale),
    height: Math.round(height * scale),
  })
}
const observer = new ResizeObserver(() => void place())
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
    menuOverApp,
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
    if (!host.value || s.modal || s.page || menuOverApp.value) {
      // Native app views sit above the host's dialogs and account menu.
      const planDialog = s.active === 'plan' && ['edit', 'timelineTask', 'newTodo'].includes(s.modal)
      const feedDialog = s.active === feedId && s.modal === 'feed'
      if (host.value && !s.page && (planDialog || feedDialog || menuOverApp.value)) {
        const frame = await call('appBackdrop', s.active).catch(() => '')
        if (stale) return
        if (frame) {
          backdrop.value = { id: s.active, src: frame }
          await nextTick()
          await host.value?.querySelector('img')?.decode().catch(() => {
            if (!stale) backdrop.value = undefined
          })
          if (stale) return
        }
        if (menuOverApp.value && !backdrop.value) observer.observe(host.value)
      } else backdrop.value = undefined
      await place()
      return
    }
    observer.observe(host.value)
    const id = s.active
    try {
      await openApp(id)
      await place()
      if (!stale) backdrop.value = undefined
      if (id === s.active && counted !== id && !s.page && !s.modal) {
        counted = id
        if (id === feedId) void s.feed.tell('opened')
        s.countVisit(id)
      }
    } catch (error) {
      s.appFailed(id)
      s.fail(error)
    }
  },
  { flush: 'post' }
)
onMounted(async () => {
  window.addEventListener('blur', hideMenu)
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drag) {
      suppressClick = true
      cancelTab()
      return
    }
    if (e.key === 'Escape' && document.querySelector('select:open, #avatars:popover-open, .model-menu:popover-open')) return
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
    :class="{ compact: s.mini, 'has-wallpaper': wallpaper?.src }"
    :data-background="s.appearance.background"
  >
    <Wallpaper v-if="wallpaper?.src" :item="wallpaper" />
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
        <GlassTrack v-if="s.ready && s.dockedTabs.length" class="tabs" aria-label="应用标签">
          <div
            v-for="(id, index) in s.dockedTabs"
            :key="id"
            class="tab"
            :class="[{ live: id === s.active, pulling: id === pulling }, marker?.index === index && marker.side]"
            @pointerdown="startTab($event, id)"
            @pointermove="moveTab"
            @pointerup="dropTab"
            @lostpointercapture="cancelTab"
            @click="(!$event.detail || !suppressClick) && go(id)"
            @contextmenu.prevent="s.showTabMenu(id)"
          >
            <button class="r" :aria-current="id === s.active ? 'page' : undefined">
              <img class="app-icon" :src="icon(id)" width="16" alt="" draggable="false" />
              <span class="cut">{{ title(id) }}</span>
            </button>
            <span
              v-if="s.pinnedTabs.includes(id)"
              class="tab-pin"
              role="img"
              aria-label="已固定"
              title="已固定，右键可取消固定"
            >
              <I name="pin" :size="13" />
            </span>
            <button v-else :aria-label="'关闭' + title(id)" @pointerdown.stop @click.stop="s.closeTabs([id])">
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
          <img v-if="backdrop?.id === s.active" :src="backdrop.src" alt="" draggable="false" />
        </div>
        <RightSidebar ref="rightSidebar" />
      </div>
    </main>
    <Modal v-if="s.modal" :key="s.modal" />
  </div>
  <div v-if="s.status && (!s.modal || s.page)" class="toast" role="status">{{ s.status }}</div>
</template>
