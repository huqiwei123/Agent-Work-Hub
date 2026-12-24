<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { weekdays, type AppCall } from '../../packages/shared/model'
import { frequency, habitScene, periods, repeats, scenes } from '../../packages/shared/routine'
import { habitArgs, habitFromArgs } from '../../packages/shared/routineDraft'
import DateTimeField from '../../packages/ui/DateTimeField.vue'
import HabitIcon from '../../packages/ui/HabitIcon.vue'
import HabitArt from '../../packages/ui/HabitArt.vue'

defineProps<{ busy: boolean }>()
const args = defineModel<AppCall['args']>('args', { required: true })
const emit = defineEmits<{ confirm: []; cancel: [] }>()
const h = ref(habitFromArgs(args.value, 'confirmed'))
watch(() => h.value.title, title => {
  h.value.sceneManual = false
  h.value.scene = habitScene({ title, icon: h.value.icon })
})
const editing = ref(false)
const card = ref<HTMLElement>()
const draft = computed(() => habitArgs(h.value))
const error = computed(() => {
  try {
    habitFromArgs(draft.value)
    return ''
  } catch (e) {
    return (e as Error).message
  }
})
watch(draft, value => { if (!error.value) args.value = value })
function modeChanged() {
  h.value.goal = h.value.mode === '计时' ? 20 : 1
  h.value.unit = h.value.mode === '计时' ? '分钟' : '次'
}
async function toggleEdit() {
  editing.value = !editing.value
  await nextTick()
  card.value?.scrollIntoView({ block: 'nearest' })
}
</script>

<template>
  <section ref="card" class="chatcard habit-proposal" aria-label="新习惯草稿">
    <div class="cover r">
      <HabitArt :habit="h" />
      <HabitIcon :icon="h.icon" :color="h.color" :size="44" />
      <strong>{{ h.title }}</strong>
    </div>
    <fieldset v-if="editing" :disabled="busy">
      <label class="wide">习惯名称<input v-model="h.title" maxlength="40" /></label>
      <label>记录方式<select v-model="h.mode" @change="modeChanged">
        <option>打卡</option><option>计数</option><option>计时</option>
      </select></label>
      <label>时段<select v-model="h.period"><option v-for="p in periods" :key="p">{{ p }}</option></select></label>
      <label v-if="h.mode !== '打卡'">每日目标{{ h.mode === '计时' ? '（分钟）' : '' }}
        <input v-model.number="h.goal" type="number" min="1" :max="h.mode === '计时' ? 1440 : 99999" />
      </label>
      <label v-if="h.mode === '计数'">单位<input v-model="h.unit" maxlength="6" /></label>
      <label>重复<select v-model="h.repeat"><option v-for="r in repeats" :key="r">{{ r }}</option></select></label>
      <label v-if="h.repeat === '每N天'">间隔天数<input v-model.number="h.intervalDays" type="number" min="1" step="1" /></label>
      <label v-if="h.repeat === '每周几次'">每周次数<input v-model.number="h.quota" type="number" min="1" max="7" /></label>
      <div v-if="h.repeat === '指定日'" class="wide days">
        <label v-for="(d,i) in weekdays" :key="d"><input v-model="h.days" type="checkbox" :value="i" />{{ d }}</label>
      </div>
      <DateTimeField v-model="h.from" type="date" class="wide" label="开始日期" required />
      <DateTimeField v-model="h.reminder" type="time" label="应用内提醒" />
      <label>插画背景<select v-model="h.scene" @change="h.sceneManual = true"><option v-for="s in scenes" :key="s">{{ s }}</option></select></label>
      <label>图标<input v-model.trim="h.icon" maxlength="24" /></label>
      <label>主色<input v-model="h.color" type="color" /></label>
    </fieldset>
    <dl v-else>
      <dt>记录</dt><dd>{{ h.mode }}{{ h.mode === '打卡' ? '' : ' · ' + h.goal + ' ' + h.unit }}</dd>
      <dt>重复</dt><dd>{{ frequency(h) }} · {{ h.period }}</dd>
      <dt>开始</dt><dd>{{ h.from }}</dd>
      <dt>提醒</dt><dd>{{ h.reminder ? h.reminder + ' · 应用内' : '关闭' }}</dd>
    </dl>
    <div v-if="error" role="alert">{{ error }}</div>
    <div class="actions">
      <button class="btn" :disabled="busy" @click="emit('cancel')">取消</button>
      <button class="btn" :disabled="busy || !!error" @click="toggleEdit">{{ editing ? '预览' : '修改' }}</button>
      <button class="btn primary" :disabled="busy || !!error" @click="emit('confirm')">确认创建</button>
    </div>
  </section>
</template>

<style scoped>
.habit-proposal {
  padding: 12px;
  font-size: 13px;
  line-height: 1.45;
  min-width: 0;
  background: var(--paper);
  border-color: var(--border);
}
.cover {
  position: relative;
  isolation: isolate;
  gap: 11px;
  min-height: 86px;
  margin: -12px -12px 12px;
  padding: 12px 21% 12px 13px;
  border-radius: 13px 13px 0 0;
  font-size: 16px;
  overflow-wrap: anywhere;
}
.cover .habit-art { opacity: .87; mask: linear-gradient(100deg, #0003 28%, black 80%); }
dl { display: grid; grid-template-columns: auto 1fr; gap: 7px 18px; margin: 0; }
dt { color: var(--muted); }
dd { margin: 0; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
fieldset { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; min-width: 0; border: 0; margin: 0; padding: 0; }
.wide { grid-column: span 2; }
.days { display: flex; justify-content: space-between; }
.days label {
  display: grid; place-items: center; position: relative; width: min(12%, 30px); aspect-ratio: 1;
  border-radius: 50%; background: var(--tint);
}
.days label:has(:checked) { background: var(--blue); color: white; }
.days label:has(:focus-visible) { outline: 2px solid var(--blue); }
.days input { position: absolute; inset: 0; margin: 0; opacity: 0; cursor: pointer; }
fieldset :is(input:not([type=checkbox]),select), .wheel-field :deep(input) {
  margin-top: 3px; padding: 5px 6px; width: 100%; height: 34px;
  color: inherit; background-color: var(--paper); border: 1px solid var(--border); border-radius: 8px;
}
.wheel-field :deep(input) { padding-right: 26px; }
[role=alert] { margin-top: 9px; color: light-dark(#be3428,#ffb3a9); }
.actions { display: flex; justify-content: end; flex-wrap: wrap; gap: 6px; margin-top: 12px; padding-top: 11px; border-top: 1px solid var(--border); }
.actions .btn { width: auto; margin: 0; padding: 0 10px; }
</style>
