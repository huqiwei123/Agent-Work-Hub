<script setup lang="ts">
import { usePageHistory } from '../../packages/sdk/navigation'
import { computed, nextTick, onUnmounted, reactive, ref, watch } from 'vue'
import { dayKey, offset, weekdays } from '../../packages/shared/model'
import DateTimeField from '../../packages/ui/DateTimeField.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import I from '../../packages/ui/Icon.vue'
import Annual from './Annual.vue'
import Landscape from './Landscape.vue'
import { archive, monday, range, report, reportText, weekNumber, weekRows, type Entry, type Journal } from './report'

const props = defineProps<{ initial: Journal }>()
const data = reactive(props.initial)
const saving = ref(false)
const error = ref('')
let dirty = false
async function save() {
  dirty = true
  if (saving.value) return
  saving.value = true
  try {
    while (dirty) {
      dirty = false
      await window.awh.save(JSON.parse(JSON.stringify(data)))
      error.value = ''
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    saving.value = false
  }
}
watch(data, save)

const message = ref('')
let timer = 0
function notify(value: string) {
  message.value = value
  clearTimeout(timer)
  timer = window.setTimeout(() => message.value = '', 2400)
}
const pages = ['工作记录', '周报归档', '年度总览']
const page = ref(0)
const today = ref(dayKey())
const current = computed(() => monday(today.value))
const start = ref(current.value)
const year = ref(today.value.slice(0, 4))
const years = computed(() => [...new Set([today.value.slice(0, 4), ...data.entries.map(e => e.date.slice(0, 4))])].sort().reverse())
const projects = computed(() => [...new Set(data.entries.toReversed().map(r => r.project).filter(Boolean))])
const rows = computed(() => weekRows(data.entries, start.value))
const days = computed(() => {
  const grouped = new Map<string, Entry[]>()
  for (const row of rows.value) {
    if (!grouped.has(row.date)) grouped.set(row.date, [])
    grouped.get(row.date)!.push(row)
  }
  return grouped
})
const heading = computed(() => {
  const end = offset(start.value, 6)
  const md = (s: string) => Number(s.slice(5, 7)) + '月' + Number(s.slice(8)) + '日'
  return md(start.value) + ' – ' + (start.value.slice(0, 7) === end.slice(0, 7) ? Number(end.slice(8)) + '日' : md(end))
})
const input = ref<HTMLTextAreaElement>()
const dialog = ref<HTMLDialogElement>()
const projectInput = ref<HTMLInputElement>()
const adding = ref(false)
const blank = (date: string) => ({ id: '', date, project: '', text: '', star: false })
const drafts = reactive<Record<string, Entry>>({})
const editing = ref<Entry>()
const form = computed(() => editing.value ?? drafts[start.value])
function openWeek(date: string) {
  start.value = monday(date)
  drafts[start.value] ??= blank(start.value === current.value ? today.value : date)
  editing.value = undefined
  adding.value = false
  page.value = 0
}
openWeek(today.value)
const clock = window.setInterval(() => {
  if (today.value === dayKey()) return
  const follow = !editing.value && !form.value.text && form.value.date === today.value
  today.value = dayKey()
  if (follow) {
    start.value = current.value
    drafts[start.value] ??= blank(today.value)
    drafts[start.value].date = today.value
  }
  if (page.value !== 2) year.value = today.value.slice(0, 4)
}, 60000)
onUnmounted(() => { clearInterval(clock); clearTimeout(timer) })

function edit(row: Entry) {
  editing.value = { ...row }
  adding.value = false
  input.value?.focus()
  input.value?.scrollIntoView({ block: 'nearest' })
}
function cancel() {
  editing.value = undefined
  adding.value = false
}
function chooseProject(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  adding.value = value === '\n'
  form.value.project = adding.value ? '' : value
  if (adding.value) nextTick(() => projectInput.value?.focus())
}
function commit() {
  const { id, date, text, project } = form.value
  if (!text.trim()) { input.value?.focus(); return }
  if (!date || !/^[1-9]\d{3}-\d\d-\d\d$/.test(date)) return notify('请选择有效的完成日期')
  const values = { date, text: text.trim(), project: project.trim() }
  if (id) {
    Object.assign(data.entries.find(e => e.id === id)!, values)
  } else {
    data.entries.unshift({ ...values, id: crypto.randomUUID(), star: false })
    drafts[start.value] = blank(start.value === current.value ? today.value : start.value)
  }
  year.value = date.slice(0, 4)
  openWeek(date)
  if (!id && !form.value.text) Object.assign(form.value, { date, project: values.project })
}
function remove() {
  data.entries = data.entries.filter(e => e.id !== editing.value?.id)
  dialog.value?.close()
  cancel()
  if (!years.value.includes(year.value)) year.value = years.value[0]
}

const latest = computed(() => data.archive.find(a => a.start === start.value))
const selected = ref(data.archive[0])
usePageHistory(() => {
  if (page.value === 0) return [0, start.value]
  if (page.value === 1) return [1, selected.value?.start, selected.value?.version]
  return [2, year.value]
}, ([tab, date, version]) => {
  if (tab === 0) return openWeek(date)
  page.value = tab
  if (tab === 2) year.value = date
  else if (date) selected.value = data.archive.find(a => a.start === date && a.version === version)!
}, { blocked: () => !!editing.value })
const preview = computed(() => report(data, start.value))
const shown = computed(() => page.value === 1 ? selected.value : preview.value)
const unchanged = computed(() => !!latest.value && reportText(latest.value) === reportText(preview.value))
const notes = [{ key: 'issue', label: '问题与支持', hint: '有哪些需要协助的事？' },
  { key: 'plan', label: '下周计划', hint: '写下下周计划…' }] as const
function updateNote(key: 'issue' | 'plan', event: Event) {
  const entry = data.notes[start.value] ??= { issue: '', plan: '' }
  entry[key] = (event.target as HTMLTextAreaElement).value
}
function keep() {
  if (!archive(data, start.value)) return
  selected.value = data.archive.find(a => a.start === start.value)!
}
const manual = ref<HTMLTextAreaElement>()
async function copy() {
  const text = reportText(shown.value)
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const box = manual.value!
    box.value = text
    box.hidden = false
    box.select()
    if (!document.execCommand('copy')) return notify('已选中全文，请手动复制')
    box.hidden = true
  }
  notify('已复制周报')
}
</script>

<template>
  <header>
    <div class="brand"><img src="./icon.png" width="34" height="34" alt="">每日周报</div>
    <GlassTrack class="tabs" aria-label="每日周报视图">
      <button v-for="(name, i) in pages" :key="name" :aria-pressed="page === i" @click="page = i">
        <I :name="['edit', 'history', 'stats'][i]" :size="16" />{{ name }}
      </button>
    </GlassTrack>
    <small v-if="!error" class="status" role="status">{{ saving ? '保存中…' : message }}</small>
  </header>
  <button v-if="error" class="failure" role="alert" :title="error" @click="save">保存失败，点击重试</button>
  <Annual v-if="page === 2" v-model="year" :entries="data.entries" :years="years" @open="openWeek" />
  <main v-else :class="{ 'no-archive': page === 1 && !selected }">
    <section v-if="page === 0" class="journal">
      <div class="toolbar">
        <div class="line"><h1>{{ heading }}</h1><small>第 {{ weekNumber(start) }} 周</small></div>
        <div class="line">
          <button v-if="start !== current" class="plain" @click="openWeek(today)">本周</button>
          <GlassTrack actions class="arrows">
            <button aria-label="上一周" @click="openWeek(offset(start, -7))"><I name="left" /></button>
            <button aria-label="下一周" @click="openWeek(offset(start, 7))"><I name="right" /></button>
          </GlassTrack>
        </div>
      </div>
      <div class="composer" @keydown.esc="cancel">
        <textarea ref="input" v-model="form.text" rows="2" aria-label="完成的工作"
          :placeholder="form.date === today ? '今天完成了什么？' : '这天完成了什么？'"
          @keydown.ctrl.enter.prevent="commit" @keydown.meta.enter.prevent="commit" />
        <div class="line choices">
          <DateTimeField v-model="form.date" type="date" label="完成日期" required />
          <select v-if="projects.length && !adding" :value="form.project" aria-label="所属项目" @change="chooseProject">
            <option value="">项目</option>
            <option v-for="p in projects" :key="p" :value="p">{{ p }}</option>
            <option :value="'\n'">新建项目…</option>
          </select>
          <input v-else ref="projectInput" v-model="form.project" aria-label="项目名称" placeholder="项目名称" maxlength="40">
          <span class="grow" />
          <button v-if="editing" class="plain remove" @click="dialog?.showModal()">删除</button>
          <button v-if="editing" class="plain" @click="cancel">取消</button>
          <button class="solid" :disabled="!form.text.trim()" @click="commit">
            <I :name="editing ? 'check' : 'plus'" :size="16" />{{ editing ? '保存' : '记录' }}
          </button>
        </div>
      </div>
      <div class="line summary">
        <h2>本周记录</h2><span class="count">{{ rows.length }}</span><span class="grow" />
        <small class="line"><I name="star" class="gold" :size="15" />年度亮点 {{ rows.filter(r => r.star).length }}</small>
      </div>
      <div v-if="rows.length">
        <div v-for="[date, list] in days" :key="date" class="day">
          <div class="stamp">周{{ weekdays[(new Date(date + 'T12:00:00').getDay() + 6) % 7] }}<small>{{ date.slice(5).replace('-', '.') }}</small></div>
          <div class="works">
            <div v-for="row in list" :key="row.id" class="line item">
              <button class="work grow" :aria-label="'编辑工作，' + row.text" @click="edit(row)">
                <span>{{ row.text }}</span>
                <span v-if="row.project" class="project" :data-tone="projects.indexOf(row.project) % 3">{{ row.project }}</span>
              </button>
              <button class="star" :aria-pressed="row.star" :aria-label="'年度亮点，' + row.text"
                :title="row.star ? '移出年度亮点' : '标为年度亮点'" @click="row.star = !row.star">
                <I name="star" :class="{ gold: row.star }" />
              </button>
            </div>
          </div>
        </div>
      </div>
      <p v-else class="empty">这一周还没有工作记录</p>
    </section>
    <section v-else class="archive">
      <div class="toolbar"><div class="line"><h1>周报归档</h1><span class="count">{{ data.archive.length }}</span></div></div>
      <button v-for="edition in data.archive" :key="edition.start + edition.version" class="edition"
        :aria-pressed="selected === edition" @click="selected = edition">
        <span class="line"><b>第 {{ weekNumber(edition.start) }} 周 · 第 {{ edition.version }} 版</b>
          <small>{{ range(edition.start) }}</small></span>
        <span class="excerpt">{{ edition.lines[0] }}</span><small>完成 {{ edition.lines.length }} 项工作</small>
      </button>
      <p v-if="!selected" class="empty">还没有归档的周报</p>
    </section>
    <section v-if="shown" class="preview" :key="shown.start + '-' + page">
      <div class="toolbar">
        <h2 class="line"><I name="file" />{{ page === 1 ? '已归档周报' : '周报预览' }}</h2>
        <small>{{ page === 1 ? '第 ' + selected.version + ' 版' : !latest ? '草稿' : unchanged ? '已归档' : '有新修改' }}</small>
      </div>
      <article>
        <div class="cover"><Landscape /><h2>工作周报</h2><small>{{ range(shown.start) }}</small></div>
        <div class="part">
          <h3><em>01</em>本周完成</h3>
          <ul v-if="shown.lines.length"><li v-for="(line, i) in shown.lines" :key="i">{{ line }}</li></ul>
          <small v-else>记录工作后会出现在这里</small>
        </div>
        <div v-for="(note, i) in notes" :key="note.key" class="part">
          <h3><em>0{{ i + 2 }}</em>{{ note.label }}
            <label v-if="!page" :for="note.key"><I name="edit" :size="15" /></label>
          </h3>
          <p v-if="page">{{ shown[note.key] || '无' }}</p>
          <textarea v-else :id="note.key" rows="1" :aria-label="note.label" :placeholder="note.hint"
            :value="data.notes[start]?.[note.key] || ''" @input="updateNote(note.key, $event)" />
        </div>
        <footer>
          <button v-if="page" class="action" @click="openWeek(shown.start)"><I name="calendar" />查看当周</button>
          <button v-else class="action" :disabled="!rows.length || unchanged" @click="keep">
            <I :name="unchanged ? 'check' : 'history'" />{{ !latest ? '归档周报' : unchanged ? '已归档' : '另存新版' }}
          </button>
          <button class="solid" :disabled="!shown.lines.length" @click="copy"><I name="copy" />复制周报</button>
        </footer>
        <textarea ref="manual" hidden readonly aria-label="周报全文" @blur="manual!.hidden = true" />
      </article>
    </section>
  </main>
  <dialog ref="dialog">
    <h2>删除这条工作记录？</h2>
    <p>年度总览会同步更新，已归档的周报保留原文。</p>
    <div class="line">
      <button class="action" @click="dialog?.close()">取消</button>
      <button class="solid remove" @click="remove">确认删除</button>
    </div>
  </dialog>
</template>
