<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { ChevronLeft, ChevronRight, Copy, Dumbbell, Plus } from 'lucide-vue-next'
import { dayKey, offset, week, weekdays } from '../../packages/shared/model'
import { confirmAction, notify } from '../../packages/sdk/desk'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { addToDay, copyPrevious, move, type Fitness, type Training } from './fitness'
import Library from './Library.vue'
import Detail from './Detail.vue'
import Preview from './Preview.vue'

const { data } = defineProps<{ data: Fitness }>()
const date = defineModel<string>({ required: true })
const days = computed(() => week(date.value))
const entries = computed(() => new Map([...data.entries.action, ...data.entries.stretch].map(item => [item.id, item])))
const picker = ref(!data.plans[date.value]?.length && window.innerWidth > 960)
const current = ref<Training | undefined>(window.innerWidth > 960 ? data.plans[date.value]?.[0] : undefined)
const dragging = ref<Training>()
const target = ref<Training>()
const weekLabel = computed(() => {
  const first = new Date(days.value[0] + 'T12:00:00')
  const last = new Date(days.value[6] + 'T12:00:00')
  const year = first.getFullYear() !== last.getFullYear()
  return first.toLocaleDateString('zh-CN', { dateStyle: 'long' }) + ' – ' +
    last.toLocaleDateString('zh-CN', { year: year ? 'numeric' : undefined, month: 'long', day: 'numeric' })
})

function select(day: string, item?: Training, add = false) {
  date.value = day
  current.value = item
  picker.value = add
}

async function jump(day: string) {
  select(day, window.innerWidth > 960 ? data.plans[day]?.[0] : undefined)
  await nextTick()
  document.querySelector('.day.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

function add(ids: string[]) {
  addToDay(data, date.value, ids)
  select(date.value, data.plans[date.value].find(t => t.id === ids[0]))
}

async function remove() {
  const item = current.value!
  if (!await confirmAction('从当天计划移除「' + entries.value.get(item.id)?.name + '」？', '', '移除')) return
  const list = data.plans[date.value]
  list.splice(list.indexOf(item), 1)
  if (!list.length) delete data.plans[date.value]
  select(date.value, list[0])
}

async function copy() {
  if (!days.value.some(d => data.plans[offset(d, -7)]?.length)) return notify('上周没有可复制的计划', true)
  const count = days.value.reduce((n, d) => n + (data.plans[d]?.length ?? 0), 0)
  if (count && !await confirmAction('覆盖本周计划？', '将用上周计划替换本周已有的 ' + count + ' 个动作和训练组。', '复制并覆盖')) return
  copyPrevious(data, days.value)
  select(date.value, data.plans[date.value]?.[0])
  notify('已复制上周计划')
}

function dragOver(event: DragEvent, day: string, item: Training) {
  if (!dragging.value || !data.plans[day].includes(dragging.value)) return
  event.preventDefault()
  target.value = item
}
</script>

<template>
  <div class="split plan">
    <section class="desk-stage">
      <header class="line week-bar wrap">
        <div class="grow"><h2>本周计划</h2><small class="num">{{ weekLabel }}</small></div>
        <button class="action" @click="copy"><Copy />复制上周</button>
        <GlassTrack actions class="toggle-set">
          <button class="icon-btn" aria-label="上一周" @click="jump(offset(days[0], -7))"><ChevronLeft /></button>
          <button @click="jump(dayKey())">今天</button>
          <button class="icon-btn" aria-label="下一周" @click="jump(offset(days[0], 7))"><ChevronRight /></button>
        </GlassTrack>
      </header>
      <div class="scroll grow board-scroll">
        <div class="board">
          <section v-for="(day, i) in days" :key="day" class="day" :class="{ selected: day === date }"
            @click="select(day, data.plans[day]?.[0], !data.plans[day]?.length)">
            <button class="day-title" :aria-pressed="day === date">
              <strong>周{{ weekdays[i] }}</strong><time :datetime="day">{{ Number(day.slice(5, 7)) }}/{{ Number(day.slice(8)) }}</time>
            </button>
            <div v-if="!data.plans[day]?.length" class="rest"><Dumbbell />休息日</div>
            <button v-for="item in data.plans[day]" :key="item.id" class="workout" draggable="true"
              :class="{ over: target === item && dragging !== item }" :aria-pressed="current === item"
              @dragstart="dragging = item" @dragover="dragOver($event, day, item)"
              @drop.prevent="dragging && move(data.plans[day], dragging, item)" @dragend="dragging = target = undefined"
              @click.stop="select(day, item)">
              <Preview :item="entries.get(item.id)!" />
              <strong>{{ entries.get(item.id)?.name }}</strong>
              <small>{{ item.sets.length }}组<template v-if="item.sets.length"> · {{ item.sets[0].reps }}次</template>
                <template v-if="item.sets[0]?.weight"> · {{ item.sets[0].weight }}kg</template>
              </small>
            </button>
            <button class="add" @click.stop="select(day, undefined, true)"><Plus />添加动作</button>
          </section>
        </div>
      </div>
    </section>
    <Library v-if="picker" :key="date" :data :date kind="action" @add="add" @close="picker = false" />
    <Detail v-else-if="current" :key="current.id" :training="current" :item="entries.get(current.id)!"
      @remove="remove" @close="current = undefined" />
    <aside v-else class="panel idle">
      <div class="blank-slate">
        <Dumbbell /><h3>选择当天的动作</h3>
        <button class="action solid" @click="picker = true"><Plus />添加动作</button>
      </div>
    </aside>
  </div>
</template>
