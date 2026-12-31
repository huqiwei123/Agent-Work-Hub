<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { MessageSquarePlus, Pencil, Trash2, X } from 'lucide-vue-next'
import type { TextComment } from './comments'

const props = defineProps<{items:TextComment[];current?:string;canAdd:boolean}>()
const emit = defineEmits<{close:[];edit:[item?:TextComment];remove:[item:TextComment];select:[item:TextComment]}>()
const root = ref<HTMLElement>()
watch(()=>props.current,()=>nextTick(()=>{
  root.value?.querySelector('[aria-current=true]')?.scrollIntoView({block:'nearest'})
}),{immediate:true})
</script>
<template>
  <aside ref="root" class="word-comments" aria-label="文档批注">
    <div class="line">
      <b class="grow">批注 {{ items.length }}</b>
      <button title="添加批注" class="icon-btn" :disabled="!canAdd" @click="emit('edit')"><MessageSquarePlus /></button>
      <button title="关闭批注" class="icon-btn" @click="emit('close')"><X /></button>
    </div>
    <div class="comments-list">
      <p v-if="!items.length">选中文字后可添加批注。</p>
      <article v-for="item in items" :key="item.id" :aria-current="item.id===current">
        <div class="line">
          <b class="grow cut">{{ item.author || '作者' }}</b>
          <button title="编辑批注" class="icon-btn" @click="emit('edit',item)"><Pencil /></button>
          <button title="删除批注" class="icon-btn" @click="emit('remove',item)"><Trash2 /></button>
        </div>
        <button class="comment-content" @click="emit('select',item)">
          <span>{{ item.quote }}</span>
          <p>{{ item.text }}</p>
        </button>
      </article>
    </div>
  </aside>
</template>
<style scoped>
.word-comments { display:flex; flex-direction:column; width:clamp(212px,24%,320px); background:var(--ground); border-left:1px solid var(--border); padding:8px 10px }
.word-comments > .line { padding:0 0 6px 6px }
.comments-list { overflow:auto; min-height:0; flex:1 }
.comments-list > p { color:var(--muted); padding:12px 6px }
article { border:1px solid var(--border); padding:4px 10px 12px; border-radius:10px; margin-bottom:8px; background:var(--paper) }
article[aria-current=true] { border-color:var(--blue); box-shadow:inset 3px 0 var(--blue) }
article .icon-btn { width:28px; height:28px }
.comment-content { text-align:left; width:100%; display:block; overflow-wrap:anywhere }
.comment-content span { display:block; color:var(--muted); padding-left:8px; margin:6px 0 8px; border-left:2px solid #e1bb48; font-size:12px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.comment-content p { white-space:pre-wrap; line-height:1.6; user-select:text }
@media(max-width:760px) {
  .word-comments { position:absolute; inset:0 0 0 auto; z-index:6; width:min(280px,78%); box-shadow:-3px 0 12px #20305214 }
}
@media print { .word-comments { display:none !important } }
</style>
