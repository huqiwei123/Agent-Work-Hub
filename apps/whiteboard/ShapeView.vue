<script lang="ts">
import rough from 'roughjs'
const ctx = document.createElement('canvas').getContext('2d')!
const pencil = rough.generator()
</script>
<script setup lang="ts">
import { computed } from 'vue'
import { arrowHead, bendX, center, pathFor, sketchable, wire, wirePath, type Element } from './scene'

const { el } = defineProps<{ el: Element }>()
const path = computed(() => wire(el) ? wirePath(el) : pathFor(el))
const sketch = computed(() => {
  if (!el.sketch || !sketchable(el)) return ''
  const { x, y, w, h } = el
  const opts = { seed: parseInt(el.id.slice(0, 7), 16) || 1, roughness: 1.05, bowing: 1.3 }
  const drawing = el.bend || el.via ? pencil.path(path.value, opts)
    : wire(el) ? pencil.line(x, y, x + w, y + h, opts)
    : el.kind === 'rect' ? pencil.rectangle(x, y, w, h, opts)
    : el.kind === 'ellipse' ? pencil.ellipse(x + w / 2, y + h / 2, w, h, opts)
    : pencil.polygon([[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]], opts)
  return pencil.opsToPath(drawing.sets[0], 2)
})
const folded = computed(() => {
  const fold = Math.min(23, el.h / 3, el.w / 3)
  const x = el.x + el.w, y = el.y + el.h
  return {
    paper: 'M' + el.x + ' ' + el.y + ' H' + x + ' V' + (y - fold) + ' L' + (x - fold) + ' ' + y + ' H' + el.x + ' Z',
    flap: 'M' + x + ' ' + (y - fold) + ' h-' + fold + ' v' + fold + ' Z',
  }
})
const text = computed(() => {
  if (el.nativeText) return el.text.split('\n')
  const lines: string[] = []
  if (!el.text) return lines
  const width = Math.max(1, el.w * (el.kind === 'diamond' ? .64 : el.kind === 'ellipse' ? .78 : 1) - 26)
  const max = Math.max(1, Math.floor((el.h - 15) / (el.size * 1.4)))
  ctx.font = el.size + 'px sans-serif'
  for (const part of el.text.split('\n')) {
    let line = ''
    for (const ch of part) {
      if (line && ctx.measureText(line + ch).width > width) {
        lines.push(line)
        line = ''
      }
      line += ch
      if (lines.length >= max) break
    }
    lines.push(line)
    if (lines.length > max) {
      lines.length = max
      lines[max - 1] = lines[max - 1].slice(0, -1) + '…'
      break
    }
  }
  return lines
})
const label = computed(() => {
  const via = el.via
  if (!via?.length) return { ...center(el), x: el.bend ? bendX(el) : center(el).x }
  const i = Math.floor(via.length / 2)
  if (via.length % 2) return via[i]
  return { x: (via[i - 1].x + via[i].x) / 2, y: (via[i - 1].y + via[i].y) / 2 }
})
const textX = computed(() => el.nativeText ? el.x : el.align === 'center' ? el.x + el.w / 2 : el.align === 'left' ? el.x + 14 : el.x + el.w - 14)
const textY = computed(() => el.nativeText ? el.y + el.size : (el.kind === 'sticky' || el.kind === 'text') ? el.y + 12 + el.size :
  el.y + el.h / 2 - (text.value.length - 1) * el.size * .7 + el.size * .35)
</script>

<template>
  <g :data-node="el.id" :transform="el.angle ? 'rotate(' + el.angle * 180 / Math.PI + ' ' + center(el).x + ' ' + center(el).y + ')' : undefined" :class="{ 'auto-ink': ['#334155', '#1e1e1e', '#000000'].includes(el.stroke) && (wire(el) || el.kind === 'pen' || el.kind === 'text' || el.fill === 'none') }"
    :stroke="el.stroke" :stroke-width="el.width" :stroke-dasharray="el.dashed ? '8 6' : undefined"
    :fill="el.fill" stroke-linejoin="round" stroke-linecap="round">
    <template v-if="wire(el)">
      <path data-hit :d="path" fill="none" stroke="transparent" stroke-width="18" />
      <path :d="sketch || path" fill="none" />
      <polyline v-if="el.kind === 'arrow'" :points="arrowHead(el)" fill="none" stroke-dasharray="none" />
      <text v-if="el.text" :x="label.x" :y="label.y"
        text-anchor="middle" dominant-baseline="central" font-family="sans-serif" :font-size="el.size"
        :fill="el.stroke" stroke="white" stroke-width="7" stroke-dasharray="none" paint-order="stroke">{{ el.text }}</text>
    </template>
    <template v-else-if="el.kind === 'pen'">
      <path data-hit :d="path" fill="none" stroke="transparent" stroke-width="16" />
      <path :d="path" fill="none" />
    </template>
    <template v-else>
      <rect v-if="el.kind === 'rect'" :stroke="sketch ? 'none' : undefined" :x="el.x" :y="el.y" :width="el.w" :height="el.h" rx="12" pointer-events="all" />
      <ellipse v-else-if="el.kind === 'ellipse'" :stroke="sketch ? 'none' : undefined" :cx="el.x + el.w / 2" :cy="el.y + el.h / 2" :rx="el.w / 2" :ry="el.h / 2" pointer-events="all" />
      <polygon v-else-if="el.kind === 'diamond'" :stroke="sketch ? 'none' : undefined" :points="[
        el.x + el.w / 2, el.y, el.x + el.w, el.y + el.h / 2, el.x + el.w / 2, el.y + el.h, el.x, el.y + el.h / 2,
      ].join(' ')" pointer-events="all" />
      <template v-else-if="el.kind === 'sticky'">
        <path :d="folded.paper" stroke="none" class="sticky" />
        <path :d="folded.flap" stroke="none" fill="#111827" opacity=".11" />
      </template>
      <image v-else-if="el.kind === 'image'" :href="el.src" :x="el.x" :y="el.y" :width="el.w" :height="el.h" preserveAspectRatio="none" />
      <rect v-else data-hit :x="el.x" :y="el.y" :width="el.w" :height="el.h" fill="transparent" stroke="none" />
      <path v-if="sketch" :d="sketch" fill="none" />
      <text v-if="el.text" :fill="el.stroke" stroke="none" font-family="sans-serif" :font-size="el.size"
        :text-anchor="el.nativeText || el.align === 'left' ? 'start' : el.align === 'right' ? 'end' : 'middle'" style="white-space: pre">
        <tspan v-for="(line, i) in text" :key="i" :x="textX" :y="textY + i * (el.nativeText ? el.h / text.length : el.size * 1.4)">{{ line }}</tspan>
      </text>
    </template>
  </g>
</template>
<style scoped>
.sticky { filter: drop-shadow(0 3px 3px #1118271a) }
:is(:root[data-awh-theme=dark], .night) .auto-ink { stroke: #e2e8f0 }
:is(:root[data-awh-theme=dark], .night) .auto-ink text { fill: #e2e8f0 }
:is(:root[data-awh-theme=dark], .night) text[paint-order] { stroke: #171e2b }
</style>
