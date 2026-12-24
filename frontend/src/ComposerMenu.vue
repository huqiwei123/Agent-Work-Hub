<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useId, watch } from 'vue'
import type { CliSkill, Connection, LibraryFile, Source } from '../../packages/shared/agent'
import I from '../../packages/ui/Icon.vue'
import { errorText } from './agent'
import { call } from './store'

type Option = { name: string; description?: string; file?: LibraryFile }
const props = defineProps<{ token: string; files: Source[]; cli?: Connection }>()
const emit = defineEmits<{ choose: [name: string, file?: LibraryFile] }>()
const id = useId()
const panel = ref<HTMLElement>()
const library = ref<LibraryFile[]>([])
const skills = ref<CliSkill[]>([])
const status = ref('')
const index = ref(0)
const mention = computed(() => props.token.startsWith('@'))
const options = computed(() => {
  const query = props.token.slice(1).toLowerCase()
  const rows: Option[] = mention.value
    ? library.value.filter(f => !props.files.some(source => source.id === f.id)).map(file => ({ name: file.name, file }))
    : skills.value
  return rows.filter(row => row.name.toLowerCase().includes(query) || row.description?.toLowerCase().includes(query))
})
const activeId = computed(() => options.value.length ? id + '-' + index.value : undefined)

onMounted(async () => {
  panel.value?.showPopover()
  status.value = mention.value ? '正在读取文件列表…' : '正在读取 CLI 技能…'
  try {
    if (mention.value) {
      library.value = await call('files')
      status.value = library.value.length ? '' : '文件中心还没有文件，可点击文件夹上传。'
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
watch(options, () => {
  index.value = 0
  panel.value?.scrollTo(0, 0)
})
function move(delta: number) {
  const count = options.value.length
  if (!count) return
  index.value = (index.value + delta + count) % count
  nextTick(() => panel.value?.children[index.value]?.scrollIntoView({ block: 'nearest' }))
}
function choose(row = options.value[index.value]) {
  if (row) emit('choose', row.name, row.file)
}
defineExpose({ id, activeId, move, choose })
</script>

<template>
  <div ref="panel" :id="id" popover="manual" role="listbox" :aria-label="mention ? '引用文件' : '引用 CLI 技能'"
    class="menu-panel suggestions scroll" @mousedown.prevent>
    <button v-for="(row, i) in options" :key="row.file?.id ?? row.name" :id="id + '-' + i"
      type="button" role="option" :aria-selected="index === i" tabindex="-1" :title="row.description || row.name"
      @mousemove="index = i" @click="choose(row)">
      <I v-if="row.file" name="file" :size="17" />
      <span class="cut">{{ row.name }}</span>
      <small v-if="row.description" class="cut">{{ row.description }}</small>
    </button>
    <div v-if="!options.length" role="status">{{ status || (mention ? '没有匹配的可添加文件' : '没有匹配的技能') }}</div>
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
  font-size: 14px;
  text-align: left;
}
.suggestions button {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 9px;
  padding-block: 7px;
}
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
