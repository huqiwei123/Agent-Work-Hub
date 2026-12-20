<script setup lang="ts">
import { onMounted, onUnmounted, onUpdated, ref } from 'vue'
import LiquidSlide from './LiquidSlide.vue'

const props = defineProps<{ actions?: boolean; liquid?: boolean }>()
const track = ref<HTMLElement>()
const liquid = ref<InstanceType<typeof LiquidSlide>>()
const resize = new ResizeObserver(place)

function place() {
  const root = track.value
  if (!root) return // A focused action can emit focusout during unmount.
  const current = props.actions
    ? root.querySelector('button:enabled:hover') || root.querySelector('button:focus-visible')
    : root.querySelector('[aria-pressed="true"], [aria-current="page"], [aria-selected="true"]')
  const item = current?.closest<HTMLElement>('.glass-track > *')
  if (!item) {
    liquid.value?.reset()
    if (root.dataset.glass) root.dataset.glass = 'idle'
    return
  }
  // Measure in the track's own coordinates, including its horizontally scrolled content.
  const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = item
  liquid.value?.move(offsetLeft, offsetTop, offsetWidth, offsetHeight)
  // Slide the reflection across the lens as it moves under a fixed light.
  const travel = Math.max(1, root.scrollWidth - offsetWidth)
  root.style.setProperty('--glass-reflection', 12 + 76 * (offsetLeft / travel) + '%')
  root.style.setProperty('--glass-x', offsetLeft + 'px')
  root.style.setProperty('--glass-y', offsetTop + 'px')
  root.style.setProperty('--glass-w', offsetWidth + 'px')
  root.style.setProperty('--glass-h', offsetHeight + 'px')
  root.dataset.glass = 'active'
}

onMounted(() => {
  resize.observe(track.value!)
  place()
})
onUpdated(place)
onUnmounted(() => resize.disconnect())
</script>

<template>
  <div
    ref="track"
    class="glass-track"
    :class="{ 'glass-actions': actions, 'glass-liquid': props.liquid }"
    role="group"
    @pointerover="actions && place()"
    @pointerleave="actions && place()"
    @focusin="actions && place()"
    @focusout="actions && place()"
  >
    <slot />
    <LiquidSlide v-if="props.liquid" ref="liquid" />
  </div>
</template>

<style>
.glass-track {
  display: flex;
  align-items: center;
  --glass-radius: 12px;
}
:is(.glass-track, .glass-marker) {
  position: relative;
  isolation: isolate;
  --glass-slide: 300ms cubic-bezier(0.2, 0.84, 0.24, 1);
  --glass-tint: color-mix(in srgb, var(--blue) 16%, transparent);
  --glass-rim: color-mix(in srgb, var(--blue) 32%, transparent);
  --glass-edge: #fff;
  --glass-glint: #ffffffa8;
  --glass-shade: #17396924;
  --glass-shadow: #14285526;
}
:is(.night, [data-awh-theme='dark']) :is(.glass-track, .glass-marker) {
  --glass-tint: color-mix(in srgb, var(--blue) 20%, transparent);
  --glass-rim: color-mix(in srgb, var(--blue) 42%, transparent);
  --glass-edge: #effaffd9;
  --glass-glint: #e6f4ff29;
  --glass-shade: #02081845;
  --glass-shadow: #02061366;
}
/* Fixed glass surfaces can also stand alone outside a sliding track. */
.glass-marker {
  --glass-reflection: 42%;
}
.glass-track button.glass-marker[aria-current='date'] {
  --glass-tint: rgb(255 155 64 / 24%);
  --glass-rim: rgb(255 162 77 / 45%);
  &[aria-pressed='false'] {
    color: #8c410e;
  }
  :is(.night, [data-awh-theme='dark']) &[aria-pressed='false'] {
    color: #ffd5a8;
  }
  &[aria-pressed='true']::before,
  &[aria-pressed='true']::after {
    opacity: 0;
  }
}
:is(.glass-track, .glass-marker)::before,
:is(.glass-track, .glass-marker)::after {
  box-sizing: border-box;
  position: absolute;
  z-index: -1;
  pointer-events: none;
  border-radius: var(--glass-radius);
}
.glass-marker::before,
.glass-marker::after {
  content: '';
  inset: 0;
}
.glass-track::before,
.glass-track::after {
  content: none;
  top: 0;
  left: 0;
  width: var(--glass-w);
  height: var(--glass-h);
  transform: translate3d(var(--glass-x), var(--glass-y), 0);
  opacity: 0;
  transition:
    transform var(--glass-slide),
    width var(--glass-slide),
    background-position var(--glass-slide),
    opacity 130ms ease;
}
/* The body sits behind the label so only the backdrop is softened. */
:is(.glass-track, .glass-marker)::before {
  background:
    linear-gradient(114deg, transparent 36%, var(--glass-glint) 47%, transparent 59%)
      var(--glass-reflection) center / 180% 100%,
    radial-gradient(85% 60% at 35% 0%, var(--glass-glint), transparent),
    radial-gradient(68% 32% at 65% 106%, var(--glass-edge), transparent),
    var(--glass-tint);
  backdrop-filter: blur(14px) saturate(160%);
  box-shadow:
    inset 0 0 0 1px var(--glass-rim),
    inset 0 2px 3px var(--glass-glint),
    inset 0 -3px 5px var(--glass-shade),
    inset 0 0 6px 1px var(--glass-glint),
    0 1px 2px var(--glass-shadow),
    0 4px 8px -4px var(--glass-shadow);
}
/* A thin curved rim catches stronger highlights on opposite edges. */
:is(.glass-track, .glass-marker)::after {
  padding: 1.5px;
  background:
    linear-gradient(115deg, transparent 36%, var(--glass-edge) 49%, transparent 60%)
      var(--glass-reflection) center / 180% 100%,
    linear-gradient(155deg, var(--glass-edge) 5%, transparent 38% 62%, var(--glass-edge) 97%);
  mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  mask-composite: exclude;
}
.glass-track[data-glass]::before,
.glass-track[data-glass]::after {
  content: '';
}
.glass-track[data-glass='active']::before,
.glass-track[data-glass='active']::after {
  opacity: 1;
}
.glass-track.glass-liquid::before,
.glass-track.glass-liquid::after {
  transition: none;
}
.glass-track > button {
  border-radius: var(--glass-radius);
  white-space: nowrap;
}
.glass-track.glass-actions {
  gap: 2px;
  --glass-radius: 9px;
}
.glass-actions > button {
  display: grid;
  place-items: center;
  min-width: 29px;
  height: 29px;
  padding: 0 6px;
}
.glass-actions:has(button:enabled:active)::before,
.glass-actions:has(button:enabled:active)::after {
  transform: translate3d(var(--glass-x), var(--glass-y), 0) scale(.95);
}
:is(.still, [data-awh-reduce]) .glass-track::before,
:is(.still, [data-awh-reduce]) .glass-track::after {
  transition: none;
}
@media (prefers-reduced-motion: reduce) {
  .glass-track::before,
  .glass-track::after {
    transition: none;
  }
}
</style>
