<script setup lang="ts">
import { ref } from 'vue'
import I from '../../packages/ui/Icon.vue'
import FavoriteDrag from './FavoriteDrag.vue'
import { icon, useHub } from './store'

const s = useHub()
const expanded = ref(true)
</script>

<template>
  <FavoriteDrag v-slot="{ start, preview, dragging }" class="sidebar-apps" role="group" aria-label="我的应用">
    <div class="r cap">
      <label v-if="!s.mini" class="r sp" for="installed-toggle">我的应用</label>
      <button title="添加应用" @click="s.navigate('market')">
        <I name="plus" :size="16" />
      </button>
      <button
        id="installed-toggle"
        class="r group-toggle"
        aria-label="我的应用"
        aria-controls="installed-apps"
        :aria-expanded="expanded"
        :title="(expanded ? '收起' : '展开') + '我的应用'"
        @click="expanded = !expanded"
      >
        <I :name="expanded ? 'down' : 'right'" :size="16" />
      </button>
    </div>
    <div v-show="expanded" id="installed-apps" class="scroll sp appList" :class="{ sorting: dragging }">
      <button
        v-for="app in preview"
        :key="app.id"
        :data-app="app.id"
        class="nav"
        :class="{ active: s.active === app.id, dragging: app.id === dragging }"
        :title="app.name"
        @pointerdown="start($event, app)"
        @click="s.navigate(app.id)"
        @contextmenu.prevent="s.manage(app)"
      >
        <img class="app-icon" :src="icon(app.id)" draggable="false" width="19" alt="" />
        <span v-if="!s.mini" class="cut">{{ app.name }}</span>
      </button>
    </div>
  </FavoriteDrag>
</template>

<style scoped>
.sidebar-apps {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}
.sorting {
  overflow-anchor: none;
}
.nav.dragging {
  background: var(--tint);
  outline: 1px dashed var(--blue);
  outline-offset: -2px;
  opacity: .55;
}
.cap {
  flex: none;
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
@media (max-height: 600px) {
  .cap {
    height: 24px;
    padding-bottom: 0;
  }
}
</style>
