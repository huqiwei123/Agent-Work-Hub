<script setup lang="ts">
import { computed, ref } from 'vue'
import { Archive, ArchiveRestore, Check, Copy, Link2, Plus, Send, Trash2, X } from 'lucide-vue-next'
import { confirmAction, copyOf, isWebLink, messageOf, openLink, tags, uid } from '../../packages/sdk/desk'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import DateTimeField from '../../packages/ui/DateTimeField.vue'
import { completed, priorities, removeTask, saveTask, type Project, type Task } from './project'

const { project, task } = defineProps<{ project: Project; task: Task }>()
const emit = defineEmits<{ close: []; duplicate: [task: Task] }>()
const existing = project.tasks.some(t => t.id === task.id)
const text = ref(task.tags.join(' '))
const todo = ref('')
const feedback = ref('')
const dep = ref('')
const error = ref('')
const tab = ref('详情')
const owners = computed(() => [...new Set(project.tasks.map(t => t.owner).filter(Boolean))])
const links = computed(() => [...new Set(task.body.match(/https?:\/\/[^\s，。、；）)]+/g)?.filter(isWebLink) || [])])
const dependencies = computed(() => project.tasks.filter(t => task.depends.includes(t.id)))
const possible = computed(() => project.tasks.filter(t => t.id !== task.id && !t.archived && !task.depends.includes(t.id)))
function addTodo() {
  if (!todo.value.trim()) return
  task.checklist.push({ id: uid(), title: todo.value.trim(), done: false })
  todo.value = ''
}
function addComment() {
  if (!feedback.value.trim()) return
  task.comments.unshift({ id: uid(), content: feedback.value.trim(), time: Date.now() })
  feedback.value = ''
}
function save(archive = false) {
  addTodo()
  addComment()
  task.tags = tags(text.value)
  task.checklist = task.checklist.filter(i => i.title.trim())
  try {
    saveTask(project, { ...task, archived: archive ? !task.archived : task.archived })
    emit('close')
  } catch (e) { error.value = messageOf(e) }
}
async function remove() {
  if (!await confirmAction('删除任务？', '一并删除任务的检查清单和讨论记录，并解除其他任务对它的依赖。')) return
  removeTask(project, task.id)
  emit('close')
}
</script>

<template>
  <DeskDialog :title="existing ? project.prefix + '-' + task.number : '新建任务'" :width="695"
    :submit="existing ? '保存' : '创建任务'" :disabled="!task.title.trim()" @close="emit('close')" @submit="save()">
    <template #head>
      <button v-if="existing" type="button" class="icon-btn" title="复制任务" @click="emit('duplicate', copyOf(task))"><Copy /></button>
    </template>
    <input v-model="task.title" class="task-name" placeholder="任务标题" aria-label="任务标题" maxlength="200" autofocus required />
    <GlassTrack class="toggle-set panels">
      <button v-for="t in ['详情', '检查清单', '前置任务', '讨论']" :key="t" type="button" :aria-pressed="tab === t" @click="tab = t">
        {{ t }}<small v-if="t === '检查清单'">{{ task.checklist.filter(i => i.done).length }}/{{ task.checklist.length }}</small>
        <small v-if="t === '前置任务' && task.depends.length">{{ task.depends.length }}</small>
        <small v-if="t === '讨论' && task.comments.length">{{ task.comments.length }}</small>
      </button>
    </GlassTrack>
    <div v-if="tab === '详情'" class="stack">
      <div class="form-grid">
        <label class="field"><span>状态</span><select v-model="task.column"><option v-for="c in project.columns" :key="c.id" :value="c.id">{{ c.name }}</option></select></label>
        <label class="field"><span>优先级</span><select v-model="task.priority"><option v-for="p in priorities" :key="p">{{ p }}</option></select></label>
        <DateTimeField v-model="task.start" type="date" label="开始日期" />
        <DateTimeField v-model="task.due" type="date" label="截止日期" />
        <label class="field"><span>负责人</span><input v-model="task.owner" list="project-owners" maxlength="40" placeholder="未分配" /></label>
        <label class="field"><span>里程碑</span>
          <select v-model="task.milestone"><option value="">无</option><option v-for="m in project.milestones" :key="m.id" :value="m.id">{{ m.title }}</option></select>
        </label>
        <datalist id="project-owners"><option v-for="owner in owners" :key="owner" :value="owner" /></datalist>
      </div>
      <input v-model="text" placeholder="标签，用空格分隔" aria-label="标签" />
      <textarea v-model="task.body" rows="4" maxlength="30000" placeholder="添加任务描述或相关链接…" aria-label="任务描述" />
      <button v-for="u in links" :key="u" type="button" class="line accent" @click="openLink(u)"><Link2 /><span class="cut">{{ u }}</span></button>
    </div>
    <div v-if="tab === '检查清单'" class="stack">
      <div v-for="(i, n) in task.checklist" :key="i.id" class="line">
        <input v-model="i.done" type="checkbox" :aria-label="'完成 ' + i.title" />
        <input v-model="i.title" class="grow" :class="{ done: i.done }" maxlength="200" aria-label="检查项" />
        <button type="button" class="icon-btn" title="删除检查项" @click="task.checklist.splice(n, 1)"><X /></button>
      </div>
      <div class="line">
        <input v-model="todo" class="grow" placeholder="添加检查项" maxlength="200" @keydown.enter.prevent="!$event.isComposing && addTodo()" />
        <button type="button" class="action" :disabled="!todo.trim()" @click="addTodo"><Plus />添加</button>
      </div>
    </div>
    <div v-if="tab === '前置任务'" class="stack">
      <div v-for="t in dependencies" :key="t.id" class="line">
        <Check v-if="completed(project, t)" /><span class="subtle">{{ project.prefix }}-{{ t.number }}</span>
        <b class="grow cut">{{ t.title }}</b><button type="button" class="icon-btn" title="解除依赖" @click="task.depends = task.depends.filter(i => i !== t.id)"><X /></button>
      </div>
      <div class="line">
        <select v-model="dep" class="grow" aria-label="前置任务"><option value="">选择必须先完成的任务</option>
          <option v-for="t in possible" :key="t.id" :value="t.id">{{ project.prefix }}-{{ t.number }} · {{ t.title }}</option>
        </select>
        <button type="button" class="action" :disabled="!dep" @click="task.depends.push(dep); dep = ''"><Plus />添加</button>
      </div>
    </div>
    <div v-if="tab === '讨论'" class="stack">
      <div class="line">
        <textarea v-model="feedback" class="grow" rows="3" maxlength="5000" placeholder="记录讨论与决定…" />
        <button type="button" class="action" :disabled="!feedback.trim()" @click="addComment"><Send />添加</button>
      </div>
      <div v-for="(c, n) in task.comments" :key="c.id" class="tile comment">
        <div class="line"><small class="grow subtle">{{ new Date(c.time).toLocaleString('zh-CN') }}</small>
          <button type="button" class="icon-btn small" title="删除记录" @click="task.comments.splice(n, 1)"><X /></button>
        </div>
        <p>{{ c.content }}</p>
      </div>
    </div>
    <p v-if="error" role="alert" class="warn">{{ error }}</p>
    <template v-if="existing" #footer>
      <button type="button" class="icon-btn warn" title="删除任务" @click="remove"><Trash2 /></button>
      <button type="button" class="action" @click="save(true)"><ArchiveRestore v-if="task.archived" /><Archive v-else />{{ task.archived ? '恢复' : '归档' }}</button>
    </template>
  </DeskDialog>
</template>

<style scoped>
.task-name { font-size: 17px !important; font-weight: 600 }
.panels { overflow-x: auto; flex: none }
.panels button { flex-grow: 1 }
.done { text-decoration: line-through; color: var(--muted) !important }
.comment { padding: 10px 14px }
.comment p { white-space: pre-wrap; overflow-wrap: anywhere }
</style>
