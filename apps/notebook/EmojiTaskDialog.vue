<script setup lang="ts">
import { computed, inject, onMounted, ref } from 'vue'
import { LoaderCircle, Sparkles, X } from 'lucide-vue-next'
import { label } from './book'
import { emojiTasksKey, type EmojiTask } from './emojiTasks'

const props = defineProps<{ task: EmojiTask }>()
const tasks = inject(emojiTasksKey)!
const panel = ref<HTMLDialogElement>()
const running = computed(() => props.task.status === '生成中')
const saving = computed(() => props.task.status === '保存中')
const sticker = computed(() => props.task.kind !== '表情')
const heading = computed(() => sticker.value ? 'AI 贴图 · ' + props.task.kind : 'AI 生成表情')
onMounted(() => panel.value?.showModal())
function minimize() {
  if (!saving.value) tasks.show()
}
</script>

<template>
  <dialog ref="panel" :aria-label="heading" class="emoji-task" :class="{ sticker }" @cancel.prevent="minimize">
    <header class="r">
      <Sparkles :size="19" class="blue" /><strong class="sp">{{ heading }}</strong>
      <button class="square" title="收起到任务列表" :disabled="saving" @click="minimize"><X :size="16" /></button>
    </header>
    <div class="cut destination">{{ label(task.note) }}</div>
    <div v-if="running" class="preview" role="status"><LoaderCircle :size="26" />正在生成{{ task.kind }}…</div>
    <div v-else-if="task.image" class="preview"><img :src="task.image" :alt="task.prompt" /></div>
    <label v-if="sticker && task.status === '生成失败'" class="retry">
      修改贴图描述
      <textarea v-model="task.prompt" rows="3" maxlength="500" />
    </label>
    <p v-else>{{ task.prompt }}</p>
    <label v-if="task.image && !sticker" class="r">
      <input v-model="task.remember" type="checkbox" :disabled="saving" />保存到自定义表情库
    </label>
    <small v-if="task.pos < 0">原位置附近的内容已变化，请重新选择插入位置。</small>
    <small v-else-if="task.image && sticker">确认后在原位置插入贴图，可拖动调节大小。</small>
    <small v-else-if="task.image">{{ task.remember ? '确认后插入原位置，并保存到表情库。' : '仅插入原位置，不加入表情库。' }}</small>
    <div v-if="task.error" role="alert">{{ task.error }}</div>
    <footer class="r">
      <button class="btn" :disabled="saving" @click="tasks.remove(task)">{{ running ? '停止生成' : '放弃' }}</button>
      <button v-if="running" class="btn primary" @click="minimize">后台运行</button>
      <template v-else>
        <button class="btn" :disabled="saving || !task.prompt.trim()" @click="tasks.generate(task)">重新生成</button>
        <button v-if="task.image && task.pos < 0" class="btn primary" @click="tasks.reposition(task)">重新选择位置</button>
        <button v-else-if="task.image" class="btn primary" :disabled="saving || task.note.readOnly" @click="tasks.confirm(task)">
          {{ saving ? '插入中…' : task.note.readOnly ? '笔记只读' : '确认插入' }}
        </button>
      </template>
    </footer>
  </dialog>
</template>

<style scoped>
.notebook dialog.emoji-task { width: min(380px, 94vw); padding: 20px; color: var(--ink) }
header, label, footer { gap: 8px }
header strong { font-size: 17px }
.destination { color: var(--muted); margin: 2px 0 12px; font-size: 13px }
.preview { display: grid; place-items: center; align-content: center; gap: 12px; min-height: 148px; border-radius: 12px; background: var(--hover) }
.preview img { width: 122px; height: 122px; object-fit: contain }
.sticker .preview { min-height: min(246px, 40vh); padding: 10px }
.sticker .preview img { width: 100%; height: min(226px, 38vh) }
p { overflow-wrap: anywhere; max-height: 6em; overflow-y: auto; margin: 12px 0 }
.retry { display: grid; font-size: 13px }
.retry textarea { resize: vertical; padding: 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--hover); color: var(--ink); font: inherit; line-height: 1.6 }
small, [role=alert] { display: block; margin-top: 8px }
[role=alert] { color: light-dark(#ae2727, #ff9999) }
footer { margin-top: 18px; justify-content: flex-end; flex-wrap: wrap }
footer button:first-child { margin-right: auto }
@media (prefers-reduced-motion: no-preference) { .preview svg { animation: spin 1s linear infinite } }
@keyframes spin { to { transform: rotate(360deg) } }
</style>
