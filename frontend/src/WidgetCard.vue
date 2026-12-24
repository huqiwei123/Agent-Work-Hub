<script setup lang="ts">
import { computed } from 'vue'
import { isFeed } from '../../packages/shared/feed'
import { backgrounds } from './backgrounds'
import { useHub } from './store'
import { cardPhoto } from './cardEffects'
import AppWidget from './AppWidget.vue'
import type { Widget } from './widgetCatalog'
import FeedWidget from './FeedWidget.vue'
import PlanWidget from './PlanWidget.vue'
import RoutineWidget from './RoutineWidget.vue'
import CountdownWidget from './CountdownWidget.vue'

const props = defineProps<{ widget: Widget; preview?: boolean }>()
const s = useHub()
const photo = computed(
  () => s.widgetBackgrounds[props.widget.id] ?? cardPhoto(s.find(props.widget.app), s.dark)
)
const background = computed(() => backgrounds.find((b) => b.id === s.appearance.background)?.src)
</script>

<template>
  <div class="frost glass-marker tilt-card" :class="widget.size">
    <img v-if="photo" class="widget-photo" :src="photo" alt="" draggable="false" />
    <img v-else-if="background" class="scenery" :src="background" alt="" draggable="false" />
    <span class="card-sheen" aria-hidden="true"></span>
    <PlanWidget v-if="widget.id.startsWith('plan:')" :size="widget.size" />
    <RoutineWidget v-else-if="widget.id.startsWith('routine:')" :size="widget.size" :preview="preview" />
    <FeedWidget v-else-if="isFeed(s.find(widget.app))" :overview="widget.size === 'xlarge'" :preview="preview" />
    <CountdownWidget
      v-else-if="widget.countdown"
      :key="s.find(widget.app)?.hash"
      :widget="widget"
      :preview="preview"
    />
    <AppWidget v-else :key="s.find(widget.app)?.hash" :widget="widget" :preview="preview" />
  </div>
</template>

<style scoped>
.frost {
  --glass-radius: 28px;
  --glass-shadow: #14285540;
  --perspective: 1150px;
  --pitch: 5deg;
  --yaw: -4deg;
  --ink: color-mix(in srgb, var(--blue) 84%, #152641);
  --rule: color-mix(in srgb, var(--secondary) 16%, transparent);
  container-type: size;
  height: 100%;
  overflow: hidden;
  border-radius: var(--glass-radius);
  background: linear-gradient(
    145deg,
    var(--paper),
    color-mix(in srgb, var(--blue) 8%, var(--paper))
  );
  box-shadow:
    0 6px 19px #152d5b10,
    0 1px 3px #152d5b0d;
}
.frost.large {
  --pitch: 3deg;
}
.frost.xlarge {
  --pitch: 1.5deg;
  --yaw: -1deg;
}
.widget-photo {
  position: absolute;
  z-index: -2;
  inset: 4px;
  width: calc(100% - 8px);
  height: calc(100% - 8px);
  border-radius: 24px;
  object-fit: cover;
  pointer-events: none;
}
.frost:has(.progress-tile) .widget-photo {
  object-position: 91% center;
}
.frost:has(.tracker) .widget-photo {
  object-position: right center;
  opacity: .48;
}
.frost:has(.widget-photo) {
  --glass-tint: linear-gradient(125deg, #f8fbffec, #f8fbffbb 48%, #f8fbff8c 80%, #f8fbffb3);
  --secondary: #394963;
}
:global(.night .frost:has(.widget-photo)) {
  --glass-tint: linear-gradient(125deg, #172033f2, #172033ce 48%, #172033ab 80%, #172033ce);
  --secondary: #dde6f6;
  --glass-shadow: #02061380;
}
.scenery {
  position: absolute;
  z-index: -2;
  width: 112%;
  height: 112%;
  inset: -6%;
  object-fit: cover;
  object-position: 80% 65%;
  filter: blur(25px) saturate(1.35);
  opacity: 0.13;
}
:global(.night .frost) {
  --ink: color-mix(in srgb, var(--blue) 42%, white);
  background: linear-gradient(135deg, #303946, #1f2734);
  box-shadow:
    0 6px 19px #0002,
    0 2px 4px #0002;
}
</style>
