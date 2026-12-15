<script setup lang="ts">
import { onUnmounted, ref, useId } from 'vue'

const fillId = useId()
const rimId = useId()
const path = ref<SVGPathElement>()
let previous: { x: number; y: number; w: number; h: number } | undefined
let flight: Animation | undefined
let surfaces: Animation[] = []

function stop() {
  flight?.cancel()
  flight = undefined
  surfaces.forEach((animation) => animation.cancel())
  surfaces = []
}
function reset() {
  stop()
  previous = undefined
}
onUnmounted(reset)

function move(x: number, y: number, w: number, h: number) {
  const from = previous
  previous = { x, y, w, h }
  const shape = path.value!
  const svg = shape.ownerSVGElement!
  if (
    !from ||
    !w ||
    !h ||
    from.y !== y ||
    Math.abs(from.w - w) > 1 ||
    from.h !== h ||
    svg.closest('.still, [data-awh-reduce], [inert]') ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    stop()
    return
  }
  if (from.x === x) return

  // Retarget from the actual water outline, even when reversing mid-flight.
  const current = flight ? getComputedStyle(shape).d : undefined
  const bounds = flight ? shape.getBBox() : undefined
  const start = bounds ? bounds.x + (bounds.width - w) / 2 : from.x
  const track = svg.parentElement!
  const marker = track.querySelector<HTMLElement>('.glass-marker')
  const markerOpacity =
    marker && surfaces.some((a) => (a.effect as KeyframeEffect).target === marker)
      ? Number(getComputedStyle(marker, '::before').opacity)
      : undefined
  stop()
  const distance = x - start
  const reach = Math.min(Math.abs(distance), w * 2.8)
  const center = y + h / 2
  const radius = parseFloat(getComputedStyle(svg).getPropertyValue('--glass-radius')) || 12

  // Use the same cubic segments in every pose. The leading lobe fills as the
  // trailing one drains, with a narrowing bridge between the two.
  function pose(tail: number, head: number, back: number, front: number, bridge: number) {
    const left = Math.min(tail, head)
    const right = Math.max(tail, head) + w
    const a = ((tail <= head ? back : front) * h) / 2
    const b = ((tail <= head ? front : back) * h) / 2
    const neck = (bridge * h) / 2
    const curve = Math.min(1, Math.abs(tail - head) / w)
    const r = Math.min(radius, w / 2, h / 2)
    const ra = Math.min(a, r + (w / 2 - r) * curve)
    const rb = Math.min(b, r + (w / 2 - r) * curve)
    const crestL = left + ra
    const crestR = right - rb
    const mid = (crestL + crestR) / 2
    const dx = (crestR - crestL) * 0.22

    // Trace the top contour left-to-right, then mirror it for the lower rim.
    function half(sign: number) {
      const forward = sign < 0
      const [x1, x2, p, q, r1, r2, h1, h2] = forward
        ? [left, right, crestL, crestR, ra, rb, a, b]
        : [right, left, crestR, crestL, rb, ra, b, a]
      const y1 = center + sign * h1,
        y2 = center + sign * h2
      const waist = center + sign * neck
      const delta = -sign * dx
      const p1 = sign * r1 * 0.448,
        p2 = sign * r2 * 0.448
      return [
        [forward ? 'M' : 'L', x1, y1 - sign * r1],
        ['C', x1, y1 - p1, x1 - p1, y1, p, y1],
        ['C', p + delta, y1, mid - delta, waist, mid, waist],
        ['C', mid + delta, waist, q - delta, y2, q, y2],
        ['C', x2 + p2, y2, x2, y2 - p2, x2, y2 - sign * r2],
      ].flat().join(' ')
    }
    return `path("${half(-1)} ${half(1)} Z")`
  }

  const at = (progress: number) => start + distance * progress
  const lag = Math.sign(distance) * reach
  const keyframes = [
    { offset: 0, d: current ?? pose(start, start, 1, 1, 1) },
    { offset: 0.18, d: pose(at(0.12) - lag * 0.11, at(0.12) + lag * 0.14, 0.91, 0.77, 0.61) },
    { offset: 0.38, d: pose(at(0.51) - lag * 0.32, at(0.51) + lag * 0.32, 0.63, 0.83, 0.22) },
    { offset: 0.56, d: pose(at(0.78) - lag * 0.24, at(0.78) + lag * 0.21, 0.42, 0.94, 0.16) },
    { offset: 0.72, d: pose(x - lag * 0.05, x + lag * 0.025, 0.84, 1.01, 0.86), opacity: 1 },
    { offset: 0.84, d: pose(x, x, 1.045, 1.045, 1.045), opacity: 0.61 },
    { offset: 1, d: pose(x, x, 1, 1, 1), opacity: 0 },
  ]
  const duration = 380 + Math.min(160, Math.abs(distance) * 0.52)
  // Let the real glass and its reflection take over during the final rebound.
  function glass(element: HTMLElement, frames: Keyframe[]) {
    for (const pseudoElement of ['::before', '::after']) {
      surfaces.push(element.animate(frames, { duration, pseudoElement, fill: 'both' }))
    }
  }
  glass(track, [{ opacity: 0 }, { offset: 0.72, opacity: 0 }, { opacity: 1 }])

  // The fixed lens blurs anything underneath. Clear it for the passing water
  // and let it grow back only once the tail has drained away.
  if (marker) {
    const pos = marker.offsetLeft
    const crosses = pos >= Math.min(start, x) && pos <= Math.max(start, x)
    if (crosses || markerOpacity !== undefined) {
      const lens = (opacity: number) => ({ opacity, scale: 0.78 + 0.22 * opacity })
      const initial = markerOpacity ?? (pos === from.x ? 0 : 1)
      glass(marker, [
        lens(initial),
        { offset: pos === x ? 0.38 : 0.16, ...lens(0) },
        { offset: 0.56, ...lens(0) },
        { offset: 0.9, ...lens(pos === x ? 0 : 1) },
        lens(pos === x ? 0 : 1),
      ])
    }
  }
  const animation = shape.animate(keyframes, { duration, fill: 'both' })
  flight = animation
  animation.onfinish = () => {
    if (flight === animation) stop()
  }
}

defineExpose({ move, reset })
</script>

<template>
  <svg class="water" aria-hidden="true">
    <defs>
      <linearGradient :id="fillId" x1="0" y1="0" x2="0" y2="1">
        <stop stop-color="var(--glass-glint)" />
        <stop offset=".26" stop-color="var(--glass-tint)" />
        <stop offset=".68" stop-color="var(--blue)" stop-opacity=".25" />
        <stop offset="1" stop-color="var(--glass-glint)" />
      </linearGradient>
      <linearGradient :id="rimId" x1="0" y1="0" x2=".08" y2="1">
        <stop stop-color="var(--glass-edge)" />
        <stop offset=".5" stop-color="var(--glass-rim)" />
        <stop offset="1" stop-color="var(--glass-edge)" />
      </linearGradient>
    </defs>
    <path ref="path" :fill="`url(#${fillId})`" :stroke="`url(#${rimId})`" stroke-width="1.5" />
  </svg>
</template>

<style scoped>
.water {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: -1;
  overflow: visible;
  pointer-events: none;
  filter: drop-shadow(0 2px 3px var(--glass-shadow));
}
</style>
