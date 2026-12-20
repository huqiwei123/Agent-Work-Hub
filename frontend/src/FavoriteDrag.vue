<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import type { AppInfo } from '../../packages/shared/model'
import { icon, useHub } from './store'

const s = useHub()
const props = defineProps<{ home?: boolean }>()
let press: { event: PointerEvent; app: AppInfo } | undefined
const drag = ref<{ x: number; y: number; index: number }>()
const removing = computed(() => props.home && drag.value?.index === -1)
const preview = computed(() => {
  if (!props.home || !drag.value || !press || removing.value) return s.favorites
  return placed(press.app, drag.value.index)
})
function placed(app: AppInfo, index: number) {
  const apps = s.favorites.filter(a => a.id !== app.id)
  if (index >= 0) apps.splice(index, 0, app)
  return apps
}
function start(event: PointerEvent, app: AppInfo) {
  if (!event.isPrimary || event.button !== 0 || s.active !== 'home') return
  const button = event.currentTarget as HTMLElement
  button.setPointerCapture(event.pointerId)
  press = { event, app }
}
function targetIndex(event: PointerEvent) {
  const row = document.elementFromPoint(event.clientX, event.clientY)?.closest('.home-favorites')
  if (!row) return -1
  if (!props.home) return s.favorites.length
  const buttons = [...row.querySelectorAll('button')]
  const index = buttons.findIndex(button => event.clientX < button.getBoundingClientRect().right)
  return index === -1 ? buttons.length - 1 : index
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
  drag.value = { x, y, index: targetIndex(event) }
}
function cancel() {
  press = undefined
  drag.value = undefined
}
async function drop(event: PointerEvent) {
  if (press?.event.pointerId !== event.pointerId) return
  const { app } = press
  const index = drag.value && targetIndex(event)
  cancel()
  if (index === undefined || !s.enabled(app.id)) return
  if (!props.home && (index < 0 || s.favorites.some(a => a.id === app.id))) return
  await s.saveFavorites(placed(app, index))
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
    :class="{ adding: !home && drag && drag.index >= 0 }"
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
