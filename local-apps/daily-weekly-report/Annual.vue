<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import I from '../../packages/ui/Icon.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import Landscape from './Landscape.vue'
import { annual, type Entry } from './report'

const props = defineProps<{ entries: Entry[]; years: string[] }>()
const year = defineModel<string>({ required: true })
defineEmits<{ open: [date: string] }>()
const month = ref(0)
const project = ref('')
const total = computed(() => annual(props.entries, year.value))
const projects = computed(() => [...new Set(total.value.rows.map(r => r.project).filter(Boolean))])
const highlights = computed(() => total.value.rows.filter(r => r.star).length)
const onlyStars = ref(!!highlights.value)
const matches = computed(() => total.value.rows.filter(r =>
  (!month.value || Number(r.date.slice(5, 7)) === month.value) &&
  (!project.value || project.value === r.project)))
const stars = computed(() => matches.value.filter(r => r.star))
const visible = computed(() => onlyStars.value ? stars.value : matches.value)
function selectMonth(value: number) {
  month.value = month.value === value ? 0 : value
  onlyStars.value = !month.value && !!highlights.value
}
watch(year, () => {
  project.value = ''
  selectMonth(0)
})
</script>

<template>
  <section class="annual">
    <div class="cover">
      <Landscape />
      <div class="line">
        <h1>{{ years.length === 1 ? year + ' ' : '' }}年度总览</h1>
        <select v-if="years.length > 1" v-model="year" aria-label="切换年度">
          <option v-for="y in years" :key="y" :value="y">{{ y }} 年</option>
        </select>
      </div>
      <div class="totals">
        <span><b>{{ total.rows.length }}</b> 项工作</span>
        <span><b>{{ total.weeks }}</b> 周有记录</span>
        <span><b>{{ highlights }}</b> 项年度亮点</span>
      </div>
    </div>
    <div class="toolbar">
      <h2>每月完成</h2>
      <button v-if="month" class="plain" @click="selectMonth(0)">{{ month }} 月 <I name="close" :size="14" /></button>
      <small v-else>单位 · 项</small>
    </div>
    <div class="months">
      <button v-for="(n, i) in total.months" :key="i" :aria-pressed="month === i + 1"
        :aria-label="(i + 1) + ' 月完成 ' + n + ' 项'" @click="selectMonth(i + 1)">
        <b>{{ n }}</b>
        <span :style="{ height: n ? Math.max(3, 68 * n / Math.max(...total.months)) + 'px' : 0 }" />
        {{ i + 1 }} 月
      </button>
    </div>
    <div class="toolbar">
      <GlassTrack class="tabs" aria-label="成果范围">
        <button :aria-pressed="onlyStars" :disabled="!highlights" @click="onlyStars = true">
          <I name="star" class="gold" :size="15" />年度亮点 {{ stars.length }}
        </button>
        <button :aria-pressed="!onlyStars" @click="onlyStars = false">全部工作 {{ matches.length }}</button>
      </GlassTrack>
      <select v-if="projects.length" v-model="project" aria-label="筛选项目">
        <option value="">全部项目</option>
        <option v-for="p in projects" :key="p">{{ p }}</option>
      </select>
    </div>
    <button v-for="r in visible" :key="r.id" class="result" @click="$emit('open', r.date)">
      <small>{{ r.date.slice(5).replace('-', '.') }}</small>
      <span v-if="r.project" class="project">{{ r.project }}</span><small v-else>未分项目</small>
      <span class="line"><I v-if="!onlyStars && r.star" class="gold" name="star" :size="15" />{{ r.text }}</span>
      <I name="right" :size="16" />
    </button>
    <p v-if="!visible.length" class="empty">{{ onlyStars ? '没有符合条件的亮点' : '暂无工作记录' }}</p>
  </section>
</template>
