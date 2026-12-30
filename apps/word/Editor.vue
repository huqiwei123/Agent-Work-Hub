<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { Editor, type JSONContent } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TableKit } from '@tiptap/extension-table'
import TextAlign from '@tiptap/extension-text-align'
import Image from '@tiptap/extension-image'
import { TextStyleKit } from '@tiptap/extension-text-style'
import Highlight from '@tiptap/extension-highlight'
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, ChevronDown, ChevronUp, Eraser, Highlighter,
  ImagePlus, Italic, Link2, List, ListOrdered, Redo2, Search, Strikethrough, Table2, Type, Underline, Undo2, X,
} from 'lucide-vue-next'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import { fail, notify } from '../../packages/sdk/desk'

const props = defineProps<{ model: JSONContent }>()
const emit = defineEmits<{ change: [value:JSONContent] }>()
const root = ref<HTMLElement>()
const editor = shallowRef<Editor>()
const image = ref<HTMLInputElement>()
const dialog = ref<'link' | 'table'>()
const url = ref('')
const rows = ref(3)
const cols = ref(3)
const zoom = ref(100)
const rev = ref(0)
const ed = computed(() => { void rev.value; return editor.value! })
const canUndo = computed(() => { void rev.value; return ed.value.can().undo() })
const canRedo = computed(() => { void rev.value; return ed.value.can().redo() })
const fonts = ['微软雅黑', '宋体', '黑体', '楷体', '仿宋', 'Arial', 'Calibri', 'Times New Roman', 'Georgia', 'Consolas']
const align = [['left', '左对齐', AlignLeft], ['center','居中', AlignCenter], ['right','右对齐', AlignRight], ['justify','两端对齐', AlignJustify]] as const
const marks = [['bold','加粗',Bold],['italic','斜体',Italic],['underline','下划线',Underline],['strike','删除线',Strikethrough]] as const
const searching = ref(false)
const term = ref('')
const replacement = ref('')
const searchBox = ref<HTMLInputElement>()
const printing = ref(false)
const docRev = ref(0)
const count = computed(() => { void docRev.value; return editor.value?.getText().replace(/\s/g,'').length ?? 0 })
const style = computed(() => { void rev.value; return ed.value?.getAttributes('textStyle') ?? {} })
const level = computed(() => { void rev.value; return ed.value?.getAttributes('heading').level ?? 0 })
function active(name:string, attrs?:object) {
  void rev.value
  return !!editor.value?.isActive(name,attrs)
}
function heading(event: Event) {
  const n = Number(value(event)) as 1 | 2 | 3 | 4 | 5 | 6
  const chain = ed.value.chain().focus()
  if (n) chain.setHeading({ level:n }).run()
  else chain.setParagraph().run()
}
function value(event:Event) { return (event.target as HTMLInputElement).value }
function insert() {
  if (dialog.value === 'table') ed.value.chain().focus().insertTable({ rows:rows.value, cols:cols.value, withHeaderRow:true }).run()
  else {
    const chain = ed.value.chain().focus().extendMarkRange('link')
    if (!url.value) chain.unsetLink().run()
    else if (!/^https?:\/\//i.test(url.value)) return notify('请输入 HTTP 或 HTTPS 网址。', true)
    else if (ed.value.state.selection.empty) chain.insertContent({ type:'text', text:url.value, marks:[{ type:'link', attrs:{href:url.value} }] }).run()
    else chain.setLink({ href:url.value }).run()
  }
  dialog.value = undefined
}
async function picture(file?: File) {
  if (image.value) image.value.value = ''
  if (!file) return
  try {
    if (!/^image\/(png|jpeg|gif)$/.test(file.type) || file.size > 6 * 1024 ** 2) throw Error('请选择 6 MiB 以内的 PNG、JPEG 或 GIF。')
    const reader = new FileReader()
    const src = await new Promise<string>((resolve,reject) => {
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(Error('图片读取失败'))
      reader.readAsDataURL(file)
    })
    editor.value?.chain().focus().setImage({ src, alt:file.name }).run()
  } catch (e) { fail(e) }
}
function find() {
  searching.value = true
  nextTick(() => searchBox.value?.select())
}
function matches() {
  const list: { from:number; to:number }[] = []
  const q = term.value
  if (!q) return list
  ed.value.state.doc.descendants((node,pos) => {
    if (!node.isTextblock) return
    // Keep one position per inline node so a match can span style changes.
    const t = node.textBetween(0,node.content.size,'','\uFFFC')
    for (let i = t.indexOf(q); i >= 0; i = t.indexOf(q, i + q.length))
      list.push({ from:pos + 1 + i, to:pos + 1 + i + q.length })
    return false
  })
  return list
}
function locate(back = false) {
  const list = matches()
  const { from,to } = ed.value.state.selection
  const hit = back ? list.reverse().find(r => r.to <= from) : list.find(r => r.from >= to)
  if (!list.length) return notify('没有找到匹配的文字')
  ed.value.chain().focus().setTextSelection(hit ?? list[0]).scrollIntoView().run()
}
function replace(all = false) {
  const { view, state } = ed.value
  const results = matches()
  if (!results.length) return notify('没有找到匹配的文字')
  const tr = state.tr
  const chosen = all ? results.reverse() : [results.find(r => r.from >= state.selection.from) ?? results[0]]
  for (const item of chosen) tr.insertText(replacement.value, item.from, item.to)
  view.dispatch(tr)
  notify('已替换 ' + chosen.length + ' 处')
}
function keys(e:KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && ['f','h'].includes(e.key.toLowerCase())) {
    e.preventDefault()
    find()
  }
  if (e.key === 'Escape') searching.value = false
}
onMounted(() => {
  editor.value = new Editor({
    element:root.value!, content:props.model, autofocus:'start',
    extensions:[
      StarterKit.configure({ link:{ openOnClick:false, autolink:false }, codeBlock:false, horizontalRule:false }),
      TextStyleKit, TextAlign.configure({ types:['heading','paragraph'] }),
      Highlight.configure({ multicolor:true }), TableKit.configure({ table:{ resizable:true } }),
      Image.configure({ inline:true, allowBase64:true }),
    ],
    editorProps:{
      attributes:{ 'aria-label':'文档正文', role:'textbox', 'aria-multiline':'true', spellcheck:'false' },
      handlePaste(_,event) {
        const file = event.clipboardData?.files[0]
        if (!file?.type.startsWith('image/')) return false
        void picture(file)
        return true
      },
    },
    onTransaction:() => rev.value++,
    onUpdate:({ editor }) => {
      docRev.value++
      emit('change',editor.getJSON())
    },
  })
  window.addEventListener('keydown',keys)
})
onUnmounted(() => { editor.value?.destroy(); window.removeEventListener('keydown',keys) })
defineExpose({
  commit() {},
  prepare(value:boolean) { printing.value = value },
  async output(plain:boolean) {
    if (plain) return ed.value.getText()
    const model = ed.value.getJSON()
    return (await import('./export')).toDocx(model)
  },
})
</script>
<template>
  <div v-if="editor" class="ribbon" role="toolbar" aria-label="文档工具">
    <div class="ribbon-group">
      <button title="撤销" :disabled="!canUndo" @click="ed.chain().focus().undo().run()"><Undo2 /></button>
      <button title="重做" :disabled="!canRedo" @click="ed.chain().focus().redo().run()"><Redo2 /></button>
    </div>
    <div class="ribbon-group">
      <select aria-label="段落样式" :value="level" @change="heading">
        <option value="0">正文</option><option v-for="n of 6" :key="n" :value="n">标题 {{ n }}</option>
      </select>
      <select aria-label="字体" :value="style.fontFamily || ''" @change="value($event) ? ed.chain().focus().setFontFamily(value($event)).run() : ed.chain().focus().unsetFontFamily().run()">
        <option value="">默认字体</option><option v-for="font of fonts" :key="font">{{ font }}</option>
      </select>
      <select aria-label="字号" :value="style.fontSize || ''" @change="value($event) ? ed.chain().focus().setFontSize(value($event)).run() : ed.chain().focus().unsetFontSize().run()">
        <option value="">字号</option><option v-for="n of [8,9,10,10.5,11,12,14,16,18,20,22,24,28,32,36,48,72]" :key="n" :value="n+'pt'">{{ n }}</option>
      </select>
    </div>
    <div class="ribbon-group">
      <button v-for="[mark,label,icon] of marks" :key="mark" :title="label" :aria-pressed="active(mark)" @click="ed.chain().focus().toggleMark(mark).run()"><component :is="icon" /></button>
      <label class="color" title="文字颜色" :style="{ '--swatch':style.color || '#265dc6' }"><Type /><input type="color" aria-label="文字颜色" :value="style.color || '#265dc6'" @change="ed.chain().focus().setColor(value($event)).run()" /></label>
      <button title="高亮" :aria-pressed="active('highlight')" @click="ed.chain().focus().toggleHighlight({ color:'#ffea88' }).run()"><Highlighter /></button>
      <button title="清除格式" @click="ed.chain().focus().unsetAllMarks().clearNodes().run()"><Eraser /></button>
    </div>
    <div class="ribbon-group">
      <button v-for="[a,label,icon] of align" :key="a" :title="label" :aria-pressed="ed.isActive({textAlign:a})" @click="ed.chain().focus().setTextAlign(a).run()"><component :is="icon" /></button>
      <select aria-label="行距" :value="style.lineHeight || ''" @change="ed.chain().focus().setLineHeight(value($event)).run()">
        <option disabled value="">行距</option><option v-for="n of [1,1.15,1.5,2,2.5,3]" :key="n" :value="String(n)">{{ n }}</option>
      </select>
      <button title="项目符号" :aria-pressed="active('bulletList')" @click="ed.chain().focus().toggleBulletList().run()"><List /></button>
      <button title="编号列表" :aria-pressed="active('orderedList')" @click="ed.chain().focus().toggleOrderedList().run()"><ListOrdered /></button>
    </div>
    <div class="ribbon-group">
      <button title="插入链接" @click="url = ed.getAttributes('link').href || ''; dialog = 'link'"><Link2 /></button>
      <button title="插入表格" @click="dialog = 'table'"><Table2 />表格</button>
      <input ref="image" hidden type="file" accept="image/png,image/jpeg,image/gif" @change="picture(image?.files?.[0])" />
      <button title="插入图片" @click="image?.click()"><ImagePlus />图片</button>
      <button title="查找和替换" @click="find"><Search /></button>
    </div>
    <div v-if="active('table')" class="ribbon-group">
      <button @click="ed.chain().focus().addRowAfter().run()">加行</button>
      <button @click="ed.chain().focus().addColumnAfter().run()">加列</button>
      <button @click="ed.chain().focus().deleteRow().run()">删行</button>
      <button @click="ed.chain().focus().deleteColumn().run()">删列</button>
      <button @click="ed.chain().focus().mergeOrSplit().run()">合并 / 拆分</button>
      <button @click="ed.chain().focus().deleteTable().run()">删除表格</button>
    </div>
  </div>
  <div v-if="searching" class="ribbon word-search">
    <input ref="searchBox" v-model="term" placeholder="查找文字" @keydown.enter="locate()" />
    <button title="上一处" @click="locate(true)"><ChevronUp /></button>
    <button title="下一处" @click="locate()"><ChevronDown /></button>
    <input v-model="replacement" placeholder="替换为" />
    <button @click="replace()">替换</button><button @click="replace(true)">全部替换</button>
    <button title="关闭查找" @click="searching = false"><X /></button>
  </div>
  <div class="page-area">
    <div ref="root" class="manuscript" :style="{ zoom:printing ? 1 : zoom / 100 }"></div>
  </div>
  <footer class="office-status">
    <span>{{ count }} 字符</span><span v-if="editor && !ed.state.selection.empty">已选 {{ ed.state.selection.to - ed.state.selection.from }}</span>
    <span class="grow"></span><button @click="zoom = 100">{{ zoom }}%</button>
    <input v-model.number="zoom" aria-label="缩放" type="range" min="50" max="180" step="5" />
  </footer>
  <DeskDialog v-if="dialog" :title="dialog === 'link' ? '插入链接' : '插入表格'" submit="确定" @close="dialog = undefined" @submit="insert">
    <input v-if="dialog === 'link'" v-model.trim="url" type="url" placeholder="https://" autofocus />
    <template v-else>
      <label>行数<input v-model.number="rows" type="number" min="1" max="100" required /></label>
      <label>列数<input v-model.number="cols" type="number" min="1" max="20" required /></label>
    </template>
  </DeskDialog>
</template>
