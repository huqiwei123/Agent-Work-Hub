<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { height } from '../../packages/shared/widgets'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import I from '../../packages/ui/Icon.vue'
import WidgetCard from './WidgetCard.vue'
import { catalog, sizes } from './widgetCatalog'
import { icon, useHub } from './store'

const s = useHub()
const emit = defineEmits<{ filter: [] }>()
const library = computed(() => catalog(s.apps))
const selectedApp = ref('')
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
watch(categories, (apps) => {
  if (!apps.some((app) => app.id === selectedApp.value)) selectedApp.value = ''
})

function selectApp(id: string) {
  selectedApp.value = id
  emit('filter')
}

</script>

<template>
  <p v-if="s.widgetError" role="alert">{{ s.widgetError }}</p>
  <p v-else-if="!library.length">暂无可用组件，请先在应用市场加载应用。</p>
  <div v-else class="widget-browser">
    <aside aria-label="应用分类">
      <GlassTrack class="app-filter" aria-label="按应用筛选组件">
        <button
          v-for="app in categories"
          :key="app.id"
          type="button"
          :title="app.name"
          :aria-pressed="selectedApp === app.id"
          @click="selectApp(app.id)"
        >
          <img v-if="app.id" class="app-icon" :src="icon(app.id)" width="18" alt="" />
          <I v-else name="grid" :size="18" />
          <span class="sp cut">{{ app.name }}</span>
          <span class="total" aria-hidden="true">{{ app.count }}</span>
        </button>
      </GlassTrack>
    </aside>
    <div class="library" role="group" aria-label="工作台组件">
      <div v-for="widget in visible" :key="widget.id" class="option">
        <label class="r">
          <b class="sp cut">{{ widget.title }}</b>
          <input
            type="checkbox"
            role="switch"
            :aria-label="widget.title"
            :checked="s.selectionLayout.some((item) => item.id === widget.id)"
            @change="s.toggleWidget(widget.id)"
          />
        </label>
        <small
          >{{ widget.id === 'app:x-feed' ? '最新动态' : widget.countdown ? '倒计时' : widget.id.startsWith('plan:') ? '工作规划' : '应用快捷入口' }} ·
          {{ sizes[widget.size] }}</small
        >
        <div class="preview" inert aria-hidden="true">
          <WidgetCard preview :widget="widget" :class="{ tall: height(widget.id) === 2 }" />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.widget-browser {
  display: grid;
  grid-template-columns: clamp(150px, 15vw, 198px) minmax(0, 1fr);
  gap: clamp(16px, 2vw, 32px);
}
aside {
  min-width: 0;
  border-right: 1px solid var(--border);
  padding-right: clamp(10px, 1.2vw, 18px);
}
.app-filter {
  position: sticky;
  top: 16px;
  flex-direction: column;
  align-items: stretch;
  gap: 5px;
  max-height: calc(100vh - 150px);
  overflow: auto;
  padding: 4px;
}
.app-filter button {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 12px;
  min-height: 42px;
  font-weight: 500;
}
.app-filter button:hover:not([aria-pressed='true']) {
  background: var(--bar);
}
.total {
  color: var(--secondary);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.library {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(clamp(40%, 238px, 100%), 1fr));
  align-content: start;
  gap: 28px 20px;
  padding-top: 4px;
}
.option {
  min-width: 0;
}
.option .r {
  display: flex;
  cursor: pointer;
  gap: 10px;
  font-size: 16px;
}
.preview {
  pointer-events: none;
  margin: 14px auto 0;
  max-width: 408px;
}
.preview .frost {
  height: 235px;
  zoom: 0.72;
}
.preview .tall {
  height: 490px;
}
.preview .small {
  width: 235px;
  max-width: 100%;
}
@media (max-width: 1100px) {
  .app-filter button {
    gap: 7px;
    padding-inline: 8px;
  }
}
</style>
