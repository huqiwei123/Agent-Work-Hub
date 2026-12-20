<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { offset, week, weekdays } from '../../packages/shared/model'
import { amount, clock, complete, record, rule, scheduled, shortDate, total, weekday, type Habit } from '../../packages/shared/routine'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import DateTimeField from '../../packages/ui/DateTimeField.vue'
import HabitArt from '../../packages/ui/HabitArt.vue'
import HabitIcon from '../../packages/ui/HabitIcon.vue'
import I from '../../packages/ui/Icon.vue'
import DatePicker from '../plan/DatePicker.vue'
import Stepper from './Stepper.vue'

const props = defineProps<{ items: Habit[]; today: string; busy: boolean }>()
const emit = defineEmits<{ update: [h: Habit] }>()
const date = defineModel<string>('date', { required: true })
const selected = defineModel<string>('selected', { required: true })
const weekDays = computed(() => week(date.value))
const h = computed(() => props.items.find(a => a.id === selected.value))
const goal = computed(() => h.value && (rule(h.value, date.value)?.goal ?? h.value.goal))
const rows = computed(() => h.value?.logs[date.value] ?? [])
const value = ref(1)
const note = ref('')
const time = ref('')
const index = ref(-1)
const deleting = ref(false)
function edit(i = -1) {
  index.value = i
  deleting.value = false
  const log = rows.value[i]
  note.value = log?.note ?? ''
  time.value = log?.time ?? clock()
  value.value = log?.value ?? Math.max(1, Math.ceil((goal.value ?? 1) - (h.value ? total(h.value, date.value) : 0)))
}
watch([h, date], () => edit(), { immediate: true })
function select(item: Habit, d: string) {
  selected.value = item.id
  date.value = d
}
function save() {
  if (!h.value || props.busy || date.value > props.today) return
  const entry = { value: value.value, time: time.value, note: note.value.trim() || undefined }
  emit('update', record(h.value, date.value, deleting.value ? undefined : entry, index.value < 0 ? rows.value.length : index.value))
}
function status(item: Habit, d: string) {
  if (d > props.today) return '未到'
  if (complete(item, d)) return '已完成'
  if (total(item, d)) return '未达标'
  return scheduled(item, d) ? '未打卡' : '休息'
}
</script>

<template>
  <div class="records" :class="{ columns: h }">
    <section>
      <div class="r toolbar">
        <DatePicker v-model="date" /><div class="sp"></div>
        <GlassTrack actions>
          <button title="上一周" @click="date = offset(date, -7)"><I name="left" /></button>
          <button title="下一周" @click="date = offset(date, 7)"><I name="right" /></button>
        </GlassTrack>
        <button class="btn" @click="date = today">本周</button>
      </div>
      <div class="matrix">
        <div class="cells labels">
          <b>习惯</b>
          <GlassTrack class="track">
            <button v-for="(d, i) in weekDays" :key="d" :aria-pressed="date === d" @click="date = d">
              {{ weekdays[i] }}<b>{{ +d.slice(-2) }}</b>
            </button>
          </GlassTrack>
        </div>
        <div v-for="item in items" :key="item.id" class="cells" :class="{ chosen: selected === item.id }">
          <button class="r" :title="item.title" @click="select(item, date)">
            <HabitIcon :icon="item.icon" :color="item.color" :size="37" /><b class="cut">{{ item.title }}</b>
          </button>
          <button v-for="d in weekDays" :key="d" class="cell" :aria-pressed="selected === item.id && date === d"
            :aria-label="item.title + ' ' + d + ' ' + status(item, d)" @click="select(item, d)">
            <span v-if="d > today">—</span>
            <span v-else-if="complete(item, d)" class="tick checked"><I name="check" :size="15" /></span>
            <span v-else-if="total(item, d)" class="ring"
              :style="{ '--progress': total(item, d) / (rule(item, d)?.goal ?? item.goal) * 100 + '%' }" />
            <span v-else-if="scheduled(item, d)" class="tick" />
            <span v-else>·</span>
          </button>
        </div>
      </div>
      <div v-if="items.length" class="r legend">
        <span class="tick checked"><I name="check" :size="12" /></span>已完成<span class="ring" />未达标
        <span class="tick" />未打卡 <span>—</span>未到 <span>·</span>休息
      </div>
      <p v-else class="empty">还没有打卡记录</p>
    </section>
    <aside v-if="h" class="panel detail">
      <div class="r">
        <h2 class="sp">{{ shortDate(date) }}　星期{{ weekdays[weekday(date)] }}</h2>
        <button aria-label="关闭详情" @click="selected = ''"><I name="close" /></button>
      </div>
      <div class="r summary">
        <HabitArt :habit="h" />
        <HabitIcon :icon="h.icon" :color="h.color" :size="62" />
        <div class="sp">
          <h2 class="cut">{{ h.title }}</h2>
          {{ h.mode === '打卡' ? status(h, date) : amount(total(h, date)) + ' / ' + goal + ' ' + h.unit }}
          <progress :value="total(h, date)" :max="goal" :style="{ '--fill': h.color }" />
        </div>
      </div>
      <h3>当日记录</h3>
      <button v-for="(entry, i) in rows" :key="i" class="log" :aria-pressed="index === i" @click="edit(i)">
        <span class="r"><I name="clock" :size="16" />{{ entry.time }}<span class="sp"></span>
          {{ amount(entry.value) }} {{ h.unit }} <I name="edit" :size="16" /></span>
        <small v-if="entry.note">{{ entry.note }}</small>
      </button>
      <p v-if="!rows.length" class="muted">{{ status(h, date) }}</p>
      <form v-if="date <= today && (index >= 0 || (scheduled(h, date) && (h.mode !== '打卡' || !rows.length)))"
        @submit.prevent="save">
        <h3>{{ index >= 0 ? '编辑记录' : date === today ? '添加记录' : '补记' + (h.mode === '计时' ? '时长' : '') }}</h3>
        <template v-if="!deleting">
          <Stepper v-if="h.mode !== '打卡'" v-model="value" label="记录数量" :unit="h.unit" :fraction="h.mode === '计时'" />
          <DateTimeField v-model="time" type="time" label="时间" required />
          <textarea v-model="note" placeholder="添加备注" aria-label="备注" maxlength="500" />
        </template>
        <p v-else>删除这条记录后无法恢复。</p>
        <div class="r">
          <button v-if="index >= 0 && !deleting" class="danger" type="button" @click="deleting = true">删除</button>
          <button v-if="index >= 0" type="button" @click="edit()">取消</button>
          <button class="btn primary sp" :disabled="busy">{{ deleting ? '确认删除' : index >= 0 ? '保存修改' : date === today ? '确认记录' : '确认补记' }}</button>
        </div>
      </form>
    </aside>
  </div>
</template>

<style scoped>
.toolbar :deep(.trigger) { font-size: 21px; font-weight: 650; }
.matrix { overflow-x: auto; }
.cells { display: grid; grid-template-columns: 26% repeat(7, 1fr); min-width: 380px; align-items: center; min-height: 62px; border-bottom: 1px solid var(--border); }
.labels { padding-block: 6px; }
.labels .track { grid-column: 2/-1; }
.labels b { display: block; }
.cells .r { gap: 4px; min-width: 0; }
.chosen, .cell:hover, .log[aria-pressed=true] { background: var(--wash); border-radius: 10px; }
.cell { height: 42px; display: grid; place-items: center; color: var(--muted); }
.cell[aria-pressed=true] { outline: 1.5px solid var(--blue); outline-offset: -2px; border-radius: 9px; }
.legend { margin: 22px 0; flex-wrap: wrap; color: var(--muted); font-size: 13px; }
.legend > span { margin-left: 7px; width: 16px; height: 16px; }
.ring { width: 22px; height: 22px; border-radius: 50%; background: conic-gradient(var(--blue) var(--progress,45%),var(--border) 0); mask: radial-gradient(circle,transparent 46%,black 49%); }
.summary { margin: 17px 0; padding-bottom: 16px; border-bottom: 1px solid var(--border); }
.detail { display: block; }
.log { display: block; width: 100%; padding: 10px 5px; overflow-wrap: anywhere; border-bottom: 1px solid var(--border); }
form { display: grid; gap: 12px; margin-top: 18px; }
textarea { width: 100%; resize: vertical; }
.wheel-field { display: flex; justify-content: space-between; align-items: center; }
@media (max-width: 790px) { .records.columns { grid-template-columns: 1fr; } .detail { grid-row: 1; } }
</style>
