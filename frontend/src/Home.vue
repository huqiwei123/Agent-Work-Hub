<script setup lang="ts">
import { ref } from 'vue'
import I from '../../packages/ui/Icon.vue'
import CardIcon from './CardIcon.vue'
import FavoriteDrag from './FavoriteDrag.vue'
import { resetCard, tiltCard } from './cardEffects'
import WorkspaceHeader from './WorkspaceHeader.vue'
import HomePlan from './HomePlan.vue'
import { useHub } from './store'

const s = useHub()
const minute = ref('')
</script>
<template>
  <div class="surface home">
    <WorkspaceHeader @minute="minute = $event">
      <FavoriteDrag
        v-slot="{ start, preview, dragging }"
        home
        class="home-favorites"
        role="group"
        aria-label="常用应用"
      >
        <div v-if="!s.favorites.length" class="r hint">
          <span class="tile glass-marker"><I name="grid" :size="27" /></span>
          从左侧拖入常用应用
        </div>
        <button
          v-for="app in preview"
          :key="app.id"
          class="card-slot"
          :class="{ dragging: app.id === dragging }"
          :data-app="app.id"
          :title="app.name"
          @pointerdown="start($event, app)"
          @click="s.navigate(app.id)"
          @pointermove="tiltCard"
          @pointerleave="resetCard"
          @pointercancel="resetCard"
        >
          <span class="tile glass-marker tilt-card">
            <span class="card-sheen" aria-hidden="true"></span>
            <CardIcon :app="app.id" :size="48" />
          </span>
          <span class="cut">{{ app.name }}</span>
        </button>
      </FavoriteDrag>
    </WorkspaceHeader>
    <HomePlan v-if="s.enabled('plan')" :minute="minute" />
  </div>
</template>

<style scoped>
.home {
  container-type: inline-size;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  overflow: clip;
}
.home-favorites {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 14px 10px;
  min-height: 100px;
  padding-inline: 4px;
  border-radius: 18px;
}
.shell:has(.sidebar-apps.adding) .home-favorites {
  outline: 2px dashed var(--blue);
  outline-offset: -2px;
  background: color-mix(in srgb, var(--blue) 12%, transparent);
}
.hint {
  margin-left: 10px;
  gap: 18px;
  color: light-dark(#475670, #dce6f7);
}
.hint .tile {
  color: light-dark(var(--blue), #dce6ff);
  transform: perspective(240px) rotateY(18deg) rotateZ(-7deg);
}
.card-slot {
  flex: 0 0 80px;
  min-width: 0;
  display: grid;
  justify-items: center;
  gap: 8px;
  padding-block: 2px;
  user-select: none;
  border-radius: 16px;
  font-size: 13px;
  font-weight: 500;
}
.card-slot.dragging {
  opacity: .4;
}
.cut {
  max-width: 80px;
}
.tile {
  --glass-radius: 17px;
  --perspective: 240px;
  --pitch: 16deg;
  --yaw: -16deg;
  display: grid;
  place-items: center;
  width: 60px;
  height: 60px;
  border-radius: var(--glass-radius);
  background: linear-gradient(150deg, #ffffff59, #ffffff08);
  box-shadow: 0 3px 0 light-dark(#869fcb70, #101b3299), 0 9px 12px -5px #0c244d59;
}
.tile .app-icon {
  filter: drop-shadow(0 2px 1px var(--icon-shadow)) drop-shadow(0 4px 4px var(--icon-shadow));
}
.tile :deep(img) {
  height: 48px;
  object-fit: contain;
}
@media (max-height: 680px) {
  .home {
    padding-bottom: 12px;
  }
  .home .hero {
    min-height: 0;
    padding-block: 12px;
  }
  .home-favorites {
    min-height: 0;
    gap: 8px;
  }
  .card-slot {
    flex-basis: 72px;
    gap: 4px;
  }
  .tile {
    zoom: .7;
  }
}
</style>
