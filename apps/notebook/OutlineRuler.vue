<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { clamp, rulerLabels, type Mark } from './ruler'

const props = defineProps<{ scroll: HTMLElement; content: HTMLElement; title: string }>()
const emit = defineEmits<{ activate: [] }>()
const rail = ref<HTMLElement>()
const fullLabel = ref<HTMLElement>()
const previewBounds = shallowRef<{ top: number; bottom: number }>()
const marks = shallowRef<Mark[]>([])
const height = ref(0)
const top = ref(0)
const total = ref(0)
const zoom = ref(0)
const hover = ref(-1)
const font = ref('')
const dragging = ref(false)
const overview = ref(false)
const max = computed(() => Math.max(0, total.value - height.value))
const progress = computed(() => max.value ? top.value / max.value : 0)
const percent = computed(() => Math.round(progress.value * 100))
const active = computed(() => progress.value >= .999 ? marks.value.length - 1 :
  Math.max(0, marks.value.findLastIndex(mark => mark.top <= top.value + 34)))
const labels = computed(() => rulerLabels(marks.value, active.value, height.value, total.value))
const hovered = computed(() => labels.value.find(m => m.index === hover.value))
// A wrapped title can span several ticks. Keep the other labels at their scroll positions.
watch(hovered, () => {
  if (!fullLabel.value || !rail.value) {
    previewBounds.value = undefined
    return
  }
  const rect = fullLabel.value.getBoundingClientRect()
  const top = rect.top - rail.value.getBoundingClientRect().top
  previewBounds.value = { top: top - 10, bottom: top + rect.height + 10 }
}, { flush: 'post' })
function covered(y: number) {
  return previewBounds.value && y >= previewBounds.value.top && y <= previewBounds.value.bottom
}
const span = computed(() => height.value - 20)
const thumb = computed(() => Math.max(12, span.value * height.value / total.value))
const tickSpan = computed(() => (1 - zoom.value) * total.value + zoom.value * span.value)
const tickOffset = computed(() => 10 - (1 - zoom.value) * (top.value + 20 * progress.value))
const line = computed(() => 10 + progress.value * span.value)
const above = computed(() => line.value > height.value - 18)
const ticks = computed(() => {
  const rows = []
  const spacing = tickSpan.value / 100
  const first = Math.max(0, Math.ceil(-tickOffset.value / spacing))
  const last = Math.min(100, Math.floor((height.value - tickOffset.value) / spacing))
  for (let i = first; i <= last; i++) {
    const y = Math.round(tickOffset.value + spacing * i)
    const distance = y - line.value
    if (top.value && (Math.abs(distance) <= 2 || Math.abs(distance - (above.value ? -9 : 9)) <= 10)) continue
    if (spacing < 4 && i % 5) continue
    const numbered = i % (spacing >= 3.6 ? 5 : spacing >= 1.8 ? 10 : 25) === 0
    rows.push({ i, y, numbered })
  }
  return rows
})
const reduce = () => !!document.querySelector('[data-awh-reduce]') || matchMedia('(prefers-reduced-motion: reduce)').matches

let measureFrame = 0
let animation = 0
let timer = 0
const resize = new ResizeObserver(schedule)
const mutations = new MutationObserver(schedule)
function schedule() {
  if (!measureFrame) measureFrame = requestAnimationFrame(measure)
}
function measure() {
  measureFrame = 0
  const el = props.scroll
  if (!el.clientHeight) return
  font.value = '400 13px ' + getComputedStyle(props.content).fontFamily
  height.value = el.clientHeight
  total.value = el.scrollHeight
  scrolled()
  const origin = el.getBoundingClientRect().top - top.value
  const list: Mark[] = []
  for (const h of el.querySelectorAll<HTMLElement>('.tiptap :is(h1,h2,h3,h4,h5,h6)')) {
    if (!h.offsetHeight || h.closest('[data-type="syncBlock"],.section-hidden')) continue
    list.push({ text: h.textContent?.trim() || '无标题', top: h.getBoundingClientRect().top - origin })
  }
  marks.value = [{ text: props.title, top: 0 }, ...list.sort((a, b) => a.top - b.top)]
}
function scrolled() {
  top.value = clamp(props.scroll.scrollTop, 0, max.value)
}
watch(() => props.title, schedule)
onMounted(() => {
  const el = props.scroll
  resize.observe(el)
  resize.observe(el.querySelector('article')!)
  mutations.observe(props.content, { attributeFilter: ['data-font', 'style'] })
  mutations.observe(el.querySelector('article')!, {
    subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'open', 'hidden'],
  })
  el.addEventListener('scroll', scrolled, { passive: true })
  measure()
})
onBeforeUnmount(() => {
  props.scroll.removeEventListener('scroll', scrolled)
  resize.disconnect()
  mutations.disconnect()
  cancelAnimationFrame(measureFrame)
  cancelAnimationFrame(animation)
  clearTimeout(timer)
})

function expand(open: boolean) {
  clearTimeout(timer)
  if (overview.value === open || dragging.value) return
  overview.value = open
  cancelAnimationFrame(animation)
  const from = zoom.value, to = Number(open)
  if (reduce()) {
    zoom.value = to
    return
  }
  const start = performance.now()
  function step(now: number) {
    const t = clamp((now - start) / 420)
    zoom.value = t === 1 ? to : from + (to - from) * (1 - (1 - t) ** 4)
    if (t < 1) animation = requestAnimationFrame(step)
  }
  animation = requestAnimationFrame(step)
}
function enter() {
  clearTimeout(timer)
  timer = window.setTimeout(() => expand(true), 140)
}
function leave() {
  hover.value = -1
  if (!dragging.value) expand(false)
}
function blur(e: FocusEvent) {
  if (!(e.relatedTarget instanceof Node && (e.currentTarget as HTMLElement).contains(e.relatedTarget))) leave()
}
function preview(event: Event, index: number) {
  const text = (event.currentTarget as HTMLElement).firstElementChild!
  hover.value = text.scrollWidth > text.clientWidth ? index : -1
}
function jump(index: number) {
  emit('activate')
  props.scroll.scrollTo({ top: Math.max(0, marks.value[index].top - 30), behavior: reduce() ? 'instant' : 'smooth' })
}
function wheel(e: WheelEvent) {
  if (e.ctrlKey || !e.deltaY) return
  e.preventDefault()
  props.scroll.scrollTop += e.deltaY * (e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? height.value : 1)
}
let grab = 0
function pointerY(e: PointerEvent) {
  return e.clientY - rail.value!.getBoundingClientRect().top - 10
}
function down(e: PointerEvent) {
  if (e.button !== 0) return
  emit('activate')
  expand(true)
  dragging.value = true
  rail.value!.setPointerCapture(e.pointerId)
  const delta = pointerY(e) - progress.value * (span.value - thumb.value)
  grab = delta >= 0 && delta <= thumb.value ? delta : thumb.value / 2
  move(e)
}
function move(e: PointerEvent) {
  if (dragging.value) props.scroll.scrollTop = max.value * clamp((pointerY(e) - grab) / (span.value - thumb.value))
}
function release() {
  dragging.value = false
  if (!rail.value?.matches(':hover')) leave()
}
function key(e: KeyboardEvent) {
  const targets: Record<string, number> = {
    Home: 0, End: max.value, PageUp: top.value - height.value, PageDown: top.value + height.value,
    ArrowUp: top.value - 40, ArrowDown: top.value + 40,
  }
  if (!Object.hasOwn(targets, e.key)) return
  e.preventDefault()
  emit('activate')
  props.scroll.scrollTop = targets[e.key]
}
</script>

<template>
  <nav v-if="max > 1 && height > 64" class="outline-ruler" aria-label="文档大纲尺"
    :class="{ overview, dragging, 'has-headings': marks.length > 1 }" :style="{ height: height + 'px', '--zoom': zoom }"
    @wheel="wheel" @pointerleave="leave" @focusout="blur">
    <div ref="rail" class="ruler-track" role="scrollbar" tabindex="0" aria-label="阅读进度"
      aria-orientation="vertical" :aria-controls="scroll.id" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="percent"
      @keydown="key" @pointerenter="enter" @pointerdown.prevent="down" @pointermove="move"
      @lostpointercapture="release" @focus="expand(true)">
      <div aria-hidden="true" class="ticks">
        <i v-for="tick in ticks" :key="tick.i" :class="{ major: tick.i % 5 === 0 }" :style="{ top: tick.y + 'px' }">
          <span v-if="tick.numbered">{{ tick.i }}</span>
        </i>
      </div>
      <div class="ruler-thumb" aria-hidden="true" :style="{ height: thumb + 'px', top: 10 + progress * (span - thumb) + 'px' }"></div>
      <div class="ruler-progress" aria-hidden="true" :style="{ top: line + 'px', opacity: top ? 1 : 0 }">
        <div class="readout" :class="{ above }">
          <span v-for="(digit, index) in String(percent).padStart(3, '0')" :key="index" :style="{ transform: 'translateY(-' + digit + 'em)' }">
            <span v-for="n in 10" :key="n">{{ n - 1 }}</span>
          </span>%
        </div>
      </div>
    </div>
    <div v-if="marks.length > 1 && overview" class="ruler-labels">
      <button v-for="mark in labels" :key="mark.index" class="ruler-label"
        :aria-label="'跳转到「' + mark.text + '」'" :aria-current="mark.current ? 'location' : undefined"
        :style="{ top: mark.y + 'px' }" @mousedown.prevent @click="jump(mark.index)"
        @pointerenter="preview($event, mark.index)" @pointerleave="hover = -1"
        @focus="preview($event, mark.index)" @blur="hover = -1">
        <span :style="{ visibility: hover === mark.index || covered(mark.y) ? 'hidden' : undefined }">{{ mark.text }}</span>
      </button>
      <div v-if="hovered" ref="fullLabel" aria-hidden="true" class="ruler-full" :style="{
        top: hovered.y + 'px', transform: hovered.y > height / 2 ? 'translateY(calc(-100% + 12px))' : 'translateY(-12px)',
      }">{{ hovered.text }}</div>
    </div>
  </nav>
</template>

<style scoped>
.outline-ruler {
  --accent: light-dark(#2d81ff, #80afff);
  --narrow: clamp(24px, 4cqw, 38px);
  --track: calc(var(--narrow) + (var(--ruler-rail) - var(--narrow)) * var(--zoom));
  position: absolute;
  top: var(--ribbon-height);
  right: 0;
  width: var(--ruler-width);
  pointer-events: none;
  z-index: 3;
  user-select: none;
  color: var(--ink);
}
.overview { pointer-events: auto }
.ruler-track {
  position: absolute;
  inset: 0 0 0 auto;
  width: var(--track);
  cursor: crosshair;
  touch-action: none;
  pointer-events: auto;
  font: 9px/1 Consolas, monospace;
  letter-spacing: .08em;
}
.ruler-track:focus-visible { outline: 1px solid var(--accent); outline-offset: -1px }
.ticks, .ruler-progress, .ruler-thumb { position: absolute; top: 0; inset-inline: 0; pointer-events: none }
.ticks i {
  position: absolute;
  right: 0;
  width: 10px;
  height: 1px;
  background: currentColor;
  opacity: .38;
}
.ticks i.major { width: 20px; opacity: .8 }
.major span { position: absolute; right: 24px; transform: translateY(-50%); opacity: .65; font-style: normal }
.ruler-thumb {
  background: color-mix(in srgb, currentColor 10%, transparent);
  border-block: 1px solid color-mix(in srgb, currentColor 45%, transparent);
  opacity: var(--zoom);
}
.ruler-progress { height: 1px; background: var(--accent); box-shadow: 0 0 6px var(--accent) }
.readout {
  position: absolute;
  top: 4px;
  right: 2px;
  display: flex;
  overflow: hidden;
  height: 1em;
  color: var(--accent);
  text-shadow: 0 0 3px var(--paper);
}
.readout.above { top: auto; bottom: 4px }
.readout > span { transition: transform .24s cubic-bezier(.22,.75,.35,1) }
.readout span { display: block; height: 1em }
.ruler-label, .ruler-full {
  position: absolute;
  right: var(--ruler-rail);
  box-sizing: border-box;
  max-width: calc(100% - var(--ruler-rail) - 6px);
  color: var(--muted);
  font: v-bind(font);
  text-shadow: 0 0 2px var(--paper), 0 0 5px var(--paper), 0 0 9px var(--paper);
}
.ruler-label {
  transform: translate(calc(10px * (1 - var(--zoom))), -50%);
  opacity: var(--zoom);
  padding: 2px 4px;
  line-height: 1.1;
  transition: none;
  letter-spacing: .025em;
  text-transform: uppercase;
  background: transparent;
  cursor: pointer;
  pointer-events: auto;
  white-space: nowrap;
}
.ruler-label span { display: block; overflow: hidden; text-overflow: ellipsis }
.ruler-full {
  width: max-content;
  padding: 3px 4px;
  text-align: right;
  line-height: 1.5;
  overflow-wrap: anywhere;
  pointer-events: none;
}
.ruler-label:is(:hover, :focus-visible), .ruler-full { color: color-mix(in srgb, var(--muted) 65%, var(--ink)) }
.ruler-label:focus-visible { outline: 1px solid var(--accent); outline-offset: 2px }
.ruler-label:hover { background: transparent; outline: none; box-shadow: none }
.dragging .ruler-label { pointer-events: none }
.outline-ruler:not(.overview) .ticks { opacity: .68 }
.outline-ruler:not(.overview) .major span { right: 21px; letter-spacing: 0 }
@container (max-width: 750px) {
  .outline-ruler:not(.overview) .major span { display: none }
  .outline-ruler:not(.overview) .readout { font-size: 8px; letter-spacing: 0 }
}
:global([data-awh-reduce]) .readout > span { transition: none }
@media (prefers-reduced-motion: reduce) {
  .readout > span, .ruler-track { transition: none }
}
</style>
