<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import type { AppInfo } from '../../packages/shared/model'
import I from '../../packages/ui/Icon.vue'
import { icon, useHub } from './store'

const s = useHub()
const expanded = reactive({ favorite: true, installed: true })
const groups = computed(() => [
  { id: 'favorite', name: '常用', favorite: true, apps: s.favorites },
  { id: 'installed', name: '我的应用', favorite: false, apps: s.loaded },
] as const)
const selectedFavorite = ref('')
watch(() => s.favorites, (apps) => {
  if (!apps.some((app) => app.id === selectedFavorite.value)) selectedFavorite.value = ''
})
function open(id: string, favorite: boolean) {
  selectedFavorite.value = favorite ? id : ''
  s.navigate(id)
}
function entryClass(id: string, favorite: boolean) {
  if (s.active !== id) return
  const highlightFavorite = expanded.favorite && (!expanded.installed || selectedFavorite.value === id)
  return favorite === highlightFavorite ? 'active' : 'alternate'
}

let press: { event: PointerEvent; app: AppInfo; favorite: boolean } | undefined
const drag = ref<{ x: number; y: number; inside: boolean }>()
function start(event: PointerEvent, app: AppInfo, favorite: boolean) {
  if (!event.isPrimary || event.button !== 0) return
  const button = event.currentTarget as HTMLElement
  button.setPointerCapture(event.pointerId)
  press = { event, app, favorite }
}
function inside(event: PointerEvent) {
  return !!document.elementFromPoint(event.clientX, event.clientY)?.closest('.favorites')
}
function move(event: PointerEvent) {
  if (press?.event.pointerId !== event.pointerId) return
  const { clientX: x, clientY: y } = event
  if (!drag.value) {
    if (Math.hypot(x - press.event.clientX, y - press.event.clientY) < 5) return
    // Transfer capture off the button so releasing a drag never opens the app.
    const list = event.currentTarget as HTMLElement
    list.setPointerCapture(event.pointerId)
  }
  drag.value = { x, y, inside: inside(event) }
}
function cancel() {
  press = undefined
  drag.value = undefined
}
async function drop(event: PointerEvent) {
  if (press?.event.pointerId !== event.pointerId) return
  const { app, favorite } = press
  const changed = drag.value && favorite !== inside(event)
  cancel()
  if (!changed) return
  await s.setFavorite(app.id, !favorite)
  if (!favorite) {
    expanded.favorite = true
    await nextTick()
    document.querySelector(`.favorites [data-app="${app.id}"]`)?.scrollIntoView({ block: 'nearest' })
  }
}
function escape(event: KeyboardEvent) {
  if (!drag.value) return
  event.stopPropagation()
  cancel()
}
</script>

<template>
  <div
    class="sidebar-apps"
    @pointermove="move"
    @pointerup="drop"
    @pointercancel="cancel"
    @lostpointercapture.self="cancel"
    @keydown.esc="escape"
  >
    <div
      v-for="group in groups"
      :key="group.id"
      role="group"
      :aria-label="group.name"
      class="app-group"
      :class="{
        favorites: group.favorite,
        collapsed: !expanded[group.id],
        adding: group.favorite && drag?.inside && !press?.favorite,
        removing: group.favorite && drag && !drag.inside && press?.favorite,
      }"
    >
      <div class="r cap">
        <label v-if="!s.mini" class="r sp" :for="group.id + '-toggle'">{{ group.name }}</label>
        <button v-if="!group.favorite" title="添加应用" @click="s.navigate('market')">
          <I name="plus" :size="16" />
        </button>
        <button
          :id="group.id + '-toggle'"
          class="r group-toggle"
          :aria-label="group.name"
          :aria-controls="group.id + '-apps'"
          :aria-expanded="expanded[group.id]"
          :title="(expanded[group.id] ? '收起' : '展开') + group.name"
          @click="expanded[group.id] = !expanded[group.id]"
        >
          <span v-if="group.favorite && !s.mini && drag && press?.favorite && !drag.inside">松开移除</span>
          <I v-else :name="expanded[group.id] ? 'down' : 'right'" :size="16" />
        </button>
      </div>
      <div
        v-show="expanded[group.id]"
        :id="group.id + '-apps'"
        class="scroll"
        :class="{ 'sp appList': !group.favorite }"
      >
        <div v-if="group.favorite && !group.apps.length" class="r favorite-empty" :title="s.mini ? '常用' : undefined">
          <span v-if="!s.mini">拖动应用到这里</span>
        </div>
        <button
          v-for="app in group.apps"
          :key="app.id"
          :data-app="app.id"
          class="nav"
          :class="entryClass(app.id, group.favorite)"
          :title="app.name"
          @pointerdown="start($event, app, group.favorite)"
          @click="open(app.id, group.favorite)"
          @contextmenu.prevent="s.manage(app)"
        >
          <img class="app-icon" :src="icon(app.id)" draggable="false" width="19" alt="" />
          <span v-if="!s.mini" class="cut">{{ app.name }}</span>
        </button>
      </div>
    </div>
    <div
      v-if="drag && press"
      class="r drag-app"
      :style="{ left: drag.x + 'px', top: drag.y + 'px' }"
    >
      <img class="app-icon" :src="icon(press.app.id)" width="19" alt="" />
      <span class="cut">{{ s.mini && press.favorite && !drag.inside ? '松开移除' : press.app.name }}</span>
    </div>
  </div>
</template>

<style scoped>
.sidebar-apps,
.app-group {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}
.sidebar-apps {
  gap: 12px;
}
.cap,
.app-group.collapsed {
  flex: none;
}
.cap {
  gap: 8px;
}
.cap label,
.cap button {
  height: 100%;
  cursor: pointer;
}
.group-toggle {
  justify-content: center;
}
.compact .cap {
  padding-inline: 0;
  justify-content: flex-end;
  gap: 0;
}
.compact .cap button {
  flex: 0 0 50%;
  text-align: center;
}
.sidebar-apps .nav.alternate:hover {
  background: transparent;
  color: inherit;
}
.favorites {
  flex: 0 1 auto;
  border-radius: 10px;
}
.favorites:has(+ .app-group:not(.collapsed)) {
  max-height: calc(50% - 6px);
}
@media (max-height: 600px) {
  .cap {
    height: 24px;
    padding-bottom: 0;
  }
}
.favorite-empty {
  justify-content: center;
  height: 38px;
  border: 1px dashed color-mix(in srgb, var(--secondary) 30%, transparent);
  border-radius: 9px;
  color: var(--secondary);
  font-size: 12px;
}
.adding {
  outline: 1px dashed var(--blue);
  outline-offset: 2px;
  background: var(--tint);
}
.adding .favorite-empty {
  border-color: transparent;
}
.removing .cap {
  color: #c13b36;
}
.night .removing .cap {
  color: #ff929a;
}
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
</style>
