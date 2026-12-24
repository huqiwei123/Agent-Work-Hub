<script setup lang="ts">
import { usePageHistory } from '../../packages/sdk/navigation'
import { onWidget } from '../../packages/sdk/widget'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import Papa from 'papaparse'
import {
  Archive, BarChart3, CalendarDays, CheckCheck, CheckSquare, ChevronDown, CircleDot, Columns3,
  Download, FileJson, Flag, FolderKanban, GanttChart, GitPullRequest, List, ListFilter, MessageSquare, Milestone,
  MoreHorizontal, Plus, Search, Settings2, SquareKanban, Upload, UserRound, X,
} from 'lucide-vue-next'
import { dayKey } from '../../packages/shared/model'
import { copyOf, editingText, exportAs, fail, pickFiles, readText, uid } from '../../packages/sdk/desk'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import Desk from '../../packages/ui/Desk.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { blocked, completed, draft, late, moveBatch, priorities, projectBackup, ratio, readProject, saveTask, type Project, type Projects, type Task } from './project'
import TaskEditor from './TaskEditor.vue'
import ProjectEditor from './ProjectEditor.vue'
import Timeline from './Timeline.vue'

const { data } = defineProps<{ data: Projects }>()
const views = { '看板': Columns3, '列表': List, '时间线': GanttChart, '概览': BarChart3 }
const priorityColor = { 紧急: '#df5367', 高: '#dd8328', 中: '#4785ef', 低: '#8d9bb0' }
const project = computed(() => data.projects.find(p => p.id === data.current)!)
const edit = ref<Task>()
const projectTab = ref('')
const transfer = ref(false)
const imported = ref<Project>()
const adding = ref(false)
const query = ref('')
const filter = ref('')
const owner = ref('')
const priority = ref('')
const tag = ref('')
const milestone = ref('')
const filtersOpen = ref(false)
const archived = ref(false)
const quick = ref('')
const label = ref('')
const moving = ref('')
const target = ref('')
const before = ref('')
const sort = ref('默认排序')
const checked = ref<string[]>([])
const destination = ref('')
const search = ref<HTMLInputElement>()
const tasks = computed(() => project.value.tasks.filter(t => !t.archived))
const owners = computed(() => [...new Set(tasks.value.map(t => t.owner).filter(Boolean))])
const labels = computed(() => [...new Set(tasks.value.flatMap(t => t.tags))])
const progress = computed(() => ratio(tasks.value, project.value))
const stats = computed(() => [
  { label: '全部任务', value: tasks.value.length, icon: SquareKanban, key: '' },
  { label: '已完成', value: tasks.value.filter(t => completed(project.value, t)).length, icon: CheckCheck, key: '已完成' },
  { label: '已逾期', value: tasks.value.filter(t => late(project.value, t)).length, icon: CalendarDays, key: '已逾期' },
  { label: '受阻', value: tasks.value.filter(t => blocked(project.value, t)).length, icon: GitPullRequest, key: '受阻' },
])
const rows = computed(() => {
  const needle = query.value.trim().toLowerCase()
  const p = project.value
  return p.tasks.filter(t => {
    if (t.archived !== archived.value || (priority.value && priority.value !== t.priority) ||
      (owner.value && (t.owner || '未分配') !== owner.value) ||
      (milestone.value && t.milestone !== milestone.value) || (tag.value && !t.tags.includes(tag.value))) return false
    if (filter.value === '已逾期' && !late(p,t)) return false
    if (filter.value === '未完成' && completed(p,t)) return false
    if (filter.value === '已完成' && !completed(p,t)) return false
    if (filter.value === '受阻' && !blocked(p,t)) return false
    if (filter.value === '今日截止' && t.due !== dayKey()) return false
    return !needle || [p.prefix + '-' + t.number, t.title, t.body, t.owner, ...t.tags, ...t.checklist.map(i => i.title)].join(' ').toLowerCase().includes(needle)
  })
})
const list = computed(() => [...rows.value].sort((a,b) => {
  if (sort.value === '截止日期') return (a.due || '9999').localeCompare(b.due || '9999')
  if (sort.value === '优先级') return priorities.indexOf(a.priority) - priorities.indexOf(b.priority)
  if (sort.value === '最近修改') return b.changed - a.changed
  return 0
}))
const filters = computed(() => [filter.value, owner.value, priority.value, tag.value, milestone.value].filter(Boolean).length)
const columns = computed(() => project.value.columns.map(c => {
  const items = rows.value.filter(t => t.column === c.id)
  const count = tasks.value.filter(t => t.column === c.id).length
  return { ...c, items, count, full: c.limit > 0 && count >= c.limit }
}))
watch(rows, () => checked.value = [])
watch(() => data.view, () => { checked.value = []; quick.value = ''; archived.value = false })
function clear() {
  query.value = filter.value = owner.value = priority.value = tag.value = milestone.value = ''
  archived.value = false
}
usePageHistory(() => [data.current, data.view, milestone.value, filter.value], ([id, view, goal, status]) => {
  if (data.current !== id) open(id)
  data.view = view
  milestone.value = goal
  filter.value = status
}, { valid: ([id]) => data.projects.some(p => p.id === id) })
function open(id: string) {
  data.current = id
  projectTab.value = quick.value = ''
  filtersOpen.value = adding.value = false
  clear()
}
function openProject(tab: string, create = false) {
  adding.value = create
  projectTab.value = tab
}
function editTask(task?: Task) {
  edit.value = task ? copyOf(task) : draft(project.value)
  if (!task && milestone.value) edit.value.milestone = milestone.value
}
function copyTask(task: Task) {
  const source = draft(project.value)
  edit.value = { ...task, id: source.id, number: source.number, created: source.created,
    title: task.title + ' 副本', comments: [], archived: false, column: source.column,
    checklist: task.checklist.map(t => ({ ...t, id: uid(), done: false })) }
}
function update(t: Task, column: string, insert?: string) {
  try { saveTask(project.value, { ...t, column }, insert) } catch (e) { fail(e) }
}
function addQuick() {
  if (!label.value.trim()) return
  const t = draft(project.value, quick.value)
  t.title = label.value
  if (milestone.value) t.milestone = milestone.value
  try {
    saveTask(project.value, t)
    quick.value = label.value = ''
  } catch (e) { fail(e) }
}
function cancelDrop() { moving.value = target.value = before.value = '' }
function over(e: DragEvent, column: string) {
  if (!moving.value) return
  target.value = column
  const rows = (e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[data-task]')
  before.value = [...rows].find(el => {
    if (el.dataset.task === moving.value) return false
    const rect = el.getBoundingClientRect()
    return rect.top + rect.height / 2 > e.clientY
  })?.dataset.task || ''
}
function drop(column: string) {
  const item = project.value.tasks.find(t => t.id === moving.value)
  if (item) update(item, column, before.value)
  cancelDrop()
}
function changeSelected() {
  try {
    moveBatch(project.value, checked.value, destination.value)
    destination.value = ''
    checked.value = []
  } catch (e) { fail(e) }
}
async function loadProject() {
  const [file] = await pickFiles('.json')
  if (!file) return
  try {
    const json = await readText(file, 96)
    const next = readProject(json, data.projects)
    if (JSON.stringify(data).length + json.length > 32 * 1024 ** 2 - 1024) throw Error('项目备份超出工作空间容量')
    imported.value = next
  } catch (e) { fail(e) }
}
function addProject() {
  if (!imported.value) return
  data.projects.push(imported.value)
  open(imported.value.id)
  transfer.value = false
  imported.value = undefined
}
function csv() {
  const p = project.value
  const values = list.value.map(t => ({
    编号: p.prefix + '-' + t.number, 标题: t.title, 状态: p.columns.find(c => c.id === t.column)?.name,
    负责人: t.owner, 优先级: t.priority, 开始日期: t.start, 截止日期: t.due,
    里程碑: p.milestones.find(m => m.id === t.milestone)?.title || '', 标签: t.tags.join(' '),
    描述: t.body, 检查清单: t.checklist.map(i => (i.done ? '[x] ' : '[ ] ') + i.title).join('\n'),
    前置任务: p.tasks.filter(a => t.depends.includes(a.id)).map(a => p.prefix + '-' + a.number).join(', '),
  }))
  return exportAs(p.name + '.csv', '\uFEFF' + Papa.unparse(values, { escapeFormulae: true }))
}
function key(e: KeyboardEvent) {
  if (editingText(e.target) || document.querySelector('dialog:modal') || e.ctrlKey || e.metaKey || e.isComposing) return
  if (e.key === 'n') editTask()
  if (e.key === '/') { e.preventDefault(); search.value?.focus() }
  if (e.key === 'Escape') { quick.value = ''; cancelDrop() }
}
onMounted(() => window.addEventListener('keydown', key))
onUnmounted(() => window.removeEventListener('keydown', key))
onWidget(({ action, id, project: target }) => {
  if (target && data.projects.some(p => p.id === target && !p.archived)) open(target)
  if (project.value.archived) return openProject('项目', true)
  if (action === 'new') return editTask()
  const task = tasks.value.find(t => t.id === id)
  if (task) editTask(task)
})
</script>

<template>
  <Desk name="项目管理" :icon="FolderKanban">
    <template #nav="{ collapse }">
      <button class="rail-link" @click="openProject('项目', true)"><Plus />新建项目</button>
      <div class="rail-label">进行中</div>
      <button v-for="p in data.projects.filter(p => !p.archived)" :key="p.id" class="rail-link project-link" :aria-current="data.current === p.id"
        @click="open(p.id); collapse()">
        <span class="panel-dot" :style="{ background: p.color }" /><span class="cut grow">{{ p.name }}</span>
        <small>{{ p.tasks.filter(t => !t.archived && !completed(p,t)).length }}</small>
      </button>
      <div v-if="data.projects.some(p => p.archived)" class="rail-label">已归档项目</div>
      <button v-for="p in data.projects.filter(p => p.archived)" :key="p.id" class="rail-link" :aria-current="data.current === p.id" @click="open(p.id); collapse()">
        <Archive /><span class="cut">{{ p.name }}</span>
      </button>
      <div class="rail-label"><span class="grow">里程碑</span><button class="icon-btn small" title="管理里程碑" @click="openProject('里程碑')"><Plus /></button></div>
      <button v-for="m in project.milestones" :key="m.id" class="rail-link" :aria-current="milestone === m.id"
        @click="milestone = milestone === m.id ? '' : m.id; if (data.view === '概览') data.view = '看板'; collapse()">
        <Milestone /><span class="cut">{{ m.title }}</span>
      </button>
      <button v-if="!project.milestones.length" class="rail-link subtle" @click="openProject('里程碑')"><Milestone />设置里程碑</button>
    </template>
    <template #bottom>
      <button class="rail-link" @click="imported = undefined; transfer = true"><FileJson />备份与导入</button>
      <button class="rail-link" @click="openProject('看板列')"><Settings2 />管理看板列</button>
      <button class="rail-link" @click="openProject('项目')"><MoreHorizontal />项目设置</button>
    </template>
    <template #header>
      <span class="panel-dot large" :style="{ background: project.color }" />
      <h1 class="cut">{{ project.name }}</h1>
      <button class="icon-btn quiet" title="项目设置" @click="openProject('项目')"><ChevronDown /></button>
      <small class="subtle optional-text">{{ progress }}%</small>
      <div class="meter optional-text"><i :style="{ width: progress + '%', background: project.color }" /></div>
      <span class="grow" />
      <button class="icon-btn" title="导出筛选结果 CSV" :disabled="!rows.length" @click="csv"><Download /></button>
      <button class="action solid" @click="editTask()"><Plus />新建任务</button>
    </template>
    <div class="view-row line wrap">
      <GlassTrack class="toggle-set">
        <button v-for="(icon, v) in views" :key="v" :aria-pressed="data.view === v" @click="data.view = v"><component :is="icon" />{{ v }}</button>
      </GlassTrack>
      <span class="grow" />
      <template v-if="data.view !== '概览'">
        <label class="find-box"><Search /><input ref="search" v-model="query" type="search" placeholder="搜索任务" /></label>
        <button class="action" :class="{ accent: filters }" @click="filtersOpen = !filtersOpen"><ListFilter />筛选{{ filters ? ' ' + filters : '' }}</button>
        <button v-if="data.view === '看板'" class="icon-btn" title="管理看板列" @click="openProject('看板列')"><Settings2 /></button>
      </template>
    </div>
    <div v-if="(filtersOpen || filters || archived) && data.view !== '概览'" class="line wrap filters">
      <select v-model="filter" aria-label="进度">
        <option value="">所有进度</option><option v-for="n in ['未完成','已完成','今日截止','已逾期','受阻']" :key="n">{{ n }}</option>
      </select>
      <select v-model="priority" aria-label="按优先级筛选"><option value="">所有优先级</option><option v-for="p in priorities" :key="p">{{ p }}</option></select>
      <select v-model="owner" aria-label="按负责人筛选"><option value="">所有负责人</option><option>未分配</option><option v-for="o in owners" :key="o">{{ o }}</option></select>
      <select v-if="labels.length" v-model="tag" aria-label="按标签筛选"><option value="">所有标签</option><option v-for="t in labels" :key="t">{{ t }}</option></select>
      <select v-if="project.milestones.length" v-model="milestone" aria-label="按里程碑筛选"><option value="">所有里程碑</option><option v-for="m in project.milestones" :key="m.id" :value="m.id">{{ m.title }}</option></select>
      <label class="line tight"><input v-model="archived" type="checkbox" />已归档任务</label>
      <button class="icon-btn" title="清空筛选" @click="clear(); filtersOpen = false"><X /></button>
    </div>
    <div v-if="data.view === '看板'" class="columns scroll grow" @dragend="cancelDrop">
      <section v-for="c in columns" :key="c.id" class="lane" :style="{ '--lane': c.color }" :data-column="c.name"
        :class="{ active: target === c.id, tail: target === c.id && !before }"
        @dragover.prevent="over($event, c.id)" @drop.prevent="drop(c.id)">
        <div class="lane-head line">
          <i class="mini-dot" /><b class="cut">{{ c.name }}</b>
          <small :class="{ warn: c.full }">{{ c.items.length }}{{ c.limit ? ' / ' + c.limit : '' }}</small><span class="grow" />
          <button class="icon-btn small" :title="'在' + c.name + '新建任务'" :disabled="c.full" @click="edit = draft(project, c.id)"><Plus /></button>
        </div>
        <div class="lane-cards scroll">
          <button v-for="t in c.items" :key="t.id" :data-task="t.id" class="task-card tile"
            :class="{ ghost: moving === t.id, before: before === t.id }" draggable="true" @click="editTask(t)"
            @dragstart="moving = t.id; $event.dataTransfer?.setData('text/plain', t.title)">
            <div class="line task-code"><small class="grow">{{ project.prefix }}-{{ t.number }}</small>
              <span :style="{ '--level': priorityColor[t.priority] }" class="priority"><Flag />{{ t.priority }}</span>
            </div>
            <h3 :class="{ finished: c.done }">{{ t.title }}</h3>
            <div v-if="t.tags.length || blocked(project,t)" class="line tight wrap">
              <span v-if="blocked(project,t)" class="lozenge blocked">受阻</span>
              <span v-for="l in t.tags.slice(0,4)" :key="l" class="lozenge">{{ l }}</span>
            </div>
            <div v-if="t.checklist.length" class="check-meter">
              <i :style="{ width: t.checklist.filter(i => i.done).length / t.checklist.length * 100 + '%' }" />
            </div>
            <div v-if="t.due || t.owner || t.checklist.length || t.comments.length" class="line task-foot">
              <span v-if="t.due" class="line tight" :class="{ warn: late(project,t) }"><CalendarDays />{{ t.due.slice(5).replace('-', '/') }}</span>
              <span v-if="t.checklist.length" class="line tight"><CheckSquare />{{ t.checklist.filter(i => i.done).length }}/{{ t.checklist.length }}</span>
              <span v-if="t.comments.length" class="line tight"><MessageSquare />{{ t.comments.length }}</span>
              <span class="grow" /><span v-if="t.owner" class="owner-mark" :title="t.owner">{{ t.owner[0] }}</span>
            </div>
          </button>
          <form v-if="quick === c.id" class="quick-add stack" @submit.prevent="addQuick" @keydown.esc="quick = ''">
            <input v-model="label" :ref="(el) => (el as HTMLInputElement)?.focus()" maxlength="200" placeholder="任务标题" />
            <div class="line"><button class="action solid" :disabled="!label.trim()">添加</button>
              <button type="button" class="icon-btn" title="取消" @click="quick = ''"><X /></button></div>
          </form>
          <button v-else-if="!archived" class="lane-add line" :disabled="c.full" @click="quick = c.id; label = ''">
            <Plus />{{ c.full ? '已达上限' : '添加任务' }}
          </button>
        </div>
      </section>
    </div>
    <div v-else-if="data.view === '列表'" class="task-table tile scroll grow">
      <div class="table-top line wrap">
        <label class="line"><input type="checkbox" :checked="!!list.length && checked.length === list.length" @change="checked = checked.length === list.length ? [] : list.map(t => t.id)" />
          {{ checked.length ? '已选 ' + checked.length : '全部 ' + list.length }}</label>
        <template v-if="checked.length">
          <select v-model="destination" aria-label="批量移动"><option value="">移动到</option><option v-for="c in columns" :key="c.id" :value="c.id">{{ c.name }}</option></select>
          <button class="action" :disabled="!destination" @click="changeSelected">应用</button>
        </template>
        <span class="grow" /><select v-model="sort" aria-label="排序"><option v-for="o in ['默认排序','优先级','截止日期','最近修改']" :key="o">{{ o }}</option></select>
      </div>
      <div v-for="t in list" :key="t.id" class="table-line">
        <input v-model="checked" type="checkbox" :value="t.id" :aria-label="'勾选 ' + t.title" />
        <button class="line" @click="editTask(t)"><small class="subtle">{{ project.prefix }}-{{ t.number }}</small><b class="cut">{{ t.title }}</b></button>
        <select :value="t.column" aria-label="任务状态" @change="update(t, ($event.target as HTMLSelectElement).value); ($event.target as HTMLSelectElement).value = t.column">
          <option v-for="c in columns" :key="c.id" :value="c.id">{{ c.name }}</option>
        </select>
        <span class="priority" :style="{ '--level': priorityColor[t.priority] }"><Flag />{{ t.priority }}</span>
        <span class="cut">{{ t.owner || '未分配' }}</span><span :class="{ warn: late(project,t) }">{{ t.due || '—' }}</span>
      </div>
      <div v-if="!list.length" class="blank-slate"><List />没有匹配的任务</div>
    </div>
    <Timeline v-else-if="data.view === '时间线'" :rows="rows" :project="project" @edit="editTask" />
    <div v-else class="overview scroll stack">
      <p v-if="project.description" class="subtle">{{ project.description }}</p>
      <div class="statistics">
        <button v-for="stat in stats" :key="stat.key" class="tile" @click="clear(); filter = stat.key; data.view = '列表'">
          <span class="line subtle"><component :is="stat.icon" />{{ stat.label }}</span><b>{{ stat.value }}</b>
        </button>
      </div>
      <section class="tile stack">
        <h3 class="line"><CircleDot />项目进度<span class="grow" />{{ progress }}%</h3>
        <div class="distribution"><div v-for="c in columns" :key="c.id" :style="{ background: c.color, flex: c.count }" /></div>
        <div class="line wrap"><span v-for="c in columns" :key="c.id" class="line"><i class="mini-dot" :style="{ background: c.color }" />{{ c.name }} {{ c.count }}</span></div>
      </section>
      <section class="tile stack">
        <h3 class="line"><Milestone />里程碑<span class="grow" /><button class="icon-btn" title="管理里程碑" @click="openProject('里程碑')"><Plus /></button></h3>
        <button v-for="m in project.milestones" :key="m.id" class="line" @click="clear(); milestone = m.id; data.view = '列表'">
          <b class="grow cut">{{ m.title }}</b><small>{{ m.due }}</small><span>{{ ratio(tasks.filter(t => t.milestone === m.id),project) }}%</span>
        </button>
        <button v-if="!project.milestones.length" class="subtle" @click="openProject('里程碑')">设置第一个里程碑</button>
      </section>
      <section class="tile stack">
        <h3 class="line"><UserRound />工作量</h3>
        <div v-for="person in [...owners, '']" :key="person" class="line">
          <span class="grow">{{ person || '未分配' }}</span>
          <b>{{ tasks.filter(t => t.owner === person && !completed(project,t)).length }} 项未完成</b>
        </div>
      </section>
    </div>
  </Desk>
  <DeskDialog v-if="transfer" title="备份与导入" :submit="imported ? '导入为新项目' : undefined" @close="transfer = false" @submit="addProject">
    <template v-if="imported">
      <h3 class="cut">{{ imported.name }} · {{ imported.prefix }}</h3>
      <p class="subtle">{{ imported.tasks.length }} 个任务 · {{ imported.columns.length }} 列 · {{ imported.milestones.length }} 个里程碑</p>
    </template>
    <template v-else>
      <button type="button" class="rail-link" @click="exportAs(project.name + '.json', projectBackup(project))">
        <Download />备份当前项目<small>含归档、检查清单和讨论</small>
      </button>
      <button type="button" class="rail-link" @click="loadProject"><Upload />导入项目<small>JSON 文件</small></button>
    </template>
  </DeskDialog>
  <ProjectEditor v-if="projectTab" :project="adding ? undefined : project" :data="data" :initial="projectTab" @close="projectTab = ''" @open="open" />
  <TaskEditor v-if="edit" :key="edit.id" :task="edit" :project="project" @close="edit = undefined" @duplicate="copyTask" />
</template>

<style scoped src="./projects.css"></style>
