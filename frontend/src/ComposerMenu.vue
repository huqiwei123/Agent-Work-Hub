<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, useId, watch } from 'vue'
import type { CliSkill, Connection, LibraryFile, LibraryFolder, LinkedFiles, NoteChoice, NoteReference, Source } from '../../packages/shared/agent'
import { folderPaths } from './libraryFolders'
import I from '../../packages/ui/Icon.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { errorText } from './agent'
import { call, useHub } from './store'
import { candidates } from '../../packages/shared/collaboration'
import type { AppInfo, AssistantTool } from '../../packages/shared/model'
import { toolOptions } from './toolCommands'
import AssistantBadge from './AssistantBadge.vue'

const s = useHub()

type Option = { name: string; description?: string; file?: LibraryFile; app?: AppInfo; tool?: string; note?: NoteChoice }
const props = defineProps<{ token: string; files: Source[]; cli?: Connection; source?: string; assistantsOnly?: boolean; tools?: AssistantTool[]; references?: NoteReference[] }>()
const emit = defineEmits<{ choose: [name: string, file?: LibraryFile, tool?: string, note?: NoteChoice]; dismiss: [] }>()
const id = useId()
const panel = ref<HTMLElement>()
const list = ref<HTMLElement>()
const filter = ref('全部')
const search = ref(props.token.slice(1))
watch(() => props.token, token => { search.value = token.slice(1) })
const library = ref<LibraryFile[]>([])
const paths = ref(new Map<string, string>())
function location(file: LibraryFile) {
  return file.folder || paths.value.get(file.directory ?? '')
}
const notes = ref<NoteChoice[]>([])
const citing = computed(() => props.token.startsWith('$'))
const includeNotes = computed(() => citing.value && props.source === 'notebook')
const noteStatus = ref('')
const skills = ref<CliSkill[]>([])
const status = ref('')
const index = ref(0)
const visible = ref(100)
const mention = computed(() => props.token.startsWith('@'))
const commands = computed(() => !mention.value && !citing.value && props.tools?.length && s.sidebarApp && props.source === s.sidebarApp.id
  ? toolOptions(s.sidebarApp, props.tools) : [])
const menuLabel = computed(() => {
  if (citing.value) return includeNotes.value ? '引用笔记或文件' : '引用文件'
  if (mention.value) return props.assistantsOnly ? '选择助手' : props.source ? '选择助手或引用文件' : '引用文件'
  if (!commands.value.length) return '引用 CLI 技能'
  return props.cli ? '选择应用工具或 CLI 技能' : '选择应用工具'
})
const emptyMessage = computed(() => {
  if (filter.value === '笔记') return noteStatus.value || '没有匹配的笔记'
  if (filter.value !== '全部') return status.value || '没有匹配的文件'
  if (includeNotes.value) return noteStatus.value || status.value || '没有匹配的笔记或文件'
  if (citing.value) return status.value || '没有匹配的可引用文件'
  if (mention.value && props.source) return props.assistantsOnly ? '没有匹配的助手' : '没有匹配的助手或文件'
  if (commands.value.length) return props.cli ? '没有匹配的工具或技能' : '没有匹配的工具'
  return status.value || (mention.value ? '没有匹配的可添加文件' : '没有匹配的技能')
})
const options = computed(() => {
  const query = (citing.value ? search.value.trim() : props.token.slice(1)).toLowerCase()
  const fileRows = library.value.filter(f =>
    (filter.value === '全部' || filter.value === (f.folder ? '本机' : '文件中心')) &&
    !props.files.some(source => source.id === f.id) &&
    (f.name.toLowerCase().includes(query) || location(f)?.toLowerCase().includes(query)))
    .map((file): Option => ({ name: file.name, file }))
  if (includeNotes.value && (filter.value === '全部' || filter.value === '笔记')) {
    const excluded = new Set(props.references?.map(row => row.id))
    const noteRows = notes.value.filter(note => !excluded.has(note.id) &&
      (note.title.toLowerCase().includes(query) || note.folder.toLowerCase().includes(query)))
      .map((note): Option => ({ name: note.title, note }))
    // Keep both sources in reach even with hundreds of notes or files.
    const rows: Option[] = []
    for (let i = 0; i < Math.max(noteRows.length, fileRows.length); i++) {
      if (noteRows[i]) rows.push(noteRows[i])
      if (fileRows[i]) rows.push(fileRows[i])
    }
    return rows
  }
  if (citing.value) return fileRows
  const rows: Option[] = mention.value ? fileRows : [...commands.value, ...skills.value]
  if (mention.value && props.source) rows.unshift(...candidates(s.loaded, props.source))
  const matches = rows.filter(row => row.app?.name.toLowerCase().includes(query) || row.name.toLowerCase().includes(query)
    || row.tool?.toLowerCase().includes(query) || row.description?.toLowerCase().includes(query))
  if (!mention.value && query) {
    const exact = matches.findIndex(row => row.name.slice(1).toLowerCase() === query || row.tool === query)
    if (exact > 0) matches.unshift(...matches.splice(exact, 1))
  }
  return matches
})
const activeId = computed(() => options.value.length ? id + '-' + index.value : undefined)

let stopListening: (() => void) | undefined
onUnmounted(() => stopListening?.())
onMounted(async () => {
  panel.value?.showPopover()
  if (includeNotes.value) {
    const request = crypto.randomUUID()
    noteStatus.value = '正在读取笔记列表…'
    stopListening = window.desktop.listen(({ type, payload }) => {
      if (type !== 'action' || payload.id !== 'notebook' || payload.type !== 'notebook-reference-options' ||
          payload.data?.request !== request) return
      notes.value = payload.data.notes
      noteStatus.value = ''
    })
    void call('tell', 'notebook', 'notebook-reference-options', request)
      .catch(e => { noteStatus.value = errorText(e) })
  }
  const loadFiles = citing.value || (mention.value && !props.assistantsOnly)
  if (!loadFiles && (!props.cli || mention.value)) return
  status.value = loadFiles ? '正在读取文件列表…' : '正在读取 CLI 技能…'
  try {
    if (loadFiles) {
      library.value = await call('files')
      if (citing.value) {
        const directories: LibraryFolder[] = await call('libraryFolders')
        paths.value = folderPaths(new Map(directories.map(f => [f.id, f])))
        const linked: LinkedFiles = await call('linkedFiles')
        library.value = library.value.concat(linked.files)
        if (!linked.files.length && linked.folders.some(f => f.warning)) {
          status.value = '本机文件夹不可用，请在文件中心检查。'
          return
        }
      }
      status.value = library.value.length || includeNotes.value ? '' : '请先到文件中心关联文件夹或上传文件。'
    } else if (props.cli) {
      const rows: CliSkill[] = await call('cliSkills', props.cli.id)
      const prefix = props.cli.kind === 'codex' ? '$' : '/'
      skills.value = rows.map(row => ({ ...row, name: prefix + row.name }))
      status.value = rows.length ? '' : '当前 CLI 暂无可引用的技能。'
    }
  } catch (e) {
    status.value = errorText(e)
  }
})
watch(options, (rows, previous) => {
  if (rows[index.value]?.tool && rows[index.value].tool === previous[index.value]?.tool) return
  index.value = 0
  visible.value = 100
  list.value?.scrollTo(0, 0)
})
function more() {
  const el = list.value
  if (el && el.scrollTop + el.clientHeight >= el.scrollHeight - 100) visible.value += 100
}
function move(delta: number) {
  const count = options.value.length
  if (!count) return
  index.value = (index.value + delta + count) % count
  visible.value = Math.max(visible.value, index.value + 1)
  nextTick(() => list.value?.children[index.value]?.scrollIntoView({ block: 'nearest' }))
}
function choose(row = options.value[index.value]) {
  if (row) emit('choose', row.app ? '@' + row.name : row.name, row.file, row.tool, row.note)
}
function leave(event: FocusEvent) {
  if (!panel.value?.contains(event.relatedTarget as Node | null)) emit('dismiss')
}
function handleKey(event: KeyboardEvent) {
  if (event.isComposing || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false
  const inMenu = panel.value?.contains(event.target as Node)
  if (!inMenu && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) emit('dismiss')
  if (citing.value && !options.value.length && event.key === 'Enter') {
    event.preventDefault()
    if (!inMenu) emit('dismiss')
    return true
  }
  if (event.key !== 'Escape' && (!options.value.length || !['ArrowUp', 'ArrowDown', 'Enter', 'Tab'].includes(event.key))) return false
  event.preventDefault()
  event.stopPropagation()
  if (event.key === 'Escape') {
    if (inMenu) panel.value?.closest('form')?.querySelector<HTMLElement>('.draft textarea, .draft input')?.focus()
    emit('dismiss')
  } else if (event.key === 'Enter' || event.key === 'Tab') choose()
  else move(event.key === 'ArrowDown' ? 1 : -1)
  return true
}
defineExpose({ id, activeId, handleKey, leave })
</script>

<template>
  <div ref="panel" popover="manual" class="menu-panel suggestions" @mousedown.prevent @focusout="leave">
    <div v-if="citing" class="reference-filter">
      <label class="r">
        <I name="search" :size="16" />
        <input v-model="search" type="search" aria-label="搜索引用" :placeholder="includeNotes ? '搜索笔记、文件或文件夹' : '搜索文件或文件夹'"
          :aria-controls="id" :aria-activedescendant="activeId" @mousedown.stop @keydown="handleKey" />
      </label>
      <GlassTrack aria-label="引用来源">
        <button v-for="name in includeNotes ? ['全部', '笔记', '文件中心', '本机'] : ['全部', '文件中心', '本机']" :key="name"
          type="button" :aria-pressed="filter === name" @click="filter = name">{{ name }}</button>
      </GlassTrack>
    </div>
    <div ref="list" :id="id" role="listbox" :aria-label="menuLabel" class="menu-panel results scroll" @scroll="more">
      <button v-for="(row, i) in options.slice(0, visible)" :key="row.file ? 'file:' + row.file.id : row.tool ? 'tool:' + row.tool : row.note?.id ?? row.app?.id ?? row.name" :id="id + '-' + i"
        type="button" role="option" :aria-selected="index === i" tabindex="-1" :title="row.file && location(row.file) ? location(row.file) + '/' + row.name : row.note ? row.note.folder + ' / ' + row.name : row.description || row.name"
        @mousemove="index = i" @click="choose(row)">
        <AssistantBadge v-if="row.app" :app="row.app" icon-only />
        <I v-else-if="row.file || row.note" name="file" :size="17" />
        <span v-if="commands.length" class="command-row r">
          <span class="cut">{{ row.name }}</span>
          <span class="app-label muted">{{ row.tool ? '应用工具' : 'CLI 技能' }}</span>
        </span>
        <span v-else class="cut">{{ row.name }}</span>
        <span v-if="row.app" class="cut muted app-label">{{ row.app.name }}</span>
        <span v-if="row.note" class="cut muted app-label note-folder">笔记{{ row.note.folder ? ' · ' + row.note.folder : '' }}</span>
        <span v-if="row.file && citing" class="cut muted app-label file-label">{{ row.file.folder ? '本机' : '文件中心' }}<template v-if="location(row.file)"> · {{ location(row.file) }}</template></span>
        <small v-if="row.description" class="cut">{{ row.description }}</small>
      </button>
      <div v-if="!options.length" role="status">{{ emptyMessage }}</div>
    </div>
  </div>
</template>

<style scoped>
.suggestions {
  position-anchor: --composer;
  position-area: top;
  inset: auto;
  margin: 0 0 6px;
  align-self: end;
  width: anchor-size(width);
  max-height: min(300px, 100% - 10px);
  padding: 0;
  overflow: hidden;
  font-size: 14px;
  text-align: left;
}
.suggestions:popover-open { display: flex; flex-direction: column }
.suggestions:has(.reference-filter) { height: 300px }
.reference-filter { padding: 9px 10px 7px; border-bottom: 1px solid var(--border) }
.reference-filter label { gap: 7px; padding: 5px 9px; border-radius: 9px; background: var(--menu-hover); cursor: text }
.reference-filter label:focus-within { box-shadow: inset 0 0 0 1px var(--blue) }
.reference-filter input[type=search] {
  width: 100%; border: none; background: transparent !important; padding: 0; border-radius: 0;
  line-height: 22px; font-size: 13px; color: inherit; outline: none;
}
.reference-filter input::placeholder { color: var(--secondary) }
.reference-filter .glass-track { margin-top: 7px; --glass-radius: 8px }
.reference-filter button { flex: 1; height: 27px; font-size: 12px; text-align: center; white-space: nowrap }
.reference-filter button[aria-pressed=true] { font-weight: 600; color: var(--blue) }
.results { border: 0; border-radius: 0; box-shadow: none; background: transparent }
.results button {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 9px;
  padding-block: 7px;
}
.app-label { margin-left: auto; font-size: 12px }
.note-folder { max-width: 45% }
.file-label { flex: none; max-width: 48% }
.command-row { width: 100%; min-width: 0; gap: 8px; }
.command-row .app-label { flex: none; font-weight: 400; }
.suggestions button:has(small) {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 3px;
  font-weight: 600;
}
.suggestions button[aria-selected="true"] {
  background: var(--menu-hover);
}
.suggestions button[aria-selected="false"]:hover {
  background: transparent;
}
small, [role="status"] {
  color: var(--secondary);
  font-weight: 400;
  font-size: 13px;
}
[role="status"] {
  padding: 10px var(--menu-row-inset);
}
</style>
