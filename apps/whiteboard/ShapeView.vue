<script lang="ts">
import rough from 'roughjs'
const ctx = document.createElement('canvas').getContext('2d')!
const pencil = rough.generator()
</script>
<script setup lang="ts">
import { computed } from 'vue'
import { arrowHead, pathFor, sketchable, wire, type Element } from './scene'

const { el, editing } = defineProps<{ el: Element; editing?: boolean }>()
const path = computed(() => pathFor(el))
const sketch = computed(() => {
  if (!el.sketch || !sketchable(el)) return ''
  const { x, y, w, h } = el
  const opts = { seed: parseInt(el.id.slice(0, 7), 16) || 1, roughness: 1.05, bowing: 1.3 }
  const drawing = wire(el) ? pencil.line(x, y, x + w, y + h, opts)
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
const textX = computed(() => el.align === 'center' ? el.x + el.w / 2 : el.align === 'left' ? el.x + 14 : el.x + el.w - 14)
const textY = computed(() => (el.kind === 'sticky' || el.kind === 'text') ? el.y + 12 + el.size :
  el.y + el.h / 2 - (text.value.length - 1) * el.size * .7 + el.size * .35)
</script>

<template>
  <g :data-node="el.id" :class="{ 'auto-ink': el.stroke === '#334155' && (wire(el) || el.kind === 'pen' || el.kind === 'text' || el.fill === 'none') }"
    :stroke="el.stroke" :stroke-width="el.width" :stroke-dasharray="el.dashed ? '8 6' : undefined"
    :fill="el.fill" stroke-linejoin="round" stroke-linecap="round">
    <template v-if="wire(el)">
      <line data-hit :x1="el.x" :y1="el.y" :x2="el.x + el.w" :y2="el.y + el.h" stroke="transparent" stroke-width="18" />
      <path v-if="sketch" :d="sketch" fill="none" />
      <line v-else :x1="el.x" :y1="el.y" :x2="el.x + el.w" :y2="el.y + el.h" />
      <polyline v-if="el.kind === 'arrow'" :points="arrowHead(el)" fill="none" stroke-dasharray="none" />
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
      <text v-if="!editing && el.text" :fill="el.stroke" stroke="none" font-family="sans-serif" :font-size="el.size"
        :text-anchor="el.align === 'left' ? 'start' : el.align === 'right' ? 'end' : 'middle'" style="white-space: pre">
        <tspan v-for="(line, i) in text" :key="i" :x="textX" :y="textY + i * el.size * 1.4">{{ line }}</tspan>
      </text>
    </template>
  </g>
</template>
<style scoped>
.sticky { filter: drop-shadow(0 3px 3px #1118271a) }
:root[data-awh-theme=dark] .auto-ink { stroke: #e2e8f0 }
:root[data-awh-theme=dark] .auto-ink text { fill: #e2e8f0 }
</style>
