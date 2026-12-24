<script setup lang="ts">
import { computed, nextTick, onUnmounted, shallowRef } from 'vue'
import type { AppInfo } from '../../packages/shared/model'
import { icon, useHub } from './store'

const s = useHub()
const props = defineProps<{ home?: boolean }>()
let press: { event: PointerEvent; app: AppInfo } | undefined
const drag = shallowRef<ReturnType<typeof target>>()
let scrollFrame = 0
const removing = computed(() => props.home && drag.value?.index === -1)
const preview = computed(() => {
  const apps = props.home ? s.favorites : s.sidebarApps
  const point = drag.value
  if (!point || !press || point.index < 0 || (!props.home && !point.sidebar)) return apps
  return placed(apps, press.app, point.index)
})
function placed(list: AppInfo[], app: AppInfo, index: number) {
  const apps = list.filter(a => a.id !== app.id)
  if (index >= 0) apps.splice(index, 0, app)
  return apps
}
function start(event: PointerEvent, app: AppInfo) {
  if (!event.isPrimary || event.button !== 0) return
  const button = event.currentTarget as HTMLElement
  button.setPointerCapture(event.pointerId)
  press = { event, app }
}
function target(x: number, y: number) {
  const hit = document.elementFromPoint(x, y)
  const sidebar = props.home ? null : hit?.closest<HTMLElement>('#installed-apps')
  const row = sidebar ?? hit?.closest('.home-favorites')
  if (!row) return { x, y, sidebar, index: -1 }
  if (!sidebar && !props.home) return { x, y, sidebar, index: s.favorites.length }
  const buttons = [...row.querySelectorAll('button')]
  const index = buttons.findIndex((button, i) => {
    const bounds = button.getBoundingClientRect()
    if (y >= bounds.bottom) return false
    return !!sidebar || x < bounds.right || buttons[i + 1]?.offsetTop !== button.offsetTop
  })
  return { x, y, sidebar, index: index === -1 ? buttons.length - 1 : index }
}
function update(x: number, y: number) {
  cancelAnimationFrame(scrollFrame)
  const point = target(x, y)
  drag.value = point
  const list = point.sidebar
  if (!list) return
  const { top, bottom } = list.getBoundingClientRect()
  const direction = y < top + 20 ? -1 : y > bottom - 20 ? 1 : 0
  if (!direction) return
  scrollFrame = requestAnimationFrame(() => {
    const previous = list.scrollTop
    list.scrollTop += direction * 4
    if (previous !== list.scrollTop) update(x, y)
  })
}
function move(event: PointerEvent) {
  if (press?.event.pointerId !== event.pointerId) return
  const { clientX: x, clientY: y } = event
  if (!drag.value) {
    if (Math.hypot(x - press.event.clientX, y - press.event.clientY) < 5) return
    // Transfer capture off the button so releasing a drag never opens the app.
    const list = event.currentTarget as HTMLElement
    list.setPointerCapture(event.pointerId)
    // Keep Escape on the list as reordering moves the focused button.
    list.focus({ preventScroll: true })
  }
  update(x, y)
}
function cancel() {
  cancelAnimationFrame(scrollFrame)
  press = undefined
  drag.value = undefined
}
onUnmounted(cancel)
async function drop(event: PointerEvent) {
  if (press?.event.pointerId !== event.pointerId) return
  const { app } = press
  const point = drag.value && target(event.clientX, event.clientY)
  cancel()
  if (!point || !s.enabled(app.id)) return
  const { sidebar, index } = point
  if (sidebar) {
    if (index >= 0 && s.sidebarApps[index]?.id !== app.id)
      await s.saveSidebarOrder(placed(s.sidebarApps, app, index))
    return
  }
  if (!props.home && (index < 0 || s.favorites.some(a => a.id === app.id))) return
  await s.saveFavorites(placed(s.favorites, app, index))
  if (index >= 0) {
    await nextTick()
    document.querySelector(`.home-favorites [data-app="${app.id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
}
function escape(event: KeyboardEvent) {
  if (!drag.value) return
  event.stopPropagation()
  if (event.currentTarget instanceof HTMLElement) event.currentTarget.blur()
  cancel()
}
</script>

<template>
  <div
    tabindex="-1"
    :class="{ adding: !home && drag && !drag.sidebar && drag.index >= 0 }"
    @pointermove="move"
    @pointerup="drop"
    @pointercancel="cancel"
    @lostpointercapture.self="cancel"
    @keydown.esc="escape"
  >
    <slot :start="start" :preview="preview" :dragging="drag && press?.app.id" />
    <Teleport to="body">
      <div
        v-if="drag && press"
        class="r drag-app"
        :class="{ removing }"
        :style="{ left: drag.x + 'px', top: drag.y + 'px' }"
      >
        <img class="app-icon" :src="icon(press.app.id)" width="19" alt="" />
        <span class="cut">{{ removing ? '松开移除' : press.app.name }}</span>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.drag-app {
  position: fixed;
  z-index: 10;
  pointer-events: none;
  translate: 10px 10px;
  gap: 9px;
  max-width: 200px;
  padding: 8px 12px;
  background: var(--paper);
  border: 1px solid var(--border);
  border-radius: 9px;
  box-shadow: 0 4px 15px #17284a26;
}
.drag-app.removing {
  color: light-dark(#b63530, #ff9c97);
  border-color: currentColor;
}
</style>
