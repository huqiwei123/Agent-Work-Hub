<script setup lang="ts">
import { ref } from 'vue'
import { MessageSquareText, Pencil, Trash2 } from 'lucide-vue-next'
import type { NotebookAnnotations } from '../../packages/shared/creative'
import { call, useHub } from './store'

const { annotations } = defineProps<{ annotations?: NotebookAnnotations }>()
const s = useHub()
const removing = ref('')
function send(action: 'edit' | 'delete' | 'jump', id: string) {
  if (action === 'delete' && removing.value !== id) {
    removing.value = id
    return
  }
  removing.value = ''
  void call('tell', 'notebook', 'notebook-annotation', { noteId: annotations?.noteId, id, action }).catch(s.fail)
}
</script>

<template>
  <p v-if="!annotations" class="hint">打开一篇笔记查看批注</p>
  <section v-else>
    <h3 class="r">{{ annotations.title }}<span>{{ annotations.entries.length }}</span></h3>
    <p v-if="!annotations.entries.length" class="hint">
      <MessageSquareText :size="24" />{{ annotations.readOnly ? '暂无批注' : '选中文字或图片后，点击工具栏或右键菜单中的「添加批注」' }}
    </p>
    <div v-for="(entry, i) in annotations.entries" :id="'annotation-' + entry.id" :key="entry.id" class="entry">
      <div class="r">
        <small>批注 {{ i + 1 }}</small>
        <button v-if="!annotations.readOnly" title="编辑批注" @click="send('edit', entry.id)"><Pencil :size="14" /></button>
        <button v-if="!annotations.readOnly" class="remove" title="删除批注" @blur="removing = ''" @keydown.esc="removing = ''" @click="send('delete', entry.id)">
          <template v-if="removing === entry.id">确认删除</template>
          <Trash2 v-else :size="14" />
        </button>
      </div>
      <button class="quote" title="定位到正文" @click="send('jump', entry.id)">
        <img v-if="entry.image" :src="entry.image" alt="批注图片" />{{ entry.text || (entry.image ? '' : '图片') }}
      </button>
      <p v-if="entry.comment">{{ entry.comment }}</p>
    </div>
  </section>
</template>

<style scoped>
section { padding: 4px 6px; overflow-wrap: anywhere }
h3 { margin: 0 0 8px; font-size: 15px; line-height: 1.6; justify-content: space-between; gap: 10px }
h3 span { color: var(--secondary); font-size: 12px; background: color-mix(in srgb, var(--secondary) 9%, transparent); padding: 1px 8px; border-radius: 10px }
.entry { padding: 10px 0 15px; border-bottom: 1px solid var(--border); scroll-margin-block: 10px }
.entry:last-child { border: 0 }
small { flex: 1; color: var(--muted); font-size: 12px }
.r button { color: var(--secondary); padding: 6px; border-radius: 7px; display: flex; font-size: 12px }
.r button:hover { color: var(--blue); background: color-mix(in srgb, var(--blue) 9%, transparent) }
.r .remove:hover { color: light-dark(#b92b30, #ffa3a3) }
.quote, p { margin: 6px 0 0; white-space: pre-wrap; line-height: 1.65; user-select: text }
.quote {
  display: block; text-align: left; width: 100%; padding: 8px 12px; font-size: 13px; color: var(--secondary);
  background: #e7ac1914; border-left: 3px solid #d9a33b; border-radius: 0 8px 8px 0; overflow-wrap: anywhere;
}
.quote:hover { background: #e7ac1926 }
img { display: block; max-width: 100%; max-height: 90px; border-radius: 6px }
.hint { text-align: center; color: var(--muted); padding: 24px 12px; font-size: 13px }
.hint svg { display: block; margin: 0 auto 10px }
</style>
