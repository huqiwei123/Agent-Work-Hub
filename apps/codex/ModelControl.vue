<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Check, ChevronLeft, ChevronRight, Infinity as Forever, RotateCcw, Zap } from 'lucide-vue-next'
import type { Model } from '../../packages/shared/codex'

const props = defineProps<{ models: Model[]; choice?: Model }>()
const menu = defineModel<string>('menu', { required: true })
const model = defineModel<string>('model', { required: true })
const effort = defineModel<string>('effort', { required: true })
const fast = defineModel<boolean>('fast', { required: true })
const labels: Record<string, string> = {
  none: '无', minimal: '最低', low: '低', medium: '中', high: '高', xhigh: '极高', max: '最高', ultra: '超高', persistent: '持续工作',
}
function name(id?: string) {
  return id?.replace(/^gpt-/i, 'GPT-').replace(/-(astra|luna|terra|sol)$/i, (_, suffix: string) =>
    ' ' + suffix[0].toUpperCase() + suffix.slice(1).toLowerCase()) || '默认模型'
}
const selected = computed(() => name(model.value || props.choice?.name))
const options = computed(() => props.choice?.efforts ?? [])
const standard = computed(() => options.value.filter(e => !['max', 'ultra', 'persistent'].includes(e)))
const extra = computed(() => options.value.filter(e => ['max', 'ultra'].includes(e)))
const active = computed(() => effort.value || props.choice?.defaultEffort || '')
const level = computed(() => labels[active.value] || active.value)
const index = computed(() => standard.value.includes(active.value) ? standard.value.indexOf(active.value) :
  Math.max(0, standard.value.length - 1))
const tab = ref<'levels' | 'models'>('levels')
const previous = ref('')
watch(menu, () => { tab.value = 'levels' })
function choose(id: string) {
  model.value = id
  fast.value = false
  effort.value = previous.value = ''
  tab.value = 'levels'
}
function reset() {
  effort.value = previous.value = ''
  fast.value = false
}
function persistent() {
  if (active.value === 'persistent') effort.value = previous.value
  else {
    previous.value = effort.value
    effort.value = 'persistent'
  }
}
</script>

<template>
  <div class="tuning" @click.stop>
    <button class="model-trigger" :class="{ open: menu === 'model' }" title="选择模型和思考强度"
      :aria-expanded="menu === 'model'" @click="menu = menu === 'model' ? '' : 'model'">
      <Zap v-if="fast" class="fast" /><span>{{ selected }}</span><span class="level">{{ level }}</span>
    </button>
    <div v-if="menu === 'model'" class="tuning-pop" role="group" aria-label="模型和思考强度">
      <template v-if="tab === 'levels'">
        <div class="tuning-head">
          <button class="speed" :disabled="!choice?.fast" :class="{ fast }" :aria-pressed="fast"
            :title="!choice?.fast ? '当前模型不支持快速模式' : fast ? '关闭快速模式' : '开启快速模式，用量增加'"
            @click="fast = !fast"><Zap :fill="fast ? 'currentColor' : 'none'" /></button>
          <div>
            <strong>{{ level || '默认' }}</strong>
            <button class="models-link" title="选择模型" @click="tab = 'models'">{{ selected }}<ChevronRight /></button>
          </div>
          <button title="重置思考强度和速度" @click="reset"><RotateCcw /></button>
        </div>
        <div v-if="standard.length" class="slider-line">
          <div class="slider" :style="{ '--part': index / Math.max(1, standard.length - 1) }">
            <div class="track"><div class="fill" />
              <i v-for="(option, n) in standard" :key="option" :style="{ left: 100 * n / Math.max(1, standard.length-1) + '%' }" />
              <div class="thumb" />
            </div>
            <input type="range" aria-label="思考强度" :aria-valuetext="level" :min="0" :max="standard.length - 1"
              step="1" :value="index" @input="effort = standard[Number(($event.target as HTMLInputElement).value)]"
              @click="effort = standard[Number(($event.target as HTMLInputElement).value)]">
          </div>
          <button v-if="options.includes('persistent')" class="infinity" title="持续工作"
            :aria-pressed="active === 'persistent'" @click="persistent"><Forever /></button>
        </div>
      </template>
      <template v-else>
        <button class="model-row" @click="tab = 'levels'"><ChevronLeft />模型</button>
        <div class="model-list">
          <button v-for="m in models" :key="m.id" class="model-row" @click="choose(m.id)">
            {{ name(m.name) }}<Check v-if="m.id === choice?.id" />
          </button>
          <button class="model-row" @click="choose('')">跟随本机设置</button>
          <template v-if="extra.length">
            <div class="fine">更多思考强度</div>
            <button v-for="e in extra" :key="e" class="model-row" @click="effort = e; tab = 'levels'">
              {{ labels[e] }}<Check v-if="e === active" />
            </button>
          </template>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.tuning { position:relative; min-width:0; font-size:13px }
.tuning button { color:var(--sub); min-height:0; gap:4px; font-weight:500; line-height:1.4 }
.tuning .model-trigger { border-radius:22px; height:28px; padding:0 9px; color:var(--ink); max-width:100%; gap:3px }
.model-trigger span:first-of-type { overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.tuning .model-trigger.open,.tuning .model-trigger:hover { background:var(--selected-pill) }
.tuning .fast { color:#e6ad45 }
.level { color:var(--dim) }
.tuning-pop { position:absolute; bottom:calc(100% + 7px); right:0; width:254px; padding:9px 11px;
  border:1px solid #7e848d24; border-radius:16px; box-shadow:0 6px 15px #0001; background:var(--menu); z-index:20 }
.tuning-head { height:39px; display:flex; align-items:flex-start; justify-content:space-between; text-align:center }
.tuning-head strong { font-size:14px; font-weight:600; line-height:21px; color:var(--heading) }
.tuning-head button { padding:4px; color:var(--dim) }
.tuning-head button svg { width:15px; height:15px }
.tuning-head .speed { margin-left:-7px }
.tuning-head button:last-child { margin-right:-3px }
.tuning .models-link { display:flex; font-size:12px; padding:0; gap:1px; color:var(--sub); margin:0 auto }
.tuning .models-link svg { width:10px; height:10px }
.slider-line { display:flex; align-items:center; height:28px; gap:7px; margin-top:9px }
.slider { flex:1; position:relative; height:24px; background:var(--selected-pill); border-radius:20px }
.track { position:absolute; inset:0 12px }
.fill { position:absolute; left:-12px; width:calc(var(--part)*100% + 24px); height:100%; background:#58a6ff; border-radius:20px }
.track i { position:absolute; top:10px; width:4px; height:4px; border-radius:50%; transform:translateX(-50%); background:#ffffff60 }
.thumb { position:absolute; background:white; width:28px; height:28px; border-radius:50%; top:-2px; left:calc(var(--part)*100%); transform:translateX(-50%); box-shadow:0 1px 3px #0001 }
.slider input { position:absolute; inset:-2px; width:calc(100% + 4px); height:28px; opacity:0; cursor:pointer; appearance:none; margin:0 }
.slider input::-webkit-slider-thumb { width:28px; height:28px; appearance:none }
.slider:focus-within { outline:1px solid #58a6ff55; outline-offset:3px }
.tuning .infinity { width:28px; height:28px; border-radius:50%; background:white; border:1px solid #0001; color:#62656b; padding:0 }
.tuning .infinity[aria-pressed=true] { background:#58a6ff; color:white }
.tuning .infinity svg { width:17px; height:17px }
.model-list { max-height:min(300px,40vh); overflow:auto }
.tuning .model-row { height:31px; padding:0 8px; width:100%; justify-content:start; color:var(--ink) }
.model-list .model-row svg { margin-left:auto }
.fine { padding:6px 8px; border-top:1px solid var(--line); font-size:12px; color:var(--dim) }
@container (max-width:570px) { .tuning-pop { right:-49px; width:min(254px,calc(100cqw - 58px)) } }
</style>
