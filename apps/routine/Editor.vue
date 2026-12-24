<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { colors, habitScene, intervalDelay, periods, repeats, revise, scenes, shortDate, templates, type Habit } from '../../packages/shared/routine'
import { dayKey, offset, weekdays } from '../../packages/shared/model'
import DateTimeField from '../../packages/ui/DateTimeField.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import HabitIcon from '../../packages/ui/HabitIcon.vue'
import I from '../../packages/ui/Icon.vue'
import Stepper from './Stepper.vue'

const props = defineProps<{ draft: Habit; busy: boolean }>()
const emit = defineEmits<{ save: [h: Habit]; close: [] }>()
const h = ref<Habit>({ ...props.draft, scene: habitScene(props.draft), days: [...props.draft.days] })
h.value.intervalDays ??= 2
watch(() => h.value.title, title => {
  h.value.sceneManual = false
  h.value.scene = habitScene({ title, icon: h.value.icon })
})
const locked = computed(() => !!h.value.timer || Object.keys(h.value.logs).length > 0)
const modal = ref<HTMLDialogElement>()
const icons = ref<HTMLElement>()
const invalidInterval = computed(() => !Number.isSafeInteger(h.value.intervalDays) || h.value.intervalDays < 1)
const invalid = computed(() => !h.value.title.trim() || (h.value.mode === '计数' && !h.value.unit.trim()) ||
  (h.value.repeat === '每N天' && invalidInterval.value) ||
  (h.value.repeat === '指定日' && !h.value.days.length))
const upcoming = computed(() => {
  const today = dayKey()
  const item = h.value.id ? revise(props.draft, h.value, today) : h.value
  const start = item.from > today ? item.from : today
  const delay = intervalDelay(item, start)
  return [0, 1, 2].map(i => offset(start, delay + i * item.intervalDays))
    .filter(d => d.length === 10).map(d => d.slice(0, 4) === today.slice(0, 4) ? shortDate(d) : d).join('、')
})
onMounted(() => modal.value!.showModal())
function mode(value: Habit['mode']) {
  h.value.mode = value
  h.value.goal = value === '计时' ? 20 : 1
  h.value.unit = value === '计时' ? '分钟' : '次'
}
function submit() {
  if (invalid.value || props.busy) return
  emit('save', { ...h.value, title: h.value.title.trim(), unit: h.value.unit.trim(), days: h.value.days.sort() })
}
</script>

<template>
  <dialog ref="modal" aria-labelledby="editor-title" @cancel.prevent="emit('close')">
    <form @submit.prevent="submit">
      <div class="r">
        <h2 id="editor-title" class="sp">{{ h.id ? '编辑习惯' : '新建习惯' }}</h2>
        <select v-if="!h.id" aria-label="从模板添加" value="" @change="h = templates(dayKey())[+($event.target as HTMLSelectElement).value]">
          <option disabled value="">从模板添加</option>
          <option v-for="(sample,i) in templates(dayKey())" :key="i" :value="i">{{ sample.title }}</option>
        </select>
        <button type="button" aria-label="关闭" @click="emit('close')"><I name="close" /></button>
      </div>
      <div class="r identity">
        <button type="button" popovertarget="habit-icons" aria-label="选择图标" class="glass-marker">
          <HabitIcon :icon="h.icon" :color="h.color" :size="72" /><I name="down" :size="14" />
        </button>
        <div ref="icons" popover id="habit-icons" class="menu-panel">
          <button v-for="i in 9" :key="i" type="button" :aria-label="'图标 ' + i" @click="h.icon = i - 1; icons?.hidePopover()">
            <HabitIcon :icon="i - 1" />
          </button>
        </div>
        <div class="sp">
          <input v-model="h.title" aria-label="习惯名称" autofocus placeholder="习惯名称" required maxlength="40" />
          <div class="r swatches">
            <button v-for="(color, i) in colors.includes(draft.color) ? colors : [...colors, draft.color]" :key="color" type="button" :aria-label="i === colors.length ? '原色' : '蓝紫粉橙绿黄'[i] + '色'"
              :aria-pressed="color === h.color" :style="{ background: color }" @click="h.color = color">
              <I v-if="color === h.color" name="check" :size="16" />
            </button>
          </div>
        </div>
      </div>
      <label class="field">插画背景<select v-model="h.scene" @change="h.sceneManual = true">
        <option v-for="scene in scenes" :key="scene">{{ scene }}</option>
      </select></label>
      <div class="field">
        <span>记录方式</span>
        <GlassTrack class="track">
          <button v-for="m in (['打卡','计数','计时'] as const)" :key="m" type="button" :disabled="locked && m !== h.mode"
            :aria-pressed="m === h.mode" @click="m !== h.mode && mode(m)">{{ m }}</button>
        </GlassTrack>
      </div>
      <div v-if="h.mode !== '打卡'" class="field">
        <span>每日目标</span>
        <div class="r">
          <Stepper v-model="h.goal" label="每日目标" :unit="h.mode === '计时' ? '分钟' : ''" :max="h.mode === '计时' ? 1440 : 99999" />
          <input v-if="h.mode === '计数'" v-model="h.unit" aria-label="单位" class="unit" :disabled="locked" maxlength="6" required />
        </div>
      </div>
      <div class="field">
        <span>重复</span>
        <GlassTrack class="track">
          <button v-for="r in repeats" :key="r" type="button"
            :aria-pressed="r === h.repeat" @click="h.repeat = r">{{ r }}</button>
        </GlassTrack>
        <div v-if="h.repeat === '指定日'" class="r days">
          <label v-for="(d, i) in weekdays" :key="d">
            <input v-model="h.days" type="checkbox" :value="i" />{{ d }}
          </label>
        </div>
        <Stepper v-if="h.repeat === '每周几次'" v-model="h.quota" :max="7" label="每周次数" unit="次" />
        <div v-if="h.repeat === '每N天'">
          <Stepper v-model="h.intervalDays" label="间隔天数" unit="天" />
          <small aria-live="polite">{{ invalidInterval ? '请输入正整数' : '执行日期 ' + upcoming }}</small>
        </div>
      </div>
      <label class="field">时段<select v-model="h.period"><option v-for="p in periods" :key="p">{{ p }}</option></select></label>
      <DateTimeField v-if="!h.id" v-model="h.from" type="date" required class="field" label="开始日期" />
      <div class="field">
        <span>应用内提醒</span>
        <div class="r">
          <button type="button" role="switch" aria-label="应用内提醒" :aria-checked="!!h.reminder"
            @click="h.reminder = h.reminder ? '' : '20:30'" />
          <DateTimeField v-if="h.reminder" v-model="h.reminder" type="time" required label="提醒时间" />
        </div>
      </div>
      <footer class="r">
        <button class="btn" type="button" @click="emit('close')">取消</button>
        <button class="btn primary" :disabled="busy || invalid">{{ h.id ? '保存修改' : '创建习惯' }}</button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped>
dialog { width: min(540px, 96vw); }
.identity { margin: 17px 0; }
.identity .glass-marker { padding: 4px 9px; --glass-radius: 14px; border-radius: var(--glass-radius); anchor-name: --habit-icons; }
#habit-icons:popover-open { display: grid; grid-template-columns: repeat(3, 1fr); position-anchor: --habit-icons; position-area: bottom; inset: auto; margin: 6px; }
.identity input { width: 100%; font-weight: 600; font-size: 16px; }
.swatches { margin-top: 12px; }
.swatches button { display: grid; place-items: center; width: 23px; aspect-ratio: 1; border-radius: 50%; color: white; box-shadow: inset 0 2px 4px #ffffff80; }
.field { display: grid; grid-template-columns: 24% minmax(0, 1fr); gap: 10px; align-items: center; border-top: 1px solid var(--border); padding: 9px 0; }
.field > :nth-child(3), .days { grid-column: 2; }
.unit { width: 78px; }
.days { justify-content: space-between; gap: 2px; }
.days label { position: relative; display: grid; place-items: center; width: 29px; height: 29px; border-radius: 50%; background: var(--wash); }
.days label:has(:checked) { background: #3079f7; color: white; }
.days label:has(:focus-visible) { outline: 2px solid var(--blue); }
.days input { position: absolute; margin: 0; opacity: 0; inset: 0; cursor: pointer; }
[role=switch] { flex: none; background: #969eaf; width: 43px; border-radius: 20px; padding: 3px; }
[role=switch]::after { content: ''; display: block; width: 20px; height: 20px; background: white; box-shadow: 0 1px 4px #13375247; border-radius: 50%; }
[role=switch][aria-checked=true] { background: linear-gradient(#4c9aff,#1063f5); }
[role=switch][aria-checked=true]::after { margin-left: auto; }
.field .wheel-field { display: flex; align-items: center; gap: 9px; white-space: nowrap; }
@media (max-width: 440px) { .field .wheel-field :deep(label) { display: none; } }
</style>
