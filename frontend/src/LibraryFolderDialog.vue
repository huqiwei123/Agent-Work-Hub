<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import type { LibraryFile, LibraryFolder } from '../../packages/shared/agent'
import { call } from './store'
import { errorText } from './agent'
import { folderPaths, folderTrail } from './libraryFolders'

const props = defineProps<{ folders: LibraryFolder[] }>()
const emit = defineEmits<{ changed: [] }>()
const dialog = ref<HTMLDialogElement>()
const input = ref<HTMLInputElement>()
const item = ref<LibraryFile | LibraryFolder>()
const moving = ref(false)
const name = ref('')
const target = ref('')
const error = ref('')
const saving = ref(false)
const title = computed(() => moving.value ? '移动到' : item.value ? '重命名文件夹' : '新建文件夹')
const destinations = computed(() => {
  const map = new Map(props.folders.map(f => [f.id, f]))
  return [...folderPaths(map)].filter(([id]) => !folderTrail(map, id).some(f => f.id === item.value?.id))
    .sort((a, b) => a[1].localeCompare(b[1], 'zh-CN', { numeric: true }))
})

async function open(parent: string, entry?: LibraryFile | LibraryFolder, move = false) {
  item.value = entry
  moving.value = move
  target.value = parent
  name.value = entry?.name ?? ''
  error.value = ''
  await nextTick()
  dialog.value?.showModal()
  input.value?.select()
}
async function save() {
  if (saving.value) return
  saving.value = true
  try {
    if (item.value && 'size' in item.value) await call('moveLibraryFile', item.value.id, target.value)
    else await call('saveLibraryFolder', item.value?.id ?? '', name.value, target.value)
    dialog.value?.close()
    emit('changed')
  } catch (e) {
    error.value = errorText(e)
  } finally {
    saving.value = false
  }
}
defineExpose({
  create: (parent: string) => open(parent),
  rename: (folder: LibraryFolder) => open(folder.parent, folder),
  move: (entry: LibraryFile | LibraryFolder) => open('parent' in entry ? entry.parent : entry.directory ?? '', entry, true),
})
</script>

<template>
  <dialog ref="dialog" :aria-label="title" @keydown.stop>
    <form class="modal" @submit.prevent="save">
      <h2>{{ title }}</h2>
      <template v-if="moving">
        <span class="cut">{{ name }}</span>
        <select v-model="target" aria-label="目标文件夹" autofocus>
          <option value="">根目录</option>
          <option v-for="[id, path] in destinations" :key="id" :value="id">{{ path }}</option>
        </select>
      </template>
      <input v-else ref="input" v-model="name" aria-label="文件夹名称" placeholder="输入文件夹名称" maxlength="255" autofocus />
      <span v-if="error" role="alert">{{ error }}</span>
      <div class="r fields">
        <span class="sp"></span>
        <button class="btn" type="button" @click="dialog?.close()">取消</button>
        <button class="btn primary" :disabled="saving || !name.trim()">{{ moving ? '移动' : item ? '保存' : '创建' }}</button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
select, input { min-width: 0; width: 100% }
.fields { gap: 10px }
</style>
