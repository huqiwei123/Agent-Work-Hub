<script setup lang="ts">
import { onDocument } from '../../packages/sdk/openDocument'
import { usePageHistory } from '../../packages/sdk/navigation'
import { onWidget } from '../../packages/sdk/widget'
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { Check, ChevronDown, Copy, Download, FileJson, Frame, LayoutTemplate, Map, Pencil, Plus, Trash2, Upload } from 'lucide-vue-next'
import { confirmAction, copyOf, fail, pickFiles, shortDate, status } from '../../packages/sdk/desk'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import Editor from './Editor.vue'
import { importBoardFile } from './export'
import { newBoard, uuid, wire, type Board, type Boards } from './scene'
import { boardFromArgs, createBoardTool } from './draft'
import { toScene } from './convert'
import { outlineMap } from './maps'

const { data } = defineProps<{ data: Boards }>()
const board = computed(() => data.boards.find(b => b.id === data.current)!)
const editor = ref<InstanceType<typeof Editor>>()
const minimap = ref(false)
const templates = ['空白画布', '思维导图', '头脑风暴', '流程图', '项目复盘']
const previews = templates.map(t => newBoard(t, t).elements.filter(e => !wire(e)))
const modal = ref('')
const title = ref('')
const preset = ref('空白画布')
const outline = ref('')
function startMap() {
  title.value = '核心想法'
  outline.value = '想解决的问题\n目标用户\n可能的方案\n下一步行动'
  modal.value = '大纲转思维导图'
}
function indent(event: KeyboardEvent) {
  const field = event.target as HTMLTextAreaElement
  field.setRangeText('  ', field.selectionStart, field.selectionEnd, 'end')
  outline.value = field.value
}
function saveMap() {
  try {
    addBoard(outlineMap(title.value.trim(), outline.value))
  } catch (error) { fail(error) }
}
const exporting = ref(false)
usePageHistory(() => [data.current], ([id]) => {
  openBoard(data.boards.find(b => b.id === id)!)
}, { valid: ([id]) => data.boards.some(b => b.id === id) })
function openBoard(next: Board) {
  data.current = next.id
  modal.value = ''
}
function addBoard(next: Board) {
  next.scene ??= toScene(next)
  next.elements = []
  data.boards.push(next)
  openBoard(next)
}
function create(template = '空白画布') {
  preset.value = template
  title.value = template === '空白画布' ? '白板 ' + (data.boards.length + 1) : template
  modal.value = '新建白板'
}
function saveBoard() {
  const name = title.value.trim()
  if (!name) return
  if (modal.value === '重命名') {
    board.value.name = name
    modal.value = ''
  } else {
    addBoard(newBoard(name, preset.value))
  }
}
function clone(b: Board) {
  addBoard({ ...copyOf(b), source: undefined, id: uuid(), name: b.name + ' 副本', updated: Date.now() })
}
async function remove(b: Board) {
  if (!await confirmAction('删除「' + b.name + '」？', '白板和其中的元素将无法恢复。')) return
  if (b.id === board.value.id) {
    if (data.boards.length === 1) data.boards.push(newBoard('我的白板'))
    openBoard(data.boards.find(o => o.id !== b.id)!)
  }
  data.boards = data.boards.filter(o => o.id !== b.id)
}
onDocument('whiteboard', async ({ name, bytes, source }, current) => {
  const existing = data.boards.find(board => board.source === source)
  if (existing) return openBoard(existing)
  const next = await importBoardFile(new File([bytes.slice()], name))
  if (current()) addBoard({ ...next, source })
})
async function importBoard() {
  const [file] = await pickFiles('.excalidraw,.json')
  if (!file) return
  try {
    addBoard(await importBoardFile(file))
  } catch (e) { fail(e) }
}
async function output(type: 'png' | 'svg' | 'json' | 'excalidraw') {
  exporting.value = true
  try {
    await editor.value!.output(type)
    modal.value = ''
  } catch (e) { fail(e) } finally { exporting.value = false }
}
function rename() {
  title.value = board.value.name
  modal.value = '重命名'
}
onUnmounted(window.awh.listen(async ({ type, payload }) => {
  if (type !== 'assistant-tool' || payload.tool !== createBoardTool) return
  const { id, args } = payload
  try {
    if (document.querySelector('dialog[open], .excalidraw .Modal, .excalidraw-wysiwyg'))
      throw Error('请先结束当前白板操作，再创建新白板。')
    const next = boardFromArgs(args)
    addBoard(next)
    // Let the shared desk writer flush this change before reporting success.
    await nextTick()
    if (status.saving) await new Promise<void>(resolve => watch(() => status.saving, () => resolve(), { once: true }))
    if (status.saveError) throw Error('白板尚未保存，请在白板中重试。')
    window.awh.request('assistant-result', { id, text: '已创建' + args.kind + '「' + next.name + '」' })
  } catch (error) {
    window.awh.request('assistant-result', { id, error: (error as Error).message })
  }
}))
onWidget(({ action, id }) => {
  if (action === 'board' && id !== board.value.id) {
    const target = data.boards.find(b => b.id === id)
    if (target) {
      openBoard(target)
    }
  }
  if (action === 'new') create()
  if (action === 'map') create('思维导图')
  if (action === 'boards') modal.value = '我的白板'
})
</script>

<template>
  <main class="board">
    <Editor :key="board.id" ref="editor" :board="board" :data="data" :minimap="minimap" @manage="modal = '我的白板'"
      @outline="startMap" @rename="rename" @create="create()" @templates="create('思维导图')" @export="modal = '导出白板'" @import="importBoard" />
    <div class="switcher line tight">
      <button class="board-select line" title="管理白板" @click="modal = '我的白板'"><span class="cut">{{ board.name }}</span><ChevronDown /></button>
      <button class="icon-btn" title="重命名" @click="rename"><Pencil /></button>
      <button class="icon-btn" title="新建白板" @click="create()"><Plus /></button>
      <button class="icon-btn" title="白板模板" @click="create('思维导图')"><LayoutTemplate /></button>
      <button class="icon-btn" title="小地图" :aria-pressed="minimap" @click="minimap = !minimap"><Map /></button>
      <button class="icon-btn" title="导出白板" @click="modal = '导出白板'"><Download /></button>
    </div>
  </main>
  <DeskDialog v-if="modal === '大纲转思维导图'" :title="modal" submit="生成导图"
    :disabled="!title.trim() || !outline.trim()" @close="modal = ''" @submit="saveMap">
    <input v-model="title" aria-label="中心主题" placeholder="中心主题" maxlength="36" autofocus />
    <textarea v-model="outline" class="outline" aria-label="分支大纲" rows="10" @keydown.tab.exact.prevent="indent" />
    <small class="subtle">每行一个主题，用 Tab 或两个空格缩进一级。</small>
  </DeskDialog>
  <DeskDialog v-if="modal === '我的白板'" :title="modal" :width="570" @close="modal = ''">
    <div v-for="b in data.boards" :key="b.id" class="line board-row">
      <button class="line grow" type="button" @click="openBoard(b)">
        <Frame /><b class="cut">{{ b.name }}</b><Check v-if="b.id === data.current" class="accent" />
        <span class="grow" /><small class="subtle">{{ (b.scene?.elements ?? b.elements).length }} 个元素 · {{ shortDate(b.updated) }}</small>
      </button>
      <button type="button" class="icon-btn" title="复制白板" @click="clone(b)"><Copy /></button>
      <button type="button" class="icon-btn" title="删除白板" @click="remove(b)"><Trash2 /></button>
    </div>
    <template #footer>
      <button type="button" class="action" @click="importBoard"><Upload />导入白板</button><span class="grow" />
      <button type="button" class="action solid" @click="create()"><Plus />新建白板</button>
    </template>
  </DeskDialog>
  <DeskDialog v-if="modal === '重命名' || modal === '新建白板'" :title="modal" :submit="modal === '重命名' ? '保存' : '创建'"
    :disabled="!title.trim()" @close="modal = ''" @submit="saveBoard">
    <input v-model="title" aria-label="白板名称" required maxlength="80" autofocus />
    <button v-if="modal === '新建白板'" type="button" class="action" @click="startMap">大纲转思维导图</button>
    <div v-if="modal === '新建白板'" class="presets">
      <button v-for="(t, i) in templates" :key="t" type="button" class="tile" :aria-pressed="preset === t"
        @click="if (templates.includes(title) || title.startsWith('白板 ')) title = t; preset = t">
        <svg viewBox="-540 -215 1080 430">
          <rect v-for="e in previews[i]" :key="e.id" :x="e.x" :y="e.y" :width="e.w" :height="e.h"
            :rx="i === 1 ? 32 : 4" :fill="e.fill" stroke="#78849c" stroke-width="6" />
          <path v-if="i === 0" d="M-85 0H85 M0 -85V85" stroke="#78849c" stroke-width="14" />
        </svg>{{ t }}
      </button>
    </div>
  </DeskDialog>
  <DeskDialog v-if="modal === '导出白板'" :title="modal" @close="modal = ''">
    <button v-for="fmt in (['excalidraw', 'png', 'svg', 'json'] as const)" :key="fmt" type="button" class="rail-link"
      :disabled="exporting" @click="output(fmt)">
      <FileJson v-if="fmt === 'excalidraw' || fmt === 'json'" /><Download v-else />{{ fmt.toUpperCase() }}
      <small>{{ fmt === 'excalidraw' || fmt === 'json' ? '可继续编辑，包含图片' : fmt === 'svg' ? '矢量图' : '高清图片' }}</small>
    </button>
  </DeskDialog>
</template>
<style scoped src="./board.css"></style>
