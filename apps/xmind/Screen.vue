<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { Check, Copy, FilePlus2, Pencil, Plus, Trash2, Upload } from 'lucide-vue-next'
import { confirmAction, copyOf, fail, pickFiles, status, uid } from '../../packages/sdk/desk'
import { onDocument } from '../../packages/sdk/openDocument'
import { usePageHistory } from '../../packages/sdk/navigation'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import Editor from './Editor.vue'
import Drawing from '../../packages/mindmap/Drawing.vue'
import { createMapTool, exampleSheet, examples } from './map'
import { mapFromArgs, newSheet, type Sheet } from '../../packages/mindmap/map'
import { layout } from '../../packages/mindmap/layout'
import { importXmind } from './file'

const { data } = defineProps<{ data: { current: string; sheets: Sheet[] } }>()
const active = computed(() => data.sheets.find(s => s.id === data.current)!)
const modal = ref('')
const title = ref('')
const previews = examples.map((_, i) => layout(exampleSheet(i)))
const renaming = ref<Sheet>()
function open(sheet: Sheet) {
  data.current = sheet.id
  modal.value = ''
}
function add(...sheets: Sheet[]) {
  data.sheets.push(...sheets)
  open(sheets[0])
}
usePageHistory(() => [data.current], ([id]) => open(data.sheets.find(s => s.id === id)!),
  { valid: ([id]) => data.sheets.some(s => s.id === id) })
function rename(sheet: Sheet) {
  renaming.value = sheet
  title.value = sheet.name
  modal.value = '重命名工作表'
}
async function remove(sheet: Sheet) {
  if (!await confirmAction('删除「' + sheet.name + '」？', '工作表和其中的所有主题将无法恢复。')) return
  const index = data.sheets.indexOf(sheet)
  if (sheet.id === data.current) {
    if (data.sheets.length === 1) data.sheets.push(newSheet('中心主题'))
    data.current = (data.sheets[index+1] ?? data.sheets[index-1]).id
  }
  data.sheets.splice(index, 1)
}
async function importFile() {
  const [file] = await pickFiles('.xmind')
  if (!file) return
  try {
    if (file.size > 32 * 1024 * 1024) throw Error('请选择 32 MB 以内的 XMind 文件。')
    add(...importXmind(new Uint8Array(await file.arrayBuffer())))
  } catch (e) { fail(e) }
}
onDocument('xmind', ({ bytes, source }) => {
  const existing = data.sheets.find(sheet => sheet.source === source)
  if (existing) return open(existing)
  const sheets = importXmind(bytes)
  for (const sheet of sheets) sheet.source = source
  add(...sheets)
})
onUnmounted(window.awh.listen(async ({ type, payload }) => {
  if (type !== 'assistant-tool' || payload.tool !== createMapTool) return
  const { id, args } = payload
  try {
    if (document.querySelector('dialog[open], .topic-editor')) throw Error('请先完成当前编辑，再创建导图。')
    const sheet = mapFromArgs(args)
    add(sheet)
    await nextTick()
    if (status.saving) await new Promise<void>(resolve => watch(() => status.saving, () => resolve(), { once: true }))
    if (status.saveError) throw Error('导图尚未保存，请在 XMind 中重试保存。')
    window.awh.request('assistant-result', { id, text: '已创建' + sheet.structure + '「' + sheet.name + '」' })
  } catch (error) {
    window.awh.request('assistant-result', { id, error: (error as Error).message })
  }
}))
</script>

<template>
  <Editor :key="active.id" :sheet="active" :sheets="data.sheets" @open="open" @create="modal = '新建导图'"
    @manage="modal = '我的导图'" @rename="rename" @import="importFile" />
  <DeskDialog v-if="modal === '我的导图'" :title="modal" :width="530" @close="modal = ''">
    <div v-for="sheet in data.sheets" :key="sheet.id" class="line tight">
      <button type="button" class="rail-link grow" @click="open(sheet)">
        <b class="cut">{{ sheet.name }}</b><Check v-if="sheet === active" class="accent" /><small>{{ sheet.structure }}</small>
      </button>
      <button type="button" class="icon-btn" title="重命名工作表" @click="rename(sheet)"><Pencil /></button>
      <button type="button" class="icon-btn" title="复制工作表" @click="add({ ...copyOf(sheet), source: undefined, id: uid(), name: sheet.name + ' 副本' })"><Copy /></button>
      <button type="button" class="icon-btn" title="删除工作表" @click="remove(sheet)"><Trash2 /></button>
    </div>
    <template #footer>
      <button type="button" class="action" @click="importFile"><Upload />导入 XMind</button><span class="grow" />
      <button type="button" class="action solid" @click="modal = '新建导图'"><Plus />新建导图</button>
    </template>
  </DeskDialog>
  <DeskDialog v-if="modal === '重命名工作表'" :title="modal" submit="保存" :disabled="!title.trim()"
    @submit="renaming!.name = title.trim(); modal = ''" @close="modal = ''">
    <input v-model="title" aria-label="工作表名称" autofocus maxlength="80" />
  </DeskDialog>
  <DeskDialog v-if="modal === '新建导图'" :title="modal" :width="680" @close="modal = ''">
    <div class="mind-templates">
      <button type="button" class="tile" @click="add(newSheet('中心主题'))"><FilePlus2 />空白导图</button>
      <button v-for="(item, i) in examples" :key="item.title" type="button" class="tile" @click="add(exampleSheet(i))">
        <Drawing :drawing="previews[i]" />{{ item.title }}
      </button>
    </div>
    <template #footer>
      <button type="button" class="action" @click="importFile"><Upload />导入 XMind</button>
      <small class="subtle">导入主题层级、纯文本备注和联系</small>
    </template>
  </DeskDialog>
</template>
