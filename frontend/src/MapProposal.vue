<script setup lang="ts">
import { computed, ref } from 'vue'
import { mapFromArgs, palettes, structures } from '../../packages/mindmap/map'
import { layout } from '../../packages/mindmap/layout'
import Drawing from '../../packages/mindmap/Drawing.vue'
import DiagramPreview from './DiagramPreview.vue'
import type { AppCall } from '../../packages/shared/model'
import I from '../../packages/ui/Icon.vue'

defineProps<{ busy: boolean }>()
const args = defineModel<AppCall['args']>('args', { required: true })
const emit = defineEmits<{ confirm: []; cancel: [] }>()
const dialog = ref<InstanceType<typeof DiagramPreview>>()
const editing = ref(false)
const preview = computed(() => {
  try {
    if (JSON.stringify(args.value).length > 4096) throw Error('草稿过长，请精简分支。')
    const sheet = mapFromArgs(args.value)
    return { drawing: layout(sheet), sheet }
  } catch (e) {
    return { error: (e as Error).message }
  }
})
</script>

<template>
  <section class="chatcard mind-proposal" aria-label="导图草稿">
    <div class="r">
      <strong class="sp cut">{{ args.title }}</strong>
      <small v-if="preview.drawing" class="muted">{{ preview.drawing.boxes.length }} 个主题</small>
      <button v-if="preview.drawing" class="zoom" title="放大预览" aria-haspopup="dialog" @click="dialog?.open()">
        <I name="expand" :size="16" />
      </button>
    </div>
    <div v-if="preview.drawing" class="picture">
      <DiagramPreview ref="dialog" :title="String(args.title)" :width="preview.drawing.w" :height="preview.drawing.h">
        <Drawing :drawing="preview.drawing" />
      </DiagramPreview>
    </div>
    <p v-else role="alert">{{ preview.error }}</p>
    <div class="r">
      <select aria-label="导图结构" :value="args.structure || '思维导图'" @change="args.structure = ($event.target as HTMLSelectElement).value">
        <option v-for="kind in structures" :key="kind">{{ kind }}</option>
      </select>
      <select aria-label="导图配色" :value="args.theme || '缤纷'" @change="args.theme = ($event.target as HTMLSelectElement).value">
        <option v-for="(_, name) in palettes" :key="name">{{ name }}</option>
      </select>
    </div>
    <template v-if="editing">
      <input v-model="args.title" aria-label="中心主题" maxlength="80" />
      <textarea :value="String(args.outline)" @input="args.outline = ($event.target as HTMLTextAreaElement).value" aria-label="分支大纲" rows="8" spellcheck="false" />
    </template>
    <div class="r">
      <button :disabled="busy" @click="editing = !editing">{{ editing ? '收起大纲' : '编辑大纲' }}</button>
      <span class="sp" />
      <button class="btn" :disabled="busy" @click="emit('cancel')">取消</button>
      <button class="btn primary" :disabled="busy || !preview.drawing" @click="emit('confirm')">确认创建</button>
    </div>
  </section>
</template>

<style scoped>
.mind-proposal { padding: 12px; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px }
.mind-proposal .r { gap: 7px; font-size: 13px }
.mind-proposal button { width: auto; margin: 0 }
.mind-proposal .zoom { width: 26px; height: 26px }
.picture { background: var(--paper); border: 1px solid var(--border); border-radius: 10px; max-height: 37vh; overflow: auto }
.picture svg { width: 100%; max-height: 36vh; margin: auto }
.mind-proposal :is(select, input, textarea) { min-width: 0; flex: 1; background: var(--paper); border: 1px solid var(--border); border-radius: 8px; padding: 7px; font-size: 13px }
.mind-proposal textarea { line-height: 1.6; resize: vertical; tab-size: 2 }
.mind-proposal p { font-size: 13px; color: var(--danger) }
</style>
