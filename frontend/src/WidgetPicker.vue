<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { addWidget, type WidgetId } from '../../packages/shared/widgets'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import I from '../../packages/ui/Icon.vue'
import WidgetCard from './WidgetCard.vue'
import { catalog, sizes } from './widgetCatalog'
import { icon, useHub } from './store'

const s = useHub()
const library = computed(() => {
  const added = new Set(s.selectionLayout.map((item) => item.id))
  return catalog(s.apps).filter((widget) => !added.has(widget.id))
})
const selectedApp = ref('')
const selected = ref<WidgetId[]>([])
const saving = ref(false)
const list = ref<HTMLElement>()
const categories = computed(() => {
  const counts = new Map<string, number>()
  for (const { app } of library.value) counts.set(app, (counts.get(app) ?? 0) + 1)
  return [
    { id: '', name: '全部组件', count: library.value.length },
    ...s.loaded
      .filter((app) => counts.has(app.id))
      .map(({ id, name }) => ({ id, name, count: counts.get(id) })),
  ]
})
const visible = computed(() =>
  selectedApp.value
    ? library.value.filter((widget) => widget.app === selectedApp.value)
    : library.value
)
watch(library, (items) => {
  if (!items.some((item) => item.app === selectedApp.value)) selectedApp.value = ''
  selected.value = selected.value.filter((id) => items.some((item) => item.id === id))
})

async function add() {
  if (saving.value || !selected.value.length) return
  saving.value = true
  try {
    await s.saveWidgets(selected.value.reduce(addWidget, s.selectionLayout))
    if (s.modal === 'widgets') s.modal = ''
  } catch (error) {
    s.fail(error)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="widget-picker">
    <div class="r titlebar">
      <h2 id="widgets-title" class="sp">添加组件</h2>
      <button aria-label="关闭对话框" @click="s.modal = ''"><I name="close" /></button>
    </div>
    <div class="widget-browser">
      <GlassTrack class="app-filter scroll" aria-label="按应用筛选组件">
        <button
          v-for="app in categories"
          :key="app.id"
          :title="app.name"
          :aria-pressed="selectedApp === app.id"
          @click="selectedApp = app.id; list?.scrollTo(0, 0)"
        >
          <img v-if="app.id" class="app-icon" :src="icon(app.id)" width="18" alt="" />
          <I v-else name="grid" :size="18" />
          <span class="sp cut">{{ app.name }}</span>
          <span class="total" aria-hidden="true">{{ app.count }}</span>
        </button>
      </GlassTrack>
      <div ref="list" class="library scroll" role="group" aria-label="可添加的组件">
        <p v-if="!library.length" class="empty muted">暂无可添加的组件</p>
        <div v-for="widget in visible" :key="widget.id" class="option">
          <div class="preview" inert aria-hidden="true">
            <WidgetCard preview :widget="widget" />
          </div>
          <div class="r caption">
            <b class="sp cut">{{ widget.title }}</b>
            <small>{{ sizes[widget.size] }}</small>
            <span class="mark"><I v-if="selected.includes(widget.id)" name="check" :size="15" /></span>
          </div>
          <input
            v-model="selected"
            type="checkbox"
            :title="widget.title"
            :aria-label="widget.title"
            :value="widget.id"
            :disabled="saving"
          />
        </div>
      </div>
    </div>
    <div class="r actions">
      <span v-if="s.status" role="alert">{{ s.status }}</span>
      <span class="sp"></span>
      <span class="total" aria-live="polite">已选 {{ selected.length }} 项</span>
      <button class="btn" :disabled="saving" @click="s.modal = ''">取消</button>
      <button class="btn primary" :disabled="!selected.length || saving" @click="add">添加</button>
    </div>
  </div>
</template>

<style scoped>
:global(dialog:has(.widget-picker)) {
  width: min(920px, 94vw);
  height: min(660px, 84vh);
  overflow: hidden;
}
.widget-picker {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  height: 100%;
}
.titlebar {
  padding: 20px 24px;
}
.titlebar h2 {
  font-size: 19px;
}
.titlebar button {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 9px;
}
.titlebar button:hover {
  background: var(--tint);
}
.widget-browser {
  display: grid;
  grid-template-columns: clamp(160px, 18vw, 196px) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  border-block: 1px solid var(--border);
}
.scroll {
  overscroll-behavior: contain;
}
.app-filter {
  flex-direction: column;
  align-items: stretch;
  gap: 5px;
  padding: 16px 12px;
  background: var(--bar);
  border-right: 1px solid var(--border);
}
.app-filter button {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 0 10px;
  min-height: 42px;
  font-weight: 500;
}
.app-filter button:hover:not([aria-pressed='true']) {
  background: var(--paper);
}
.total,
.caption small {
  color: var(--secondary);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.library {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-content: start;
  scrollbar-gutter: stable;
  gap: 16px;
  padding: 20px;
}
.library:has(.empty) {
  align-content: center;
}
.empty {
  grid-column: 1 / -1;
  text-align: center;
}
.option {
  position: relative;
  min-width: 0;
  padding: 14px;
  border-radius: 18px;
  border: 1px solid var(--border);
}
.option:hover,
.option:has(input:checked) {
  border-color: var(--blue);
}
.option:has(input:checked) {
  background: var(--tint);
  box-shadow: inset 0 0 0 1px var(--blue);
}
.option:has(input:focus-visible) {
  outline: 2px solid var(--blue);
  outline-offset: 2px;
}
.option input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
.preview {
  pointer-events: none;
}
.preview .frost {
  height: 240px;
  zoom: .65;
  margin-inline: auto;
}
.preview .small {
  width: 240px;
}
.preview .large {
  width: 460px;
  height: 400px;
  zoom: .39;
}
.caption {
  margin-top: 14px;
  gap: 10px;
  font-size: 15px;
}
.mark {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border: 1px solid var(--muted);
  border-radius: 50%;
}
.mark:has(svg) {
  background: var(--blue);
  border-color: var(--blue);
  color: white;
}
.actions {
  gap: 12px;
  padding: 16px 24px;
}
.actions .total {
  margin-right: 6px;
}
</style>
