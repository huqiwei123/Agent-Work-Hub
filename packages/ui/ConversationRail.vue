<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { Bookmark } from 'lucide-vue-next'

type Entry = { id: string; title: string; preview: string }
const props = defineProps<{
  area?: HTMLElement
  entries: Entry[]
  scope: string
  compact?: boolean
  ephemeral?: boolean
  saved?: string[]
}>()
const emit = defineEmits<{ bookmark: [id: string] }>()
const rail = ref<HTMLElement>()
const strip = ref<HTMLElement>()
const current = ref(0)
const hover = ref(-1)
const height = ref(0)
const width = ref(0)
const y = ref(0)
const previewY = ref(0)
const local = ref<string[]>([])
const marks = computed(() => new Set(props.saved ?? local.value))
const item = computed(() => props.entries[hover.value])
const preview = computed(() => item.value?.preview
  .replace(/^[ \t]*(?:```|~~~)[^\n]*/gm, '')
  .replace(/^[ \t]*(?:#{1,6}|>|[-+*])\s+/gm, '')
  .replace(/!?\[([^\]\n]+)\]\([^\n)]*\)/g, '$1')
  .replace(/\*\*|`/g, '')
  .replace(/\s+/g, ' ').trim())
const key = computed(() => 'awh:chat-bookmarks:' + props.scope)
let leaveTimeout: ReturnType<typeof setTimeout>
let rows: HTMLElement[] = []
let frame = 0
let selectedByClick = -1

function toggle() {
  if (!item.value) return
  const id = item.value.id
  if (props.saved) return emit('bookmark', id)
  local.value = marks.value.has(id) ? local.value.filter(x => x !== id) : [...local.value, id]
  if (props.ephemeral) return
  try {
    if (local.value.length) localStorage.setItem(key.value, JSON.stringify(local.value))
    else localStorage.removeItem(key.value)
  } catch { /* Storage may be disabled. Keep the marks for this conversation. */ }
}
function hide() {
  clearTimeout(leaveTimeout)
  hover.value = -1
}
function leave() {
  clearTimeout(leaveTimeout)
  leaveTimeout = setTimeout(hide, 170)
}
function show(index: number) {
  clearTimeout(leaveTimeout)
  hover.value = index
  const line = strip.value?.children[index] as HTMLElement | undefined
  if (!rail.value || !line) return
  const delta = line.getBoundingClientRect().top - rail.value.getBoundingClientRect().top
  previewY.value = Math.max(0, Math.min(height.value - 108, delta - 45))
}
function jump(index: number) {
  const el = props.area
  const target = rows[index]
  if (!el || !target) return
  hide()
  current.value = selectedByClick = index
  el.scrollTop += target.getBoundingClientRect().top - el.getBoundingClientRect().top - 8
}
function move(e: KeyboardEvent, index: number) {
  if (e.key === 'Escape') { hide(); return }
  if (e.key === 'b') { e.preventDefault(); show(index); toggle(); return }
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 :
    e.key === 'ArrowDown' ? index + 1 : e.key === 'ArrowUp' ? index - 1 : -1
  const line = strip.value?.children[next] as HTMLElement | undefined
  if (line) { e.preventDefault(); line.focus() }
}
function measure() {
  frame = 0
  const el = props.area
  const track = rail.value
  const parent = track?.offsetParent
  if (!el || !track || !parent) return
  const rect = el.getBoundingClientRect()
  y.value = rect.top - parent.getBoundingClientRect().top
  height.value = el.clientHeight
  width.value = Math.max(0, Math.min(322, rect.left + el.clientWidth - track.getBoundingClientRect().right - 12))
  if (hover.value >= 0) show(hover.value)
  if (!rows.length || selectedByClick >= 0) return
  let low = 0, high = rows.length
  const point = rect.top + Math.min(100, rect.height * .24)
  while (low < high) {
    const mid = (low + high) >> 1
    if (rows[mid].getBoundingClientRect().top <= point) low = mid + 1
    else high = mid
  }
  current.value = el.scrollHeight - el.clientHeight - el.scrollTop < 3 ? rows.length - 1 : Math.max(0, low - 1)
}
function schedule() {
  if (!frame) frame = requestAnimationFrame(measure)
}
function manual() { selectedByClick = -1; schedule() }
watch(() => props.scope, () => {
  hide()
  current.value = 0
  local.value = []
  if (props.saved || props.ephemeral) return
  try {
    const stored = JSON.parse(localStorage.getItem(key.value) || '[]')
    if (Array.isArray(stored)) local.value = stored.filter(s => typeof s === 'string')
  } catch { /* An unreadable local bookmark list is not chat data. */ }
}, { immediate: true })
watch([() => props.area, () => props.scope, () => props.entries.length, () => props.entries[0]?.id,
  () => props.entries.at(-1)?.id], (_, __, clean) => {
  const el = props.area
  if (!el) return
  hide()
  selectedByClick = -1
  const observer = new ResizeObserver(schedule)
  rows = Array.from(el.querySelectorAll<HTMLElement>('[data-rail-row]'))
  observer.observe(el)
  for (const row of rows) observer.observe(row)
  el.addEventListener('scroll', schedule)
  for (const name of ['wheel', 'pointerdown', 'touchstart', 'keydown']) el.addEventListener(name, manual, { passive: true })
  schedule()
  clean(() => {
    observer.disconnect()
    el.removeEventListener('scroll', schedule)
    for (const name of ['wheel', 'pointerdown', 'touchstart', 'keydown']) el.removeEventListener(name, manual)
  })
}, { immediate: true, flush: 'post' })
watch(current, index => nextTick(() => {
  const s = strip.value
  if (s && hover.value < 0) s.scrollTop = (index + .5) * 10 - s.clientHeight / 2
}))
onUnmounted(() => { hide(); cancelAnimationFrame(frame) })
</script>

<template>
  <nav v-if="entries.length" ref="rail" class="conversation-rail" :class="{ compact, expanded: item }"
    aria-label="对话定位条" :style="{ top: y + 'px', height: height + 'px' }"
    @mouseleave="leave" @keydown.esc.stop="hide" @focusout="leave">
    <div ref="strip" class="rail-strip" @scroll="hover >= 0 && show(hover)">
      <button v-for="(entry, index) in entries" :key="entry.id" type="button" class="rail-tick"
        :aria-label="'跳到第 ' + (index + 1) + ' 轮 ' + entry.title.slice(0, 60)"
        :aria-current="current === index ? 'step' : undefined"
        :class="{ marked: marks.has(entry.id), active: current === index, pointing: index === hover }"
        :style="{ '--length': Math.max(9, 26 - Math.abs(index - hover) * 6) + 'px' }"
        @mouseenter="show(index)" @focus="show(index)" @keydown="move($event, index)" @click="jump(index)" />
    </div>
    <div v-if="item" class="rail-card" :style="{ top: previewY + 'px', width: width + 'px' }"
      @mouseenter="show(hover)" @focusin="show(hover)">
      <button type="button" class="rail-preview" @click="jump(hover)">
        <strong>{{ item.title || '第 ' + (hover + 1) + ' 轮对话' }}</strong>
        <span v-if="preview">{{ preview }}</span>
      </button>
      <button type="button" class="rail-mark" :aria-pressed="marks.has(item.id)"
        :title="marks.has(item.id) ? '移除书签' : '添加书签'" @click.stop="toggle">
        <Bookmark :size="15" :fill="marks.has(item.id) ? 'currentColor' : 'none'" />
      </button>
    </div>
  </nav>
</template>

<style scoped>
.conversation-rail {
  --tick: #bcc2c9; --bright: #272e36; --preview-bg: #fff; --soft: #747a83;
  position:absolute; left:var(--rail-left,9px); width:35px; z-index:5; display:flex; align-items:center;
  pointer-events:none; user-select:none; box-sizing:border-box; font-size:13px; text-align:left;
}
:is(.night,html[data-awh-theme=dark]) .conversation-rail {
  --tick:#383d42; --bright:#e6edf3; --preview-bg:#21252b; --soft:#858b93;
}
.conversation-rail.compact { width:20px }
.rail-strip { max-height:calc(100% - 12px); overflow-y:auto; scrollbar-width:none; pointer-events:auto; width:16px; padding:4px 0; overscroll-behavior:contain }
.expanded .rail-strip { width:100% }
.conversation-rail button { display:flex; align-items:center; min-width:0; min-height:0; margin:0; background:none; border:none; border-radius:0; color:inherit; padding:0; cursor:pointer; box-shadow:none }
.conversation-rail .rail-tick { width:100%; height:10px; padding-left:4px; justify-content:start; background:none }
.rail-tick:before { content:''; display:block; width:6px; max-width:100%; height:2px; background:var(--tick) }
.rail-tick.active:before { background:var(--soft) }
.rail-tick.marked:before { background:#58a6ff }
.expanded .rail-tick:before { width:var(--length); transition:width 100ms ease }
.rail-tick.pointing:before { background:var(--bright) }
.compact .rail-tick { padding-left:2px }
.rail-card { position:absolute; left:calc(100% + 4px); pointer-events:auto; box-sizing:border-box; max-height:100%; background:var(--preview-bg); color:var(--bright); border:1px solid #80889024; border-radius:14px; box-shadow:0 4px 16px #0001; text-align:left }
.rail-card::before { content:''; position:absolute; left:-10px; top:0; bottom:0; width:10px }
.conversation-rail .rail-preview { display:block; padding:8px; text-align:left; width:100%; max-height:100%; overflow:hidden; white-space:normal; font:inherit; line-height:21px; background:none; border-radius:13px }
.rail-preview strong { display:block; padding-right:26px; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; font-weight:600 }
.rail-preview span { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:3; color:var(--soft); overflow:hidden; overflow-wrap:anywhere; margin-top:3px }
.rail-card .rail-mark { position:absolute; right:4px; top:5px; justify-content:center; color:var(--soft); width:24px; height:24px; border-radius:7px }
.rail-mark:hover,.rail-mark[aria-pressed=true] { color:#58a6ff; background:#80889019 }
.rail-mark svg { width:15px; height:15px; stroke-width:1.7 }
</style>
