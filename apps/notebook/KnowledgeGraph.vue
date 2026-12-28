<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Focus, Minus, Orbit, Pause, Play, Plus, Sparkles } from 'lucide-vue-next'
import { cover } from './art'
import { label, type FolderPath, type Note } from './book'
import { excerpt } from './wiki'
import { arrange, groupColor, localGraph, noteGraph } from './graph'
import GraphSuggestions from './GraphSuggestions.vue'
import { localEdition } from './edition'
import vertices from './brain.obj?raw'
import { axon, camera, cortex, drawCortex, spatialLayout, traceAxon } from './neuralSpace'
import './graph.css'

const props = defineProps<{
  notes: Note[]; folders: Map<string, FolderPath>; encrypted: boolean
  connect: (source: Note, target: Note) => Promise<boolean>
}>()
const emit = defineEmits<{ open: [id: string]; create: [] }>()
const local = defineModel<boolean>('local', { required: true })
const center = defineModel<string>('center', { required: true })
const graph = computed(() => noteGraph(props.notes))
const anchor = computed(() => graph.value.notes.find(n => n.id === center.value) ?? graph.value.notes[0])
const visible = computed(() => local.value && anchor.value ? localGraph(graph.value, anchor.value.id) : graph.value)
// A local view filters the full layout without changing the camera or any note's depth.
const layout = computed(() => spatialLayout(arrange(graph.value).points))
const suggestions = ref<InstanceType<typeof GraphSuggestions>>()
const byTag = ref(false)
const paused = ref(false)
const stage = ref<HTMLElement>()
const canvas = ref<HTMLCanvasElement>()
const width = ref(0), height = ref(0)
const yaw = ref(0), pitch = ref(0)
const mesh = cortex(vertices)
const zoom = ref(1), panX = ref(0), panY = ref(0)
const project = computed(() => camera(width.value, height.value, zoom.value, yaw.value, pitch.value))
const hovered = ref('')
const highlight = ref('')
const drag = ref<{ x: number; y: number; id: number; pan: boolean }>()

function folder(note: Note) {
  const f = props.folders.get(note.folder)
  return props.encrypted ? '加密文件夹' : f ? [...f.ancestors, f].map(part => part.name).join(' / ') : '其他'
}
function group(note: Note) {
  return byTag.value ? (note.tags?.length ? '#' + note.tags[0] : '无标签') : folder(note)
}
const colors = computed(() => {
  const names = [...new Set(graph.value.notes.map(group))].sort()
  return new Map(names.map((name, i) => [name, groupColor(i)]))
})
const legend = computed(() => [...new Set(visible.value.notes.map(group))].sort())
const nodes = computed(() => {
  const notes = new Map(visible.value.notes.map(n => [n.id, n]))
  const result = new Map<string, {
    x: number; y: number; depth: number; note: Note; color: string; size: number; caption: boolean; current: boolean
  }>()
  // Reserve space for every node, then for high-degree titles first.
  const occupied = new Set<string>()
  function cells(x: number, y: number, half: number) {
    const keys = []
    for (let i = Math.floor((x - half) / 12); i <= Math.floor((x + half) / 12); i++)
      for (let j = Math.floor((y - 9) / 10); j <= Math.floor((y + 9) / 10); j++) keys.push(i + ',' + j)
    return keys
  }
  for (const [id, pos] of layout.value) {
    const note = notes.get(id)
    if (!note) continue
    const { x, y, depth, scale } = project.value(pos)
    const current = local.value && id === anchor.value?.id
    const size = current ? 16 : Math.min(15, 7 + Math.sqrt(graph.value.neighbors.get(id)!.size) * 2) * scale
    for (const key of cells(x, y, 10)) occupied.add(key)
    result.set(id, { x, y, depth, note, current, caption: false, color: colors.value.get(group(note))!, size })
  }
  for (const p of [...result.values()].sort((a, b) => b.depth - a.depth)) {
    const half = Math.min(72, label(p.note).length * 7)
    const box = cells(p.x, p.y + (p.current ? 38 : 29), half + 5)
    p.caption = p.current || !box.some(key => occupied.has(key))
    if (p.caption) for (const key of box) occupied.add(key)
  }
  return result
})
const fibres = computed(() => visible.value.edges.map(edge => ({
  ...edge, points: axon(layout.value.get(edge.from)!, layout.value.get(edge.to)!, edge.from + '/' + edge.to),
})))
const lines = computed(() => fibres.value.map(edge => ({ ...edge, ...traceAxon(edge.points, project.value) })))
const preview = computed(() => nodes.value.get(hovered.value))
const placement = computed(() => {
  const p = preview.value!
  const x = p.x + panX.value, y = p.y + panY.value
  return {
    left: Math.max(8, Math.min(width.value - 298, x - 145)) + 'px',
    top: Math.max(4, Math.min(height.value - 204, y > 226 ? y - 220 : y + 40)) + 'px',
  }
})
function dimmed(n: Note) {
  if (hovered.value) return hovered.value !== n.id && !graph.value.neighbors.get(hovered.value)?.has(n.id)
  return !!highlight.value && group(n) !== highlight.value
}
function reset() {
  zoom.value = 1
  yaw.value = pitch.value = 0
  panX.value = panY.value = 0
  hovered.value = highlight.value = ''
}
watch([local, center], () => {
  hovered.value = highlight.value = ''
})
watch(byTag, () => highlight.value = '')
function scale(factor: number, x = 0, y = 0) {
  const next = Math.max(.4, Math.min(12, zoom.value * factor))
  panX.value = x + (panX.value - x) * next / zoom.value
  panY.value = y + (panY.value - y) * next / zoom.value
  zoom.value = next
  hovered.value = ''
}
function wheel(event: WheelEvent) {
  const rect = stage.value!.getBoundingClientRect()
  scale(Math.exp(-event.deltaY * .0018), event.clientX - rect.left - rect.width / 2, event.clientY - rect.top - rect.height / 2)
}
function start(event: PointerEvent) {
  if (drag.value || ![0, 1].includes(event.button) || (event.target as Element).closest('button')) return
  event.preventDefault()
  stage.value!.setPointerCapture(event.pointerId)
  hovered.value = ''
  drag.value = { id: event.pointerId, x: event.clientX, y: event.clientY, pan: event.shiftKey || event.button === 1 }
}
function move(event: PointerEvent) {
  const d = drag.value
  if (d?.id !== event.pointerId) return
  const dx = event.clientX - d.x, dy = event.clientY - d.y
  d.x = event.clientX
  d.y = event.clientY
  if (d.pan) {
    panX.value += dx
    panY.value += dy
  } else {
    yaw.value += dx * .007
    pitch.value = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pitch.value - dy * .007))
  }
}
const motion = matchMedia('(prefers-reduced-motion: reduce)')
const reduced = ref(false)
const still = computed(() => paused.value || reduced.value)
function motionChanged() {
  reduced.value = motion.matches || document.documentElement.hasAttribute('data-awh-reduce')
}
const rotating = computed(() => !!canvas.value && width.value > 0 && height.value > 0
  && !still.value && !drag.value && !hovered.value)
watch(rotating, (active, _, onCleanup) => {
  if (!active) return
  let last = performance.now()
  function rotate(time: number) {
    const dt = Math.min(48, Math.max(0, time - last))
    last = time
    yaw.value += dt * .00042
    frame = requestAnimationFrame(rotate)
  }
  let frame = requestAnimationFrame(rotate)
  onCleanup(() => cancelAnimationFrame(frame))
})
watch([project, canvas, panX, panY], () => {
  if (canvas.value) drawCortex(canvas.value, mesh, project.value, width.value, height.value, panX.value, panY.value)
}, { flush: 'post' })
const motionObserver = new MutationObserver(motionChanged)
const observer = new ResizeObserver(([entry]) => {
  width.value = entry.contentRect.width
  height.value = entry.contentRect.height
})
onMounted(() => {
  motionChanged()
  motionObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-awh-reduce'] })
  motion.addEventListener('change', motionChanged)
  observer.observe(stage.value!)
})
onBeforeUnmount(() => {
  motionObserver.disconnect()
  motion.removeEventListener('change', motionChanged)
  observer.disconnect()
})
</script>

<template>
  <section class="knowledge" :class="{ paused: still }" aria-label="知识图谱">
    <div class="graph-tools">
      <div class="graph-switch" role="group" aria-label="图谱范围">
        <button :aria-pressed="!local" @click="local = false">全局图谱</button>
        <button :aria-pressed="local" :disabled="!anchor" @click="local = true">局部关系</button>
      </div>
      <label v-if="anchor" class="graph-center" :class="{ reserved: !local }">
        <select :value="anchor.id" :title="label(anchor)" aria-label="中心笔记" @change="center = ($event.target as HTMLSelectElement).value">
          <button type="button"><component is="selectedcontent" class="cut" /></button>
          <option v-for="n in local ? graph.notes : [anchor]" :key="n.id" :value="n.id">{{ label(n) }}</option>
        </select>
      </label>
      <button v-if="!localEdition && !encrypted" class="graph-ai" :disabled="!anchor" @click="suggestions?.open(anchor!.id)">
        <Sparkles :size="16" />AI 关联建议
      </button>
    </div>
    <div class="graph-count">{{ visible.notes.length }} 篇笔记 <span>·</span> {{ visible.edges.length }} 条关联</div>
    <div ref="stage" class="graph-stage" :class="{ dragging: drag }" @wheel.prevent="wheel"
      aria-label="拖动旋转，按住 Shift 拖动平移，滚轮缩放"
      @pointerdown="start" @pointermove="move" @lostpointercapture="drag = undefined">
      <div v-if="!anchor" class="graph-empty">
        <Orbit :size="48" :stroke-width="1" />
        <strong>还没有笔记</strong>
        <button @click="emit('create')">新建文档</button>
      </div>
      <canvas v-else ref="canvas" aria-hidden="true"></canvas>
      <div v-if="anchor" class="graph-space" :style="{ transform: 'translate(' + panX + 'px,' + panY + 'px)' }">
          <svg class="graph-lines" width="100%" height="100%" aria-hidden="true">
            <g v-for="(line, i) in lines" :key="i" :style="{ '--delay': -(i * .73 % 2.8) + 's' }"
              :class="{ mutual: line.mutual, lit: hovered === line.from || hovered === line.to,
                faded: hovered && hovered !== line.from && hovered !== line.to }">
              <polyline v-for="(branch, j) in line.branches" :key="j" :points="branch" />
              <path :id="'axon-' + i" :d="line.path" pathLength="100" />
              <use :href="'#axon-' + i" class="stream" />
              <use :href="'#axon-' + i" class="spark" />
              <use v-if="line.mutual" :href="'#axon-' + i" class="spark reverse" />
            </g>
          </svg>
          <button v-for="([id, point], i) in nodes" :key="id" class="graph-node" :aria-label="label(point.note)" :data-note-id="id"
            :class="{ central: point.current, dimmed: dimmed(point.note), active: id === hovered }"
            :style="{ transform: 'translate(' + point.x + 'px,' + point.y + 'px) translate(-50%,-50%)',
              '--depth': Math.round(100 + point.depth * 80), '--delay': -(i * 1.37 % 3.2) + 's',
              '--node-color': point.color, '--size': point.size + 'px' }"
            @mouseenter="hovered = id" @mouseleave="hovered = ''" @focus="hovered = id" @blur="hovered = ''"
            @click="emit('open', id)">
            <i></i>
            <span v-if="point.caption || hovered === id" class="cut">{{ label(point.note) }}</span>
          </button>
      </div>
      <div v-if="preview" class="graph-preview" :style="placement" role="tooltip">
        <img v-if="cover(preview.note.cover)" :src="cover(preview.note.cover)" alt="" />
        <strong class="cut">{{ label(preview.note) }}</strong>
        <p>{{ excerpt(preview.note) || '暂无正文' }}</p>
        <div><i :style="{ background: preview.color }"></i><span class="cut">{{ group(preview.note) }}</span>
          <span>{{ graph.neighbors.get(preview.note.id)?.size }} 条关联</span>
        </div>
      </div>
      <div v-if="local && anchor && !visible.edges.length" class="graph-isolated">这篇笔记还没有引用或反向引用</div>
    </div>
    <div class="graph-footer">
      <div class="graph-switch" role="group" aria-label="节点配色">
        <button :aria-pressed="!byTag" @click="byTag = false">文件夹</button>
        <button :aria-pressed="byTag" title="按第一个标签着色" @click="byTag = true">标签</button>
      </div>
      <div class="graph-legend">
        <button v-for="name in legend" :key="name" :aria-pressed="highlight === name" :title="name"
          @click="highlight = highlight === name ? '' : name">
          <i :style="{ background: colors.get(name) }"></i><span class="cut">{{ name }}</span>
        </button>
      </div>
      <div class="graph-controls">
        <button title="缩小" @click="scale(.8)"><Minus :size="15" /></button>
        <button title="重置视图" @click="reset"><Focus :size="16" /></button>
        <button title="放大" @click="scale(1.25)"><Plus :size="15" /></button>
        <button v-if="!reduced" :title="paused ? '继续旋转' : '暂停旋转'" @click="paused = !paused">
          <Play v-if="paused" :size="14" /><Pause v-else :size="14" />
        </button>
      </div>
    </div>
    <GraphSuggestions v-if="!localEdition && !encrypted" ref="suggestions" :graph="graph" :connect="connect" />
  </section>
</template>
