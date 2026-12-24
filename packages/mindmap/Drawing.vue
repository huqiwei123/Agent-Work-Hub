<script setup lang="ts">
import type { Drawing } from './layout'

defineProps<{ drawing: Drawing; selected?: string; target?: string; dropPosition?: string; adding?: boolean; active?: boolean }>()
</script>

<template>
  <svg class="mind-drawing" :viewBox="drawing.viewBox" xmlns="http://www.w3.org/2000/svg"
    font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif"
    stroke-linecap="round" stroke-linejoin="round" text-anchor="middle">
    <template v-for="b in drawing.boxes" :key="b.item.id">
      <rect v-if="b.frame" v-bind="b.frame" :fill="b.color" fill-opacity=".055" :stroke="b.color" stroke-dasharray="6 4" rx="14" />
      <g v-if="b.summary" :transform="`translate(${b.summary.x},${b.summary.y})`">
        <path :d="`M0 0q0 6 6 6H${b.summary.w/2-5}l5 5 5-5H${b.summary.w-6}q6 0 6-6`" fill="none" :stroke="b.color" stroke-width="1.5" />
        <text :x="b.summary.w/2" y="29" font-size="13" class="ink" fill="#344059">{{ b.item.summary }}</text>
      </g>
    </template>
    <path v-for="(line, i) in drawing.lines" :key="i" :d="line.d" :stroke="line.color" :stroke-width="line.width" fill="none" />
    <g v-for="({ d, ex, ey, angle }, i) in drawing.links" :key="i" stroke="#8c83a6" fill="none" stroke-width="1.8">
      <path :d="d" stroke-dasharray="6 5" />
      <path d="M-9 -4L0 0 -9 4" :transform="`translate(${ex} ${ey}) rotate(${angle})`" />
    </g>
    <g v-for="b in drawing.boxes" :key="b.item.id" :transform="`translate(${b.x} ${b.y})`"
      :data-topic="b.item.id" :aria-label="b.item.text" :class="{ topic: active, chosen: selected === b.item.id }">
      <title v-if="b.item.note">{{ b.item.note }}</title>
      <path v-if="target === b.item.id && dropPosition !== 'child'" class="controls"
        :d="`M0 ${dropPosition === 'before' ? -5 : b.h+5}h${b.w}`" stroke="#23b677" stroke-width="4" />
      <rect v-if="active" class="controls halo" x="-4" y="-4" :width="b.w+8" :height="b.h+8"
        rx="11" fill="none" :stroke="target === b.item.id ? '#27bf8b' : '#5495ff'" :stroke-width="target === b.item.id ? 4 : 2"
        :opacity="selected === b.item.id || (target === b.item.id && dropPosition === 'child') ? 1 : 0" />
      <rect :width="b.w" :height="b.h" :rx="b.item.shape === '直角' ? 1 : b.item.shape === '胶囊' ? b.h/2 : b.depth ? 9 : 14"
        :fill="b.color" :fill-opacity="b.item.shape === '下划线' ? 0 : !b.depth ? 1 : b.depth === 1 || b.item.shape || b.item.color ? .19 : 0" />
      <path v-if="b.item.shape === '下划线'" :d="`M0 ${b.h}h${b.w}`" :stroke="b.color" stroke-width="2" />
      <text :font-size="b.font" :font-weight="b.item.bold || !b.depth ? 700 : b.depth === 1 ? 600 : 450"
        :class="{ ink: b.depth || b.item.shape === '下划线' }" :fill="b.depth || b.item.shape === '下划线' ? '#283249' : 'white'">
        <tspan v-for="(line, i) in b.lines" :key="i" :x="(b.w - (b.item.note ? 18 : 0))/2"
          :y="b.h/2 + (i-(b.lines.length-1)/2)*(b.font+6) + b.font*.35">{{ line }}</tspan>
      </text>
      <g v-if="b.item.note" :transform="`translate(${b.w-24} ${b.h/2-7})`" data-note="">
        <path d="M0 0h14v10l-4 4H0Z" fill="#ffcf61" /><path d="M3 4h8M3 8h5m2 6v-4h4" fill="none" stroke="#945829" />
      </g>
      <g v-if="active && adding && selected === b.item.id" class="controls" data-add=""
        :transform="`translate(${b.side < 0 ? -13 : b.w+13} ${b.item.children.length ? 0 : b.h/2})`">
        <title>添加子主题 · Tab</title>
        <circle r="9" fill="#4486f4" stroke="white" stroke-width="1.4" />
        <path d="M-4 0h8M0 -4v8" stroke="white" stroke-width="1.6" />
      </g>
      <g v-if="b.item.children.length && (active || b.item.folded)" :data-fold="b.item.id"
        :transform="`translate(${b.side < 0 ? -13 : b.w+13} ${b.h/2})`"
        :class="b.item.folded ? 'folded' : 'controls fold'">
        <circle r="10" fill="white" :stroke="b.color" stroke-width="1.5" />
        <path :d="b.item.folded ? 'M-4 0h8M0 -4v8' : 'M-4 0h8'" :stroke="b.color" stroke-width="1.6" />
      </g>
    </g>
    <g v-for="({ link, x, y }, i) in drawing.links" :key="i" :transform="`translate(${x} ${y})`">
      <rect :x="-link.label.length*7-7" y="-11" :width="link.label.length*14+14" height="22" rx="6" fill="#f3f0ff" />
      <text font-size="13" fill="#625189" y="4.5">{{ link.label }}</text>
    </g>
  </svg>
</template>

<style scoped>
.mind-drawing { display: block; overflow: visible; user-select: none }
.topic { cursor: pointer }
.topic:hover .halo { opacity: .65 }
.fold { opacity: 0 }
.topic:hover .fold, .chosen .fold { opacity: 1 }
[data-add]:hover circle { fill: #2767ce }
[data-fold]:hover circle { stroke-width: 3px }
[data-awh-theme=dark] .ink, .night .ink { fill: #ecf1fc }
</style>
