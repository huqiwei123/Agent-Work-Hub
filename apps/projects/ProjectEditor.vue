<script setup lang="ts">
import { ref } from 'vue'
import { ArrowDown, ArrowUp, Check, Plus, Trash2, X } from 'lucide-vue-next'
import { confirmAction, copyOf, messageOf, notify, uid } from '../../packages/sdk/desk'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import DateTimeField from '../../packages/ui/DateTimeField.vue'
import { checkWorkflow, newProject, palette, templates, type Column, type Project, type Projects } from './project'

const { project, data, initial } = defineProps<{ project?: Project; data: Projects; initial: string }>()
const emit = defineEmits<{ close: []; open: [id: string] }>()
const tab = ref(initial)
const sample = ref<keyof typeof templates>('通用看板')
const form = ref(project ? copyOf(project) : newProject('', 'P' + (data.projects.length + 1), sample.value, palette[data.projects.length % palette.length]))
const templateNames = Object.keys(templates) as (keyof typeof templates)[]
function select(t: keyof typeof templates) {
  sample.value = t
  form.value.columns = newProject('', '', t).columns
}
function swap(i: number, delta: number) {
  const columns = form.value.columns
  columns.splice(i + delta, 0, ...columns.splice(i, 1))
}
function addColumn() {
  const cols = form.value.columns
  cols.splice(Math.max(0, cols.length - 1), 0, { id: uid(), color: palette[cols.length % palette.length], name: '', limit: 0, done: false })
}
function removeColumn(c: Column) {
  if (form.value.tasks.some(t => t.column === c.id)) return notify('请先移走这一列中的任务，包括已归档任务', true)
  form.value.columns = form.value.columns.filter(col => col !== c)
}
function save() {
  const p = form.value
  p.name = p.name.trim()
  p.prefix = p.prefix.trim().toUpperCase()
  if (!p.name || !/^[A-Z0-9-]{1,10}$/.test(p.prefix)) {
    tab.value = '项目'
    return notify('请输入项目名称，代号使用 1–10 位字母、数字或短横线', true)
  }
  if (data.projects.some(i => i.id !== p.id && i.prefix === p.prefix)) return notify('项目代号重复', true)
  if (p.columns.length < 2 || !p.columns.some(c => c.done) || p.columns.every(c => c.done)) {
    tab.value = '看板列'
    return notify('请保留进行中的列和已完成的列', true)
  }
  for (const c of p.columns) {
    c.name = c.name.trim()
    c.limit = Number(c.limit)
    if (!c.name || p.columns.some(i => i.id !== c.id && i.name.trim() === c.name)) {
      tab.value = '看板列'
      return notify('请填写不重复的列名', true)
    }
    if (!Number.isInteger(c.limit) || c.limit < 0 || c.limit > 999) {
      tab.value = '看板列'
      return notify('任务上限请填写 0–999 的整数', true)
    }
  }
  try { checkWorkflow(p) } catch (e) {
    tab.value = '看板列'
    return notify(messageOf(e), true)
  }
  if (p.milestones.some(m => !m.title.trim() || !m.due)) {
    tab.value = '里程碑'
    return notify('请填写里程碑名称和目标日期', true)
  }
  for (const t of p.tasks) if (!p.milestones.some(m => m.id === t.milestone)) t.milestone = ''
  if (project) Object.assign(project, p)
  else data.projects.push(p)
  emit('open', p.id)
}
async function remove() {
  const p = form.value
  if (!await confirmAction('删除「' + p.name + '」？', '所有任务与里程碑将被永久删除。')) return
  data.projects = data.projects.filter(i => i.id !== p.id)
  if (!data.projects.some(p => !p.archived)) data.projects.push(newProject('我的项目', 'P-' + uid().slice(0, 4).toUpperCase(), '通用看板'))
  emit('open', data.projects.find(i => !i.archived)!.id)
}
</script>

<template>
  <DeskDialog :title="project ? '项目设置' : '新建项目'" :submit="project ? '保存' : '创建项目'" :width="596" @close="emit('close')" @submit="save">
    <GlassTrack class="toggle-set project-tabs">
      <button v-for="name in ['项目','看板列','里程碑']" :key="name" type="button" :aria-pressed="name === tab" @click="tab = name">{{ name }}</button>
    </GlassTrack>
    <template v-if="tab === '项目'">
      <div class="line">
        <label class="field grow"><span>项目名称</span><input v-model="form.name" required maxlength="60" placeholder="新项目" autofocus /></label>
        <label class="field code"><span>代号</span><input v-model="form.prefix" required maxlength="10" /></label>
      </div>
      <textarea v-model="form.description" rows="3" maxlength="1600" placeholder="项目目标与简介…" aria-label="项目简介" />
      <div class="line wrap">
        <button v-for="(c, n) in palette" :key="c" type="button" class="icon-btn" :style="{ background: c, color: 'white' }"
          :aria-label="'项目颜色 ' + (n+1)" @click="form.color = c"><Check v-if="form.color === c" /></button>
      </div>
      <div v-if="!project" class="form-grid">
        <button v-for="n in templateNames" :key="n" type="button" class="tile template" :aria-pressed="sample === n" @click="select(n)">
          <b>{{ n }}</b><small class="subtle">{{ templates[n].join(' · ') }}</small>
        </button>
      </div>
      <label v-else class="line"><input v-model="form.archived" type="checkbox" />归档项目</label>
    </template>
    <template v-else-if="tab === '看板列'">
      <div v-for="(c, i) in form.columns" :key="c.id" class="line wrap">
        <input v-model="c.color" type="color" aria-label="列颜色" />
        <input v-model="c.name" class="grow" maxlength="25" placeholder="列名称" required />
        <input v-model.number="c.limit" type="number" min="0" max="999" aria-label="任务上限" />
        <label class="line tight"><input v-model="c.done" type="checkbox" />完成</label>
        <button type="button" class="icon-btn small" title="上移" :disabled="!i" @click="swap(i,-1)"><ArrowUp /></button>
        <button type="button" class="icon-btn small" title="下移" :disabled="i === form.columns.length - 1" @click="swap(i,1)"><ArrowDown /></button>
        <button type="button" class="icon-btn small" title="删除列" @click="removeColumn(c)"><X /></button>
      </div>
      <small class="subtle">任务上限填 0 表示不限。进入勾选「完成」的列后，任务计入完成进度。</small>
      <button type="button" class="action" @click="addColumn"><Plus />添加列</button>
    </template>
    <template v-else>
      <div v-for="(m, i) in form.milestones" :key="m.id" class="line">
        <label class="field grow"><span>里程碑</span><input v-model="m.title" placeholder="里程碑名称" maxlength="80" required /></label>
        <DateTimeField v-model="m.due" type="date" label="目标日期" required />
        <button type="button" class="icon-btn" title="删除里程碑" @click="form.milestones.splice(i,1)"><X /></button>
      </div>
      <button type="button" class="action" @click="form.milestones.push({ id: uid(), title: '', due: '' })"><Plus />添加里程碑</button>
    </template>
    <template #footer>
      <button v-if="project" type="button" class="icon-btn warn" title="删除项目" @click="remove"><Trash2 /></button>
    </template>
  </DeskDialog>
</template>

<style scoped>
.project-tabs button { flex: 1 }
.code { width: 110px }
.template { padding: 15px }
.template[aria-pressed=true] { outline: 2px solid var(--blue); outline-offset: -2px }
.template small { display: block; margin-top: 6px }
input[type=number] { width: 75px }
</style>
