<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import {
  ArrowDownLeft, ArrowUpRight, CalendarDays, Check, ChevronRight, Circle, CodeXml,
  FileText, Image, Link2, Network, Plus, Rss, Type,
} from 'lucide-vue-next'
import type { WidgetSummary } from '../../backend/widgetSummary'
import type { WidgetAction } from '../../packages/sdk/widget'
import { detect, toolFor } from '../../apps/devtools/catalog'
import { currency } from '../../apps/ledger/book'
import { dayKey } from '../../packages/shared/model'
import { widgetPreview } from './widgetPreview'
import type { Widget } from './widgetCatalog'
import CardIcon from './CardIcon.vue'
import { call, useHub } from './store'

const props = defineProps<{ widget: Widget; preview?: boolean }>()
const s = useHub()
const id = props.widget.app
const app = s.find(id)!
const state = shallowRef<WidgetSummary>()
const failed = ref(false)
const checking = ref(false)
const kinds = { 文字: Type, 链接: Link2, 图片: Image, 代码: CodeXml }
const tools = computed(() => {
  const pinned = state.value?.kind === 'devtools' ? state.value.favorites : []
  return [...new Set([...pinned, ...detect('')])].map(toolFor).filter(Boolean).slice(0, 6)
})
let unsubscribe: (() => void) | undefined
let request = 0

async function refresh() {
  if (props.preview) return
  const current = ++request
  try {
    const result = await call('widgetSummary', id, app.hash)
    if (current === request) {
      state.value = result
      failed.value = false
    }
  } catch {
    if (current === request) failed.value = true
  }
}
onMounted(() => {
  if (props.preview) {
    state.value = widgetPreview(app)
    return
  }
  unsubscribe = window.desktop.listen(({ type, payload }) => {
    if (type === 'changed' && payload === id) void refresh()
  })
  void refresh()
})
watch(() => s.today, refresh)
onUnmounted(() => unsubscribe?.())

async function open(action?: string, item?: string, project?: string) {
  if (props.preview) return
  s.navigate(id)
  if (!action || !app.builtin) return
  try {
    await call('open', id)
    if (s.active === id && s.find(id)?.hash === app.hash)
      await call('tell', id, 'widget-open', { action, id: item, project } satisfies WidgetAction)
  } catch (e) { s.fail(e) }
}
async function toggle(item: string) {
  if (props.preview || checking.value) return
  checking.value = true
  try { await call('widgetCheck', id, app.hash, item) }
  catch (e) { s.fail(e) }
  finally { checking.value = false }
}
function noteTime(time: number) {
  const d = new Date(time)
  return dayKey(d) === s.today
    ? d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    : d.getMonth() + 1 + '月' + d.getDate() + '日'
}
async function copyUuid() {
  try {
    await navigator.clipboard.writeText(crypto.randomUUID())
    s.toast('已复制 UUID')
  } catch { s.toast('无法写入剪贴板') }
}
</script>

<template>
  <section class="summary" :aria-label="widget.title">
    <div class="r top">
      <button class="r heading" :aria-label="'打开' + widget.title" @click="open()">
        <CardIcon :app="id" :size="25" /><b class="cut">{{ widget.title }}</b><ChevronRight />
      </button>
      <span class="sp"></span>
      <template v-if="state && !failed">
        <template v-if="state.kind === 'notebook'">
          <button class="pill" @click="open('daily')"><CalendarDays />每日笔记</button>
          <button class="pill" title="新建笔记" aria-label="新建笔记" @click="open('new')"><Plus /></button>
        </template>
        <small v-else-if="state.kind === 'ideas'">{{ state.total }} 条灵感</small>
        <template v-else-if="state.kind === 'reader'">
          <span class="counter">{{ state.unread }} 未读</span>
          <button class="pill" title="添加订阅" aria-label="添加订阅" @click="open('subscribe')"><Plus /></button>
        </template>
        <button v-else-if="state.kind === 'devtools'" class="pill" @click="copyUuid">复制 UUID</button>
        <button v-else-if="state.kind === 'projects'" class="pill" @click="open('new', undefined, state.project)"><Plus />新任务</button>
        <button v-else-if="state.kind === 'whiteboard'" class="pill" @click="open('new')"><Plus />新白板</button>
        <small v-else-if="state.kind === 'ledger'">本月 · {{ state.total }} 笔</small>
        <small v-else-if="state.kind === 'checklist'">今日 {{ state.done }} / {{ state.items.length }}</small>
        <small v-else class="cut">v{{ app.version }}</small>
      </template>
    </div>
    <div v-if="failed" class="empty">无法读取组件<button class="pill" @click="refresh">重试</button></div>
    <template v-else-if="state">
      <template v-if="state.kind === 'notebook'">
        <div v-if="state.items.length" class="rows">
          <button v-for="note in state.items" :key="note.id" @click="open('note', note.id)">
            <FileText /><span class="sp cut">{{ note.title }}</span><small>{{ noteTime(note.changed) }}</small>
          </button>
        </div>
        <button v-else class="empty" @click="open('new')"><FileText />写一篇笔记</button>
      </template>
      <template v-else-if="state.kind === 'ideas'">
        <div class="actions">
          <button v-for="(icon, type) in kinds" :key="type" @click="open('new', type)">
            <component :is="icon" />{{ type }}
          </button>
        </div>
        <div v-if="state.items.length" class="rows">
          <button v-for="item in state.items" :key="item.id" @click="open('idea', item.id)">
            <component :is="kinds[item.type]" /><span class="cut">{{ item.title }}</span>
          </button>
        </div>
        <button v-else class="empty" @click="open('new', '文字')">记下第一条灵感</button>
      </template>
      <template v-else-if="state.kind === 'reader'">
        <div v-if="state.items.length" class="rows">
          <button v-for="story in state.items" :key="story.id" :title="story.title" @click="open('read', story.id)">
            <i v-if="state.unread" class="dot"></i>
            <span class="sp cut">{{ story.title }}</span><small class="cut source">{{ story.source }}</small>
          </button>
        </div>
        <button v-else class="empty" @click="open('discover')"><Rss />发现订阅</button>
      </template>
      <template v-else-if="state.kind === 'whiteboard'">
        <button v-if="state.total" class="canvas" aria-label="继续编辑白板" @click="open()">
          <svg :viewBox="[state.box.x - 10, state.box.y - 10, state.box.w + 20, state.box.h + 20].join(' ')" aria-hidden="true">
            <g v-for="(el,i) in state.shapes" :key="i" :fill="el.fill" :stroke="el.stroke">
              <line v-if="el.kind === 'line' || el.kind === 'arrow'" :x1="el.x" :y1="el.y" :x2="el.x + el.w" :y2="el.y + el.h" />
              <path v-else-if="el.path" :d="el.path" fill="none" />
              <ellipse v-else-if="el.kind === 'ellipse'" :cx="el.x + el.w / 2" :cy="el.y + el.h / 2" :rx="el.w / 2" :ry="el.h / 2" />
              <path v-else-if="el.kind === 'diamond'" :d="'M' + el.x + ' ' + (el.y + el.h / 2) + 'l' + el.w / 2 + ' ' + -el.h / 2 + 'l' + el.w / 2 + ' ' + el.h / 2 + 'l' + -el.w / 2 + ' ' + el.h / 2 + 'Z'" />
              <rect v-else-if="el.kind !== 'text'" :x="el.x" :y="el.y" :width="el.w" :height="el.h" rx="6" />
              <text v-if="el.text" :x="el.x + el.w / 2" :y="el.y + el.h / 2"
                :font-size="Math.min(el.h / 2.4, el.w / (el.text.length + 1))"
                :fill="el.fill === 'none' ? 'currentColor' : '#26344b'" stroke="none" text-anchor="middle"
                dominant-baseline="central">{{ el.text }}</text>
            </g>
          </svg>
        </button>
        <button v-else class="canvas empty" @click="open('map')"><Network />从思维导图开始</button>
        <button class="r board-name" @click="open('boards')">
          <b class="cut">{{ state.name }}</b><ChevronRight /><span class="sp"></span><small>{{ state.total }} 个元素</small>
        </button>
      </template>
      <template v-else-if="state.kind === 'projects'">
        <div class="r project"><b class="sp cut">{{ state.name }}</b><small>已完成 {{ state.done }} / {{ state.total }}</small></div>
        <div class="meter"><i :style="{ width: state.done / (state.total || 1) * 100 + '%' }"></i></div>
        <div v-if="state.items.length" class="rows">
          <button v-for="task in state.items" :key="task.id" @click="open('task', task.id, state.project)">
            <Circle /><span class="sp cut">{{ task.title }}</span>
            <small :class="{ late: task.due && task.due < s.today }">{{ !task.due ? task.priority + '优先级' : task.due === s.today ? '今天' : task.due.slice(5).replace('-', '/') }}</small>
          </button>
        </div>
        <button v-else class="empty" @click="open('new', undefined, state.project)">{{ state.total ? '全部任务已完成' : '添加第一个任务' }}</button>
      </template>
      <div v-else-if="state.kind === 'devtools'" class="tool-grid">
        <button v-for="tool in tools" :key="tool.id" :title="tool.title" @click="open('tool', tool.id)">
          <component :is="tool.icon" /><span class="cut">{{ tool.title }}</span>
        </button>
      </div>
      <template v-else-if="state.kind === 'ledger'">
        <button class="finance" @click="open('budget')">
          <span><small>本月支出</small><b class="cut">{{ currency(state.amounts?.expense ?? 0, !state.amounts) }}</b></span>
          <span><small>本月收入</small><b class="cut">{{ currency(state.amounts?.income ?? 0, !state.amounts) }}</b></span>
          <span v-if="state.amounts?.budget" class="r budget">
            <span class="sp meter"><i :style="{ width: Math.min(100, state.amounts.expense / state.amounts.budget * 100) + '%' }"></i></span>
            <small>预算已用 {{ Math.round(state.amounts.expense / state.amounts.budget * 100) }}%</small>
          </span>
        </button>
        <div class="actions">
          <button @click="open('支出')"><ArrowUpRight />记支出</button>
          <button @click="open('收入')"><ArrowDownLeft />记收入</button>
        </div>
      </template>
      <template v-else-if="state.kind === 'checklist'">
        <div class="meter"><i :style="{ width: state.done / (state.items.length || 1) * 100 + '%' }"></i></div>
        <div v-if="state.items.length" class="rows checks scroll">
          <button v-for="row in state.items" :key="row.id" :aria-pressed="row.checked" :disabled="checking" @click="toggle(row.id)">
            <Check v-if="row.checked" /><Circle v-else /><span class="cut">{{ row.title }}</span>
          </button>
        </div>
        <button v-else class="empty" @click="open()">添加清单项</button>
      </template>
      <template v-else>
        <div class="local-detail">
          <b v-if="app.assistant">已接入 AI 助手</b>
          <span class="cut">{{ app.description || '本地应用' }}</span>
        </div>
        <div class="actions">
          <button @click="open()">打开应用</button><button @click="s.configureApp(id)">应用配置</button>
        </div>
      </template>
    </template>
  </section>
</template>

<style scoped>
.summary {
  display: flex;
  flex-direction: column;
  gap: clamp(8px, 4.5cqh, 12px);
  height: 100%;
  padding: 8cqh clamp(19px, 5cqw, 30px);
  font-size: clamp(13px, 3.5cqw, 15px);
  font-variant-numeric: tabular-nums;
}
.summary :deep(svg) { width: 1.15em; height: 1.15em; flex: none; }
.top, .heading, .board-name, .project, .budget { gap: 8px; }
.heading { font-size: 1.12em; min-width: 0; }
.heading svg, .board-name svg { width: 14px; color: var(--secondary); }
small { color: var(--secondary); font-size: .87em; }
.counter { font-size: .9em; color: var(--ink); font-weight: 600; }
.pill, .actions button, .tool-grid button {
  display: flex;
  gap: 5px;
  align-items: center;
  justify-content: center;
  font-weight: 500;
  background: light-dark(#ffffff87, #ffffff16);
  box-shadow: inset 0 1px light-dark(#fffc, #fff2), 0 1px 3px #14245711;
  border-radius: 12px;
  min-width: 0;
}
.pill { height: 28px; padding: 0 9px; font-size: .88em; }
.pill, .actions button, .rows svg, .tool-grid svg { color: var(--ink); }
.actions, .tool-grid { display: grid; gap: 8px; grid-auto-flow: column; grid-auto-columns: 1fr; }
.actions button { height: clamp(32px, 16cqh, 40px); }
.tool-grid { flex: 1; grid-auto-flow: row; grid-template: repeat(2, 1fr) / repeat(3, minmax(0, 1fr)); }
.tool-grid button { flex-direction: column; padding: 3px; font-size: .91em; }
.tool-grid button span { max-width: 100%; }
.tool-grid svg { width: 21px; height: 21px; }
.rows, .empty, .local-detail {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.rows button, .empty, .local-detail { display: flex; align-items: center; gap: 9px; }
.rows button {
  flex: 1;
  padding: 0 7px;
  margin: 0 -7px;
  min-width: 0;
  border-radius: 9px;
}
.rows button + button { border-top: 1px solid var(--rule); }
.rows button:hover, .actions button:hover, .tool-grid button:hover, .pill:hover, .canvas:hover {
  background-color: light-dark(#ffffffe0, #ffffff29);
  color: var(--ink);
}
.empty, .local-detail { justify-content: center; color: var(--secondary); }
.empty { padding: 0; }
.empty svg { width: 24px; height: 24px; }
.local-detail .cut { max-width: 100%; }
.checks { overscroll-behavior: contain; }
.checks button { margin: 0; flex: none; min-height: 36px; }
.checks button[aria-pressed=true] { color: var(--secondary); text-decoration: line-through; }
.dot { width: 6px; height: 6px; border-radius: 50%; background: var(--ink); }
.source { max-width: 28%; }
.canvas {
  flex: 1;
  min-height: 0;
  padding: 6px;
  background: radial-gradient(var(--rule) .9px, transparent 1px) 0 0 / 12px 12px, light-dark(#ffffff73, #10192b66);
  border-radius: 12px;
}
.summary .canvas > svg:not(.lucide) { width: 100%; height: 100%; display: block; }
.canvas g > * { vector-effect: non-scaling-stroke; stroke-width: 1.4; }
.project { margin-top: 3px; }
.late { color: light-dark(#aa2538, #ffafad); }
.meter { display: block; height: 6px; background: var(--rule); border-radius: 12px; }
.meter i { display: block; background: linear-gradient(90deg, #558bf3, #21bdac); height: 100%; border-radius: inherit; }
.finance {
  display: grid;
  flex: 1;
  align-content: center;
  gap: 10px;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.finance b { display: block; margin-top: 4px; font-size: clamp(17px, 5.5cqw, 26px); letter-spacing: -.03em; }
.budget { grid-column: 1 / -1; }
</style>
