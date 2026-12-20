<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { dayKey, offset, week, weekdays, type AppCall } from '../../packages/shared/model'
import {
  amount, clock, colors, complete, due, elapsed, frequency, periods, record, revise, rule, shortDate,
  templates, total, weekday, weeklyDone, type Habit,
} from '../../packages/shared/routine'
import { createHabitTool, habitFromArgs } from '../../packages/shared/routineDraft'
import I from '../../packages/ui/Icon.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import HabitArt from '../../packages/ui/HabitArt.vue'
import HabitIcon from '../../packages/ui/HabitIcon.vue'
import DatePicker from '../plan/DatePicker.vue'
import Editor from './Editor.vue'
import Stats from './Stats.vue'
import Records from './Records.vue'
import './routine.css'

const p = defineProps<{ items: Habit[]; save: (rows: Habit[]) => Promise<boolean> }>()
const tab = ref('今日')
const today = ref(dayKey())
const date = ref(today.value)
const selected = ref('')
const period = ref('全部时段')
const folded = ref(false)
const now = ref(Date.now())
const draft = ref<Habit>()
const remove = ref<Habit>()
const busy = ref(false)
const message = ref('')
const search = ref('')
const state = ref<Habit['state']>('进行中')
const states = ['进行中', '已暂停', '已归档'] as const
const active = computed(() => p.items.filter(h => h.state === state.value && h.title.includes(search.value.trim())))
const day = computed(() => due(p.items, date.value))
const done = computed(() => day.value.filter(h => complete(h, date.value)))
const percent = computed(() => day.value.length ? Math.round(done.value.length / day.value.length * 100) : 0)
const groups = computed(() => ['待完成', '已完成'].map((name, i) => ({
  name,
  rows: day.value.filter(h => Number(complete(h, date.value)) === i && (period.value === '全部时段' || h.period === period.value)),
})))
const events = computed(() => day.value.flatMap(h => (h.logs[date.value] ?? []).map(e => ({ ...e, h })))
  .sort((a, b) => b.time.localeCompare(a.time)))
const timer = computed(() => p.items.find(h => h.timer))
const seconds = computed(() => {
  const h = timer.value
  return h?.timer ? Math.round(total(h, h.timer.date) * 60) + elapsed(h, now.value) : 0
})
const minutes = computed(() => Math.floor(seconds.value / 60))
const choices = computed(() => templates(today.value))
let noticeTimeout = 0
function notify(text: string) {
  message.value = text
  clearTimeout(noticeTimeout)
  noticeTimeout = window.setTimeout(() => message.value = '', 4000)
}
const ticker = window.setInterval(() => {
  const d = dayKey()
  if (today.value !== d) {
    if (date.value === today.value) date.value = d
    today.value = d
  }
  if (timer.value?.timer?.since) now.value = Date.now()
}, 1000)
onUnmounted(() => { clearInterval(ticker); clearTimeout(noticeTimeout) })

async function save(rows: Habit[]) {
  if (busy.value) return false
  busy.value = true
  try { return await p.save(rows) }
  finally { busy.value = false }
}
function update(h: Habit) {
  return save(p.items.map(item => item.id === h.id ? h : item))
}
function create(sample?: Habit) {
  draft.value = sample ?? { ...choices.value[2], title: '', icon: 7, color: colors[0], period: '全天', reminder: '' }
}
function assistant() {
  window.awh.request('assistant')
}
async function submit(h: Habit) {
  const old = p.items.find(item => item.id === h.id)
  if (old) {
    if (await update(revise(old, { ...h, logs: old.logs, timer: old.timer }, today.value))) draft.value = undefined
  } else if (await add(h)) draft.value = undefined
}
async function add(h: Habit) {
  if (!await save([...p.items, { ...h, id: crypto.randomUUID() }])) return false
  state.value = '进行中'
  search.value = ''
  changeTab('今日')
  if (h.from > today.value) date.value = h.from
  if (h.repeat === '指定日') {
    const start = weekday(date.value)
    date.value = offset(date.value, Math.min(...h.days.map(d => (d - start + 7) % 7)))
  }
  return true
}
async function createFromAssistant({ id, args }: AppCall & { id: string }) {
  try {
    const h = habitFromArgs(args)
    if (p.items.some(item => item.state === '进行中' && item.title === h.title && item.period === h.period))
      throw Error('该时段已有「' + h.title + '」，未重复创建。')
    if (!await add(h)) throw Error('保存失败，请稍后重试。')
    window.awh.request('assistant-result', { id, text: '已创建习惯「' + h.title + '」 · ' + frequency(h) + ' · ' + h.period })
  } catch (error) {
    window.awh.request('assistant-result', { id, error: (error as Error).message })
  }
}
function changeTab(name: string) {
  tab.value = name
  selected.value = ''
  if (name === '今日') {
    date.value = today.value
    period.value = '全部时段'
  }
}
function details(h: Habit, d = date.value) {
  date.value = d
  selected.value = h.id
  tab.value = '记录'
}
function start(h: Habit) {
  if (timer.value && timer.value.id !== h.id) return notify('请先结束「' + timer.value.title + '」计时')
  if (h.timer && h.timer.date !== today.value) return notify('请先保存上一次计时')
  now.value = Date.now()
  return update({ ...h, timer: {
    date: today.value, seconds: elapsed(h, now.value), since: h.timer?.since ? 0 : now.value,
  } })
}
function finish(h: Habit) {
  if (!h.timer) return
  const d = h.timer.date
  const value = elapsed(h, Date.now()) / 60
  const cleared = { ...h, timer: undefined }
  return update(value ? record(cleared, d, { time: d === today.value ? clock() : '23:59', value }) : cleared)
}
function action(h: Habit) {
  if (date.value !== today.value || complete(h, date.value)) return details(h)
  if (h.mode === '计时') return start(h)
  return update(record(h, today.value, { time: clock(), value: 1 }))
}
function current(h: Habit) {
  const value = total(h, date.value)
  return h.timer?.date === date.value ? minutes.value : amount(value)
}
const dragging = ref('')
function move(from: string, to: string) {
  if (!from || from === to) return
  const rows = [...p.items]
  const index = rows.findIndex(h => h.id === to)
  const [item] = rows.splice(rows.findIndex(h => h.id === from), 1)
  rows.splice(index, 0, item)
  return save(rows)
}

const menu = ref<HTMLElement>()
const targetId = ref('')
const target = computed(() => p.items.find(h => h.id === targetId.value))
async function more(e: MouseEvent, h: Habit) {
  targetId.value = h.id
  const panel = menu.value!
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  await nextTick()
  panel.style.left = Math.max(4, rect.right - 158) + 'px'
  panel.style.top = (rect.bottom + 210 < innerHeight ? rect.bottom + 5 : Math.max(4, rect.top - 210)) + 'px'
  panel.showPopover()
  panel.querySelector('button')?.focus()
}
function keyMenu(e: KeyboardEvent) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  e.preventDefault()
  const buttons = Array.from(menu.value!.querySelectorAll('button'))
  const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
  buttons[(i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus()
}
function setState(h: Habit, value: Habit['state']) {
  if (h.timer) return notify('请先结束计时')
  return update(revise(h, { state: value }, today.value))
}
const confirmation = ref<HTMLDialogElement>()
watch(remove, h => { if (h) confirmation.value?.showModal() }, { flush: 'post' })
async function erase() {
  if (await save(p.items.filter(h => h.id !== remove.value?.id))) remove.value = undefined
}
onUnmounted(window.awh.listen(({ type, payload }) => {
  if (type === 'assistant-tool' && payload.tool === createHabitTool) return createFromAssistant(payload)
  if (type === 'routine-reminder') notify(payload)
  if (type !== 'routine-open') return
  changeTab(payload.tab)
  const h = p.items.find(a => a.id === payload.id)
  if (h && tab.value === '记录') details(h, payload.date)
  if (h && payload.start && !h.timer?.since && day.value.includes(h)) start(h)
}))
</script>

<template>
  <main class="routine">
    <div class="top">
      <h1 class="r"><img src="./icon.png" width="36" alt="" />习惯打卡</h1>
      <GlassTrack class="track nav-tabs" aria-label="习惯页面">
        <button v-for="name in ['今日','记录','统计','管理']" :key="name" :aria-pressed="tab === name"
          @click="changeTab(name)">{{ name }}</button>
      </GlassTrack>
      <div class="r create-actions">
        <button class="btn" title="智能创建" aria-label="智能创建" @click="assistant"><I name="spark" :size="17" /><span>智能创建</span></button>
        <button class="btn primary" aria-label="新建习惯" @click="create()"><I name="plus" :size="17" /><span>新建习惯</span></button>
      </div>
    </div>
    <div :key="tab" class="content">
      <template v-if="tab === '今日' && !items.length">
        <section class="art welcome">
          <h2>从一个小习惯开始</h2>
          <p>选一个模板，或自己创建。</p>
          <div class="r">
            <button class="btn primary" @click="create()"><I name="plus" :size="16" />自定义习惯</button>
            <select aria-label="从模板添加" value="" @change="create(choices[+($event.target as HTMLSelectElement).value])">
              <option disabled value="">从模板添加</option>
              <option v-for="h in choices" :key="h.icon" :value="h.icon">{{ h.title }}</option>
            </select>
          </div>
        </section>
        <h2>常用模板</h2>
        <div class="templates">
          <button v-for="h in choices" :key="h.icon" class="panel r" @click="create(h)">
            <HabitIcon :icon="h.icon" :color="h.color" :size="60" />
            <span class="sp"><b>{{ h.title }}</b><small>{{ frequency(h) }} · {{ h.reminder || h.goal + ' ' + h.unit }}</small></span>
            <I name="right" :size="16" />
          </button>
        </div>
      </template>
      <div v-else-if="tab === '今日'" class="columns today">
        <section>
          <div class="r toolbar">
            <h2>{{ shortDate(date) }}</h2>星期{{ weekdays[weekday(date)] }}
            <div class="sp"></div>
            <button v-if="date !== today" class="blue" @click="date = today">今天</button>
            <DatePicker v-model="date" />
            <GlassTrack actions>
              <button title="上一周" @click="date = offset(date, -7)"><I name="left" /></button>
              <button title="下一周" @click="date = offset(date, 7)"><I name="right" /></button>
            </GlassTrack>
          </div>
          <GlassTrack class="track dates">
            <button v-for="(d, i) in week(date)" :key="d" :aria-pressed="date === d"
              :aria-current="d === today ? 'date' : undefined" @click="date = d">
              {{ weekdays[i] }}<b>{{ +d.slice(-2) }}</b>
            </button>
          </GlassTrack>
          <section v-for="(group, i) in groups" :key="i">
            <div class="r group-title">
              <button v-if="i" class="r" :aria-expanded="!folded" @click="folded = !folded">
                {{ group.name }}<span class="muted">{{ group.rows.length }}</span><I :name="folded ? 'right' : 'down'" :size="16" />
              </button>
              <template v-else>
                <div class="sp">{{ date > today ? '待开始' : group.name }} <span class="muted">{{ group.rows.length }}</span></div>
                <I name="filter" :size="16" />
                <select v-model="period" aria-label="筛选时段"><option v-for="v in ['全部时段', ...periods]" :key="v">{{ v }}</option></select>
              </template>
            </div>
            <p v-if="!i && !group.rows.length" class="empty">{{ groups[1].rows.length ? '已全部完成' : '没有安排习惯' }}</p>
            <template v-if="!i || !folded">
              <div v-for="h in group.rows" :key="h.id" class="r habit" :class="{ live: h.timer?.date === date }">
                <HabitArt :habit="h" />
                <button class="r sp" :title="h.title" @click="details(h)">
                  <HabitIcon :icon="h.icon" :color="h.color" />
                  <span class="sp"><b class="cut">{{ h.title }}</b>
                    <small v-if="h.mode === '打卡'">{{ h.logs[date]?.[0]?.time || h.reminder || h.period }}</small>
                    <small v-else>{{ current(h) }} / {{ rule(h, date)?.goal ?? h.goal }} {{ h.unit }}</small>
                    <small v-if="rule(h, date)?.repeat === '每周几次'">本周 {{ weeklyDone(h, date) }} / {{ rule(h, date)?.quota }} 次</small>
                  </span>
                  <progress v-if="!i && h.mode !== '打卡'" :style="{ '--fill': h.color }"
                    :value="current(h)" :max="rule(h, date)?.goal ?? h.goal" />
                </button>
                <button v-if="i || h.mode === '打卡'" class="tick" :class="{ checked: i }" :disabled="date > today || busy"
                  :aria-label="h.title + (i ? '查看记录' : '打卡')" @click="action(h)"><I v-if="i" name="check" :size="15" /></button>
                <button v-else class="quick glass-marker" :disabled="date > today || busy" @click="action(h)">
                  {{ date > today ? '待开始' : date < today ? '补记' : h.mode === '计数' ? '+ 1 ' + h.unit :
                    h.timer?.since ? 'Ⅱ 暂停' : current(h) || h.timer ? '▶ 继续' : '▶ 开始' }}
                </button>
                <button class="more" :aria-label="h.title + '更多'" @click="more($event, h)"><I name="more" /></button>
              </div>
            </template>
          </section>
        </section>
        <aside>
          <div class="art progress-card">
            <h2>{{ date === today ? '今日' : '当日' }}进度</h2>
            <b>{{ done.length }} / {{ day.length }}</b> 项
            <div class="r"><progress :value="percent" max="100" />{{ percent }}%</div>
          </div>
          <div v-if="timer?.timer" class="panel timer">
            <h2 class="r"><HabitIcon :icon="timer.icon" :color="timer.color" :size="34" /><span class="cut">{{ timer.title }}计时</span></h2>
            <small v-if="timer.timer.date !== today">{{ shortDate(timer.timer.date) }} · 已在午夜暂停</small>
            <div class="dial" :style="{ '--angle': Math.min(1, seconds / (timer.goal * 60)) * 360 + 'deg', '--color': timer.color }">
              <b>{{ String(minutes).padStart(2, '0') }}:{{ String(seconds % 60).padStart(2, '0') }}</b>
              <small>目标 {{ timer.goal }} 分钟</small>
            </div>
            <div class="r">
              <button v-if="timer.timer.date === today" class="btn" @click="start(timer)">{{ timer.timer.since ? '暂停' : '继续' }}</button>
              <button class="btn primary sp" @click="finish(timer)">结束并记录</button>
            </div>
          </div>
          <div v-else class="panel">
            <h2>{{ date === today ? '今日' : '当日' }}动态</h2>
            <p v-if="!events.length" class="empty">暂无记录</p>
            <button v-for="(e, i) in events" :key="i" class="r activity" @click="details(e.h)">
              <time>{{ e.time }}</time><b class="sp cut">{{ e.h.title }}</b>
              <span>{{ e.h.mode === '打卡' ? '完成' : amount(e.value) + ' ' + e.h.unit }}</span>
            </button>
          </div>
        </aside>
      </div>
      <Records v-else-if="tab === '记录'" v-model:date="date" v-model:selected="selected" :items="items"
        :today="today" :busy="busy" @update="update" />
      <Stats v-else-if="tab === '统计'" :items="items" :today="today" />
      <section v-else>
        <div class="r toolbar">
          <GlassTrack class="track">
            <button v-for="v in states" :key="v" :aria-pressed="v === state" @click="state = v">
              {{ v }} {{ items.filter(h => h.state === v).length }}
            </button>
          </GlassTrack>
          <div class="sp"></div>
          <input v-model="search" type="search" placeholder="搜索习惯" aria-label="搜索习惯" />
        </div>
        <div class="manage">
          <div class="line muted"><span>习惯</span><span>目标</span><span>重复</span><span>时段</span><span>提醒</span></div>
          <div v-for="h in active" :key="h.id" class="line" @dragover.prevent @drop.prevent="move(dragging, h.id)">
            <div class="r">
              <button draggable="true" class="grip" :aria-label="'移动' + h.title" @dragstart="dragging = h.id" @dragend="dragging = ''"
                @keydown.up.prevent="move(h.id, active[active.indexOf(h)-1]?.id ?? h.id)"
                @keydown.down.prevent="move(h.id, active[active.indexOf(h)+1]?.id ?? h.id)">⠿</button>
              <button class="r sp" :title="h.title" @click="draft = h"><HabitIcon :icon="h.icon" :color="h.color" /><b class="cut">{{ h.title }}</b></button>
            </div>
            <span>{{ h.mode === '打卡' ? '打卡' : h.goal + ' ' + h.unit }}</span>
            <span>{{ frequency(h) }}</span><span>{{ h.period }}</span><span>{{ h.reminder || '—' }}</span>
            <button class="more" :aria-label="h.title + '更多'" @click="more($event, h)"><I name="more" /></button>
          </div>
          <p v-if="!active.length" class="empty">暂无习惯</p>
        </div>
      </section>
    </div>
    <div ref="menu" popover class="menu-panel actions" @click="menu?.hidePopover()" @keydown="keyMenu">
      <template v-if="target">
        <button @click="details(target)"><I name="history" :size="16" />查看记录</button>
        <button @click="draft = target"><I name="edit" :size="16" />编辑习惯</button>
        <button @click="setState(target, target.state === '进行中' ? '已暂停' : '进行中')">
          <I :name="target.state === '进行中' ? 'clock' : 'refresh'" :size="16" />
          {{ target.state === '进行中' ? '暂停习惯' : '恢复习惯' }}</button>
        <button v-if="target.state !== '已归档'" @click="setState(target, '已归档')"><I name="folder" :size="16" />归档</button>
        <button class="danger" @click="remove = target"><I name="close" :size="16" />删除</button>
      </template>
    </div>
    <Editor v-if="draft" :draft="draft" :busy="busy" @save="submit" @close="draft = undefined" />
    <dialog v-if="remove" ref="confirmation" @cancel="remove = undefined">
      <h2>删除「{{ remove.title }}」？</h2>
      <p>该习惯和全部打卡记录将一并删除，无法恢复。</p>
      <footer class="r"><button class="btn" autofocus @click="remove = undefined">取消</button>
        <button class="btn danger" :disabled="busy" @click="erase">确认删除</button></footer>
    </dialog>
    <div v-if="message" class="toast" role="status">{{ message }}</div>
  </main>
</template>
