<script setup lang="ts">
import { computed } from 'vue'
import { isFeed } from '../../packages/shared/feed'
import { offset } from '../../packages/shared/model'
import { backgrounds } from './backgrounds'
import { useHub } from './store'
import { cardPhoto } from './cardEffects'
import CardIcon from './CardIcon.vue'
import type { Widget } from './widgetCatalog'
import FeedWidget from './FeedWidget.vue'
import PlanWidget from './PlanWidget.vue'
import CountdownWidget from './CountdownWidget.vue'
import I from '../../packages/ui/Icon.vue'

const props = defineProps<{ widget: Widget; preview?: boolean }>()
const s = useHub()
const photo = computed(
  () => s.widgetBackgrounds[props.widget.id] ?? cardPhoto(s.find(props.widget.app), s.dark)
)
const background = computed(() => backgrounds.find((b) => b.id === s.appearance.background)?.src)
const visits = computed(() => {
  const usage = s.usage.apps.find((a) => a.id === props.widget.app)
  return Array.from({ length: 7 }, (_, i) => usage?.days[offset(s.today, i - 6)] ?? 0)
})
</script>

<template>
  <div class="frost tilt-card" :class="widget.size">
    <img v-if="photo" class="widget-photo" :src="photo" alt="" draggable="false" />
    <img v-else-if="background" class="scenery" :src="background" alt="" draggable="false" />
    <PlanWidget v-if="widget.id.startsWith('plan:')" :size="widget.size" />
    <FeedWidget v-else-if="widget.id === 'app:x-feed' && isFeed(s.find(widget.app))" :preview="preview" />
    <CountdownWidget
      v-else-if="widget.countdown"
      :key="s.find(widget.app)?.hash"
      :widget="widget"
      :preview="preview"
    />
    <button v-else class="shortcut" @click="s.navigate(widget.app)">
      <span class="r"
        ><CardIcon :app="widget.app" :size="26" /> <strong class="sp cut">{{ widget.title }}</strong
        ><I name="right" :size="17"
      /></span>
      <template v-if="!s.usageError && !s.usage.paused">
        <span>近 7 天打开 {{ visits.reduce((sum, n) => sum + n, 0) }} 次</span>
        <span class="bars" aria-hidden="true">
          <i
            v-for="(n, index) in visits"
            :key="index"
            :style="{ height: (n / Math.max(1, ...visits)) * 100 + '%' }"
          ></i>
        </span>
      </template>
      <span v-else>打开应用</span>
    </button>
  </div>
</template>

<style scoped>
.frost {
  --glass-slide: 300ms cubic-bezier(0.2, 0.84, 0.24, 1);
  --glass-shadow: #14285540;
  --perspective: 1150px;
  --pitch: 5deg;
  --yaw: -4deg;
  --ink: color-mix(in srgb, var(--blue) 84%, #152641);
  --rule: color-mix(in srgb, var(--secondary) 16%, transparent);
  --rim: #ffffffdf;
  container-type: size;
  height: 100%;
  position: relative;
  isolation: isolate;
  overflow: hidden;
  border-radius: 28px;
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
.frost:has(.widget-photo)::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  background: linear-gradient(125deg, #f8fbffec, #f8fbffbb 48%, #f8fbff8c 80%, #f8fbffb3);
  pointer-events: none;
}
.frost:has(.widget-photo) {
  --secondary: #394963;
}
:global(.night .frost:has(.widget-photo)) {
  --secondary: #dde6f6;
  --glass-shadow: #02061380;
}
:global(.night .frost:has(.widget-photo)::before) {
  background: linear-gradient(125deg, #172033f2, #172033ce 48%, #172033ab 80%, #172033ce);
}
.frost::after {
  position: absolute;
  content: '';
  inset: 0;
  border-radius: inherit;
  border: 1px solid var(--rule);
  box-shadow:
    inset 0 1px 1px var(--rim),
    inset 1px 1px 7px var(--rim);
  pointer-events: none;
}
.scenery {
  position: absolute;
  z-index: -1;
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
  --rim: #ffffff19;
  background: linear-gradient(135deg, #303946, #1f2734);
  box-shadow:
    0 6px 19px #0002,
    0 2px 4px #0002;
}
.shortcut {
  display: flex;
  flex-direction: column;
  gap: 14px;
  width: 100%;
  height: 100%;
  padding: 5cqw;
  color: var(--secondary);
}
.shortcut .r {
  gap: 10px;
  font-size: 17px;
  color: var(--ink);
}
.bars {
  display: flex;
  align-items: end;
  gap: 3%;
  flex: 1;
}
.bars i {
  background: var(--ink);
  flex: 1;
  min-height: 3px;
  border-radius: 8px;
}
</style>
