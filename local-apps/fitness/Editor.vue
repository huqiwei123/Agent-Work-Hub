<script setup lang="ts">
import { computed, ref } from 'vue'
import { ImagePlus, Video, X } from 'lucide-vue-next'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import { copyOf, fail, notify, pickFiles, uid } from '../../packages/sdk/desk'
import { libraries, parts, type Entry, type Fitness, type Kind } from './fitness'

const { data, kind, item, filter } = defineProps<{ data: Fitness; kind: Kind; item?: Entry; filter: string }>()
const emit = defineEmits<{ close: []; saved: [item: Entry] }>()
const isVideo = kind === 'video'
const draft = ref<Entry>(item ? copyOf(item) : { id: uid(), name: '', labels: filter ? [filter] : [], notes: '' })
const options = computed(() => kind === 'stretch' ? [...parts, ...data.tags.stretch] : data.tags[kind])
const busy = ref(false)
const title = isVideo ? (item ? '编辑视频' : '上传视频') : item ? '编辑动作' : kind === 'stretch' ? '新建拉伸动作' : '新建动作'
const invalid = computed(() => busy.value || !draft.value.name.trim() || (isVideo ? !draft.value.video : !draft.value.labels.length))
const fields = { video: isVideo ? '健身视频' : '动作视频', detail: '详细讲解视频', image: '训练部位图片' }
const names = ref<Partial<Record<keyof typeof fields, string>>>({})

async function pick(key: keyof typeof fields) {
  busy.value = true
  try {
    if (key === 'image') {
      const [file] = await pickFiles('image/jpeg,image/png,image/webp')
      if (!file) return
      const bitmap = await createImageBitmap(file)
      const scale = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      bitmap.close()
      draft.value.image = canvas.toDataURL('image/webp', 0.8)
      names.value.image = file.name
    } else {
      const file = await window.awh.importVideo()
      if (!file) return
      draft.value[key] = file.url
      names.value[key] = file.name
      if (!draft.value.name.trim() && key === 'video') draft.value.name = file.name.replace(/\.[^.]+$/, '').slice(0, 120)
    }
  } catch (error) {
    fail(error)
  } finally {
    busy.value = false
  }
}

function save() {
  if (invalid.value) return
  const list = data.entries[kind]
  const index = item ? list.indexOf(item) : list.length
  draft.value.name = draft.value.name.trim()
  const previous = JSON.stringify(data).length - (item ? JSON.stringify(item).length : 0)
  if (previous + JSON.stringify(draft.value).length + 16 > 2000000) return notify('存储空间不足，请缩小或移除训练部位图片', true)
  list.splice(index, 1, draft.value)
  emit('saved', draft.value)
}
</script>

<template>
  <DeskDialog :title :width="530" :disabled="invalid" :submit="item ? '保存修改' : isVideo ? '添加视频' : '添加到' + libraries[kind]"
    @submit="save" @close="!busy && emit('close')">
    <label class="field">
      <span>{{ isVideo ? '视频标题' : '动作名称' }}</span>
      <input v-model="draft.name" autofocus maxlength="120" required />
    </label>
    <div v-if="options.length" class="field">
      <span>{{ isVideo ? '视频标签' : '训练部位与标签' }}</span>
      <div class="line wrap tight chips">
        <label v-for="label in options" :key="label">
          <input v-model="draft.labels" type="checkbox" :value="label" />
          <span>{{ label }}</span>
        </label>
      </div>
    </div>
    <template v-for="(label, key) in fields" :key="key">
      <div v-if="!isVideo || key === 'video'" class="line">
        <button type="button" class="action grow" :disabled="busy" @click="pick(key)">
          <ImagePlus v-if="key === 'image'" /><Video v-else />
          {{ draft[key] ? '更换' : '选择' }}{{ label }}
          <small v-if="draft[key]" class="cut">{{ names[key] || '已添加' }}</small>
        </button>
        <button v-if="draft[key] && !isVideo" type="button" class="icon-btn" :aria-label="'移除' + label"
          @click="delete draft[key]"><X /></button>
      </div>
    </template>
    <label v-if="!isVideo" class="field"><span>动作讲解</span><textarea v-model="draft.notes" rows="4" maxlength="5000" /></label>
    <small v-if="busy" role="status">正在导入…</small>
    <small v-else-if="!isVideo && !draft.labels.length" class="subtle">请至少选择一个训练部位或标签</small>
  </DeskDialog>
</template>
