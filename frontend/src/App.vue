<script setup lang="ts">
import { computed, onMounted, onUnmounted, watch, ref, nextTick } from 'vue'
import I from '../../packages/ui/Icon.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { splitEdge, type SplitEdge } from '../../packages/ui/splitEdge'
import WindowControls from './WindowControls.vue'
import Home from './Home.vue'
import WidgetBoard from './WidgetBoard.vue'
import Market from './Market.vue'
import Modal from './Modal.vue'
import Assistant from './Assistant.vue'
import FloatingAssistant from './FloatingAssistant.vue'
import AgentManager from './AgentManager.vue'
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
const work = ref<HTMLElement>()
const host = ref<HTMLElement>()
const rightSidebar = ref<InstanceType<typeof RightSidebar>>()
const backdrop = ref<Record<string, string>>({})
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
onUnmounted(() => {
  window.removeEventListener('blur', hideMenu)
  observer.disconnect()
  cancelTab()
})
const nav = [
  ['home', 'grid', '工作台'],
  ['widgetBoard', 'layers', '组件台'],
  ['market', 'store', '应用市场'],
  ['bot', 'bot', '智能体'],
  ['folder', 'folder', '文件中心'],
  ['agentManager', 'agents', '智能体管理'],
]
const title = (id: string) => s.find(id)?.name
function go(id: string) {
  s.navigate(id)
}
function sendNotebookSettings() {
  return call('tell', 'notebook', 'notebook-settings', {
    floatingAssistant: s.floatingAssistant && s.active === 'notebook',
    autoComplete: s.notebookAutoComplete, spellcheck: s.notebookSpellcheck, outlineRuler: s.notebookOutlineRuler,
    font: s.notebookFont, fontSize: s.notebookFontSize,
    callouts: s.notebookCallouts, cover: s.notebookCover, sidebarWidth: Number(localStorage.getItem('awh:notebookSidebarWidth')),
  })
}
watch([() => s.notebookFont, () => s.notebookFontSize, () => s.notebookAutoComplete, () => s.notebookSpellcheck,
  () => s.notebookOutlineRuler, () => s.notebookCallouts, () => s.notebookCover, () => s.floatingAssistant && s.active === 'notebook'], () => {
  if (s.tabs.includes('notebook') && s.find('notebook')?.builtin) void sendNotebookSettings().catch(s.fail)
})
async function openApp(id: string) {
  await call('open', id)
  if (id === 'pdf' && s.find(id)?.builtin) await s.restorePdf()
  if (id === 'notebook' && s.find(id)?.builtin) await sendNotebookSettings()
  if (id === 'plan' && s.find(id)?.builtin) {
    await call('tell', id, 'plan-settings', {
      ...s.habits, clock12: s.general.clock12, categories: s.planCategories, folded: s.timelineFolded.plan,
    })
  }
}
const pulling = ref('')
let edge: SplitEdge | undefined
function bounds(x: number, y: number, width: number, height: number) {
  const scale = s.appearance.zoom / 100
  const left = Math.round(x * scale), top = Math.round(y * scale)
  return {
    x: left, y: top,
    width: Math.round((x + width) * scale) - left,
    height: Math.round((y + height) * scale) - top,
  }
}
type TabPoint = Pick<PointerEvent, 'clientX' | 'clientY'>
function previewTabDrop(e: TabPoint, id: string): SplitEdge | 'detach' | undefined {
  const area = host.value ?? work.value
  if (!area) return
  const box = area.getBoundingClientRect()
  const side = splitEdge(e, box)
  if (!side) return 'detach'
  if (!s.canSplitTab(id)) return
  if (edge !== side) {
    const { x, y, width, height } = box
    const horizontal = side === 'left' || side === 'right'
    const ratio = s.pair?.axis === (horizontal ? 'x' : 'y') ? s.pair.ratio : 0.5
    const dx = side === 'right' ? width * ratio : 0
    const dy = side === 'bottom' ? height * ratio : 0
    const w = side === 'left' ? width * ratio : width - dx
    const h = side === 'top' ? height * ratio : height - dy
    void call('splitPreview', bounds(x + dx + 6, y + dy + 6, w - 12, h - 12))
  }
  return side
}
const marker = ref<{ index: number; side: 'before' | 'after' }>()
let drag: { pointer: number; id: string; tab: HTMLElement; bar: DOMRect; x: number; y: number } | undefined
let suppressClick = false
let scrollFrame = 0
function startTab(e: PointerEvent, id: string) {
  if (!e.isPrimary || e.button !== 0) return
  cancelTab()
  suppressClick = false
  const tab = e.currentTarget as HTMLElement
  drag = { pointer: e.pointerId, id, tab, bar: tab.closest('header')!.getBoundingClientRect(), x: e.clientX, y: e.clientY }
  // Capture can be lost when the cursor crosses a native view. Keep tracking the same press.
  window.addEventListener('pointermove', trackTab, true)
  window.addEventListener('pointerup', trackTab, true)
  window.addEventListener('pointercancel', trackTab, true)
  void call('tabDrag', true)
  tab.setPointerCapture(e.pointerId)
}
function trackTab(e: PointerEvent) {
  if (drag?.pointer !== e.pointerId) return
  if (e.type === 'pointerup') return dropTab(e)
  if (e.type === 'pointercancel' || !(e.buttons & 1)) return cancelTab()
  moveTab(e)
}
onUnmounted(window.desktop.listen(({ type, payload }) => {
  if (type !== 'tab-drag' || !drag) return
  if (payload.type === 'mouseUp') void dropTab(payload)
  else if (payload.type === 'mouseMove') moveTab(payload)
  else cancelTab()
}))
function markTab(strip: HTMLElement, clientX: number) {
  if (!drag) return
  const { id } = drag
  const from = s.tabGroups.findIndex(group => group.includes(id))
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
function moveTab(e: TabPoint) {
  if (!drag) return
  const { id, bar, x, y } = drag
  if (!suppressClick && Math.hypot(e.clientX - x, e.clientY - y) <= 6) return
  suppressClick = true
  cancelAnimationFrame(scrollFrame)
  const outside = e.clientY < bar.top - 6 || e.clientY > bar.bottom + 6 ||
    e.clientX < bar.left - 6 || e.clientX > bar.right + 6
  const target = outside ? previewTabDrop(e, id) : undefined
  pulling.value = target ? id : ''
  const side = target === 'detach' ? undefined : target
  if (edge && !side) void call('splitPreview', null)
  edge = side
  if (outside) marker.value = undefined
  else markTab(drag.tab.closest<HTMLElement>('.tabs')!, e.clientX)
}
function cancelTab() {
  if (!drag) return
  window.removeEventListener('pointermove', trackTab, true)
  window.removeEventListener('pointerup', trackTab, true)
  window.removeEventListener('pointercancel', trackTab, true)
  if (drag.tab.hasPointerCapture(drag.pointer)) drag.tab.releasePointerCapture(drag.pointer)
  cancelAnimationFrame(scrollFrame)
  void call('tabDrag', false)
  edge = undefined
  drag = undefined
  pulling.value = ''
  marker.value = undefined
}
async function dropTab(e: TabPoint) {
  if (!drag) return
  moveTab(e)
  const { id } = drag
  const detach = !!pulling.value
  const side = edge
  const target = marker.value
  cancelTab()
  if (target) return s.reorderTab(id, target.index)
  if (side) return s.splitTab(id, side)
  if (!detach) return
  try {
    await openApp(id)
    if (s.dockedTabs.includes(id)) await call('appWindow', id)
  } catch (error) { s.fail(error) }
}
function resizePair(ratio: number) {
  if (!s.pair || !host.value) return
  const { width, height } = host.value.getBoundingClientRect()
  // Keep the divider movable even when both sidebars leave very little space.
  const min = Math.min(0.32, s.pair.axis === 'x' ? 220 / width : 140 / height)
  s.pair.ratio = Math.max(min, Math.min(1 - min, ratio))
}
function moveDivider(e: PointerEvent) {
  if (!host.value || !s.pair || !(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) return
  const { x, y, width, height } = host.value.getBoundingClientRect()
  resizePair(s.pair.axis === 'x' ? (e.clientX - x) / width : (e.clientY - y) / height)
}
// Previewing a draft must keep its app assistant and tool definitions mounted.
const hostOverlay = computed(() => s.modal || (s.diagramId ? 'diagram' : ''))
function place() {
  const el = host.value
  if (!el || s.page || hostOverlay.value || (menuOverApp.value && backdrop.value[s.active])) return call('place', '')
  // Keep protected views live beside the menu when no frame is available.
  const menuRight = menuOverApp.value ? userMenu.value!.getBoundingClientRect().right + 6 : 0
  function measure(pane: Element) {
    const { x, y, width, height } = pane.getBoundingClientRect()
    const inset = Math.max(0, menuRight - x)
    return bounds(x + inset, y, Math.max(0, width - inset), height)
  }
  if (!s.pair) return call('place', s.active, measure(el))
  const panes = el.querySelectorAll('.split-pane')
  const index = s.pair.ids.indexOf(s.active)
  return call('place', s.active, measure(panes[index]), {
    id: s.companion, rect: measure(panes[1 - index]), pinnedAssistant: s.rightOpen && s.sidebarId === s.companion,
  })
}
const observer = new ResizeObserver(() => {
  if (s.pair) resizePair(s.pair.ratio)
  void place()
})
watch(() => s.pair?.ratio, () => void place(), { flush: 'post' })
let counted: string[] = []
watch(
  [
    host,
    () => s.active,
    () => s.find(s.active)?.hash,
    () => s.pair?.ids,
    () => s.sidebarId,
    () => s.companion && s.find(s.companion)?.hash,
    hostOverlay,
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
    const ids: string[] = s.pair?.ids ?? (s.activeApp ? [s.active] : [])
    counted = counted.filter(id => ids.includes(id))
    if (!host.value || hostOverlay.value || s.page || menuOverApp.value) {
      // Native app views sit above the host's dialogs and account menu.
      const planDialog = s.active === 'plan' && ['edit', 'timelineTask', 'newTodo'].includes(s.modal)
      const feedDialog = s.active === feedId && s.modal === 'feed'
      if (host.value && !s.page && (s.modal === 'search' || s.diagramId || planDialog || feedDialog || menuOverApp.value)) {
        const frames = await Promise.all(ids.map(id => call('appBackdrop', id).catch(() => '')))
        if (stale) return
        backdrop.value = {}
        if (frames.every(Boolean) || !menuOverApp.value) {
          backdrop.value = Object.fromEntries(ids.map((id, i) => [id, frames[i]]))
          await nextTick()
          await Promise.all(Array.from(host.value?.querySelectorAll('img') ?? [], img => img.decode().catch(() => {
            if (!stale) backdrop.value = {}
          })))
          if (stale) return
        }
        if (menuOverApp.value && !backdrop.value[s.active]) observer.observe(host.value)
      } else backdrop.value = {}
      await place()
      return
    }
    observer.observe(host.value)
    for (const id of ids) {
      try {
        await openApp(id)
      } catch (error) {
        s.appFailed(id)
        return s.fail(error)
      }
      if (stale) return
    }
    await place()
    if (stale) return
    backdrop.value = {}
    for (const id of ids) {
      if (counted.includes(id)) continue
      if (id === feedId) void s.feed.tell('opened')
      s.countVisit(id)
    }
    counted = ids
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
    if (s.active === 'notebook' && s.activeApp?.builtin && !s.modal && !e.defaultPrevented && !e.isComposing &&
        (e.metaKey || e.ctrlKey) && !e.altKey && (e.key.toLowerCase() === 'f' || e.code === 'KeyF') &&
        !document.querySelector('dialog[open], :popover-open')) {
      e.preventDefault()
      void call('tell', 'notebook', 'notebook-find', e.shiftKey).catch(s.fail)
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
            v-for="(group, index) in s.tabGroups"
            :key="group[0]"
            class="tab"
            :class="[{ live: group.includes(s.active), pulling: group.includes(pulling) }, marker?.index === index && marker.side]"
            @dragstart.prevent
          >
            <div
              v-for="id in group"
              :key="id"
              class="r tab-member"
              @pointerdown="startTab($event, id)"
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
              <button
                v-if="id === group.at(-1) && group.some(app => !s.pinnedTabs.includes(app))"
                class="tab-close"
                :aria-label="group.length > 1 ? '关闭分屏标签页' : '关闭' + title(id)"
                @pointerdown.stop
                @click.stop="s.closeTabs(group)"
              >
                <I name="close" :size="13" />
              </button>
            </div>
          </div>
        </GlassTrack>
        <button title="打开应用" @click="s.show('search')"><I name="plus" :size="17" /></button>
        <button v-if="s.pair" title="退出分屏" @click="s.endSplit"><I name="expand" :size="17" /></button>
        <span class="sp"></span>
        <button class="notify" title="今日提醒" @click="s.show('alerts')">
          <I name="bell" :size="19" />
        </button>
        <button
          v-if="s.activeApp && rightSidebar?.hasTabs"
          class="right-toggle"
          aria-controls="right-sidebar"
          :aria-expanded="s.rightOpen"
          :title="s.rightOpen ? '收起右侧栏' : '展开右侧栏'"
          @click="rightSidebar.toggle()"
        >
          <I name="panel" :size="20" />
        </button>
        <div class="sep"></div>
        <WindowControls />
      </header>
      <div ref="work" class="work">
        <section v-if="!s.ready" class="surface empty">正在读取工作空间…</section>
        <Home v-else-if="s.active === 'home'" />
        <WidgetBoard v-else-if="s.active === 'widgetBoard'" />
        <Market v-else-if="s.active === 'market'" />
        <Assistant v-else-if="s.active === 'bot' && agent.loaded" />
        <FileCenter v-else-if="s.active === 'folder'" />
        <AgentManager v-else-if="s.active === 'agentManager'" />
        <div v-else-if="s.activeApp" ref="host" class="surface app-view" :data-split="s.pair?.axis">
          <template v-if="s.pair">
            <div class="split-pane" :style="{ flexGrow: s.pair.ratio }">
              <img v-if="backdrop[s.pair.ids[0]]" :src="backdrop[s.pair.ids[0]]" alt="" draggable="false" />
            </div>
            <div
              class="split-divider"
              role="separator"
              tabindex="0"
              aria-label="调整分屏比例"
              :aria-orientation="s.pair.axis === 'x' ? 'vertical' : 'horizontal'"
              :aria-valuenow="Math.round(s.pair.ratio * 100)"
              title="拖动调整分屏比例，双击均分"
              @pointerdown.left.prevent="($event.currentTarget as HTMLElement).setPointerCapture($event.pointerId)"
              @pointermove="moveDivider"
              @dblclick="resizePair(0.5)"
              @keydown.left.up.prevent="resizePair(s.pair.ratio - 0.05)"
              @keydown.right.down.prevent="resizePair(s.pair.ratio + 0.05)"
            ></div>
            <div class="split-pane" :style="{ flexGrow: 1 - s.pair.ratio }">
              <img v-if="backdrop[s.pair.ids[1]]" :src="backdrop[s.pair.ids[1]]" alt="" draggable="false" />
            </div>
          </template>
          <img v-else-if="backdrop[s.active]" :src="backdrop[s.active]" alt="" draggable="false" />
        </div>
        <RightSidebar ref="rightSidebar" />
        <FloatingAssistant v-if="s.floatingAssistant && agent.loaded && !menuOverApp" />
      </div>
    </main>
    <Modal v-if="s.modal" :key="s.modal" />
  </div>
  <div v-if="s.status && (!s.modal || s.page)" class="toast" role="status">{{ s.status }}</div>
</template>
