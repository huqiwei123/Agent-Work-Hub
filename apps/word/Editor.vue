<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { Editor, type JSONContent } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TableKit } from '@tiptap/extension-table'
import TextAlign from '@tiptap/extension-text-align'
import Image from '@tiptap/extension-image'
import { TextStyleKit } from '@tiptap/extension-text-style'
import Highlight from '@tiptap/extension-highlight'
import { watch, type CSSProperties } from 'vue'
import type { Mark } from '@tiptap/pm/model'
import { closeHistory } from '@tiptap/pm/history'
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, ChevronDown, ChevronUp, Eraser, Highlighter,
  ImagePlus, MessageSquare, MessageSquarePlus, IndentDecrease, IndentIncrease, Italic, Link2, List, ListOrdered, ListTree, PaintBucket,
  Paintbrush, PanelTop, Pilcrow, ScissorsLineDashed, Search, Strikethrough, Subscript as SubIcon,
  Superscript as SuperIcon, Table2, Type, Underline, X,
} from 'lucide-vue-next'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import { fail, notify } from '../../packages/sdk/desk'
import Ribbon from '../../packages/office/Ribbon.vue'
import Zoom from '../../packages/office/Zoom.vue'
import FontDialog from './FontDialog.vue'
import FontSize from '../../packages/office/FontSize.vue'
import { nextSize,pointsFor } from '../../packages/office/fontSizes'
import { useZoom } from '../../packages/office/zoom'
import ResizeGuide from '../../packages/office/ResizeGuide.vue'
import ContextMenu from '../../packages/office/ContextMenu.vue'
import { useResizeGuide } from '../../packages/office/resize'
import { Find, wordFind, navigateHit, replaceText, search } from './find'
import { Formatting, PageBreak, Subscript, Superscript, changeLayout, formatParagraphs, indent, pageBreak, syncSelection, type ParagraphFormat } from './format'
import { margins, normalizeDocument, pageLayout, papers, plainText, statistics, type Page } from './layout'
import { Pages, usePages, usePageNavigation } from './pages'
import { changeRowHeight, currentRow, equalColumns, rowEdge } from './table'
import ParagraphDialog from './ParagraphDialog.vue'
import PageDialog from './PageDialog.vue'
import { annotate, Comment, comments, type TextComment } from './comments'
import Comments from './Comments.vue'
import Ruler from './Ruler.vue'

const props = defineProps<{ model: JSONContent }>()
const emit = defineEmits<{ change: [value:JSONContent] }>()
const editor = shallowRef<Editor>()
const image = ref<HTMLInputElement>()
const dialog = ref<'link'|'table'|'paragraph'|'page'|'row'|'counts'|'image'|'font'|'goto'>()
const pageNumber=ref(1)
const pageField=ref<'header'|'footer'>()
const pane = ref<HTMLElement>()
const ribbon = ref('开始')
const outline = ref(false)
const ruler = ref(true)
const showMarks = ref(false)
const withHeader = ref(true)
const linkText = ref('')
const alt = ref('')
const imageWidth = ref(200)
const rowSize = ref(32)
const printing = ref(false)
const docRev = ref(0)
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
const page = computed(()=>{ void docRev.value; return pageLayout(editor.value?.state.doc.attrs.page ?? props.model.attrs?.page) })
const { root,style:pageStyle,count:pages,breaks,size,schedule } = usePages(editor,page,zoom,docRev,printing)
const { guide,start } = useResizeGuide()
const zoomWheel = useZoom(zoom,{viewport:pane,content:()=>root.value?.parentElement,min:35})
const marks = [['bold','加粗',Bold],['italic','斜体',Italic],['underline','下划线',Underline],['strike','删除线',Strikethrough],
  ['superscript','上标',SuperIcon],['subscript','下标',SubIcon]] as const
const searching = ref(false)
const term = ref('')
const replacement = ref('')
const searchBox = ref<HTMLInputElement>()
const matchCase = ref(false)
const whole = ref(false)
const hits = computed(()=>{void rev.value; return editor.value && wordFind.getState(editor.value.state)})
const counts = computed(()=>{
  void docRev.value
  if (!editor.value) return {words:0,chars:0,spaces:0,paragraphs:0}
  let paragraphs = 0
  editor.value.state.doc.descendants(node=>{ if (node.isTextblock) { paragraphs++; return false } })
  return {...statistics(editor.value.getText()),paragraphs}
})
const selected = computed(()=>{
  void rev.value
  const state = editor.value?.state
  if (!state || state.selection.empty) return
  const {from,to} = state.selection
  return statistics(state.doc.textBetween(from,to,'\n'))
})
const reviewing = ref(false)
const editingComment = ref(false)
const commentText = ref('')
const commentTarget = shallowRef<TextComment>()
const annotations = computed(()=>{
  void docRev.value
  return editor.value ? comments(editor.value.state.doc) : []
})
const currentComment = computed(()=>{
  void rev.value
  const from = editor.value?.state.selection.from
  return from!=null ? annotations.value.find(c=>c.from<=from && c.to>=from)?.id : undefined
})
function editComment(target?:TextComment) {
  if (!target && !selected.value?.chars) return notify('请先选中要批注的文字。')
  commentTarget.value = target
  commentText.value = target?.text ?? ''
  editingComment.value = true
}
function saveComment() {
  if (!commentText.value.trim()) return
  annotate(ed.value,commentText.value,commentTarget.value)
  reviewing.value = true
  editingComment.value = false
  ed.value.commands.focus()
}
function revealComment(item:TextComment) {
  ed.value.chain().focus().setTextSelection({from:item.from,to:item.to}).scrollIntoView().run()
}
function removeComment(item:TextComment) {
  annotate(ed.value,'',item)
  ed.value.commands.focus()
}
function clearFormat() {
  const chain = ed.value.chain().focus()
  for (const name of Object.keys(ed.value.schema.marks)) if (name!=='wordComment') chain.unsetMark(name)
  chain.clearNodes().resetAttributes('paragraph',['textAlign','lineSpacing','linePoints','atLeast','keepLines','keepNext','indent','rightIndent','firstLine','before','after']).run()
}
const headings = computed(()=>{
  void docRev.value
  const list:{title:string;pos:number;level:number}[] = []
  editor.value?.state.doc.descendants((node,pos)=>{
    if (node.type.name==='heading') list.push({title:node.textContent || '未命名标题',level:node.attrs.level,pos:pos+1})
  })
  return list
})
const currentHeading = computed(()=>{ void rev.value;return headings.value.findLast(h=>h.pos<=ed.value.state.selection.from)?.pos })
const {currentPage,scrollPage,goToPage}=usePageNavigation(editor,pane,breaks,rev)
function showGoTo() {
  pageNumber.value=currentPage.value
  dialog.value='goto'
}
function showPage(field?:'header'|'footer') {
  pageField.value=field
  dialog.value='page'
}
const paragraph = computed<ParagraphFormat>(()=>{
  void rev.value
  const a = editor.value?.state.selection.$from.parent.attrs ?? {}
  return {
    textAlign:a.textAlign || 'left',indent:a.indent ?? 0,rightIndent:a.rightIndent ?? 0,firstLine:a.firstLine ?? 0,
    before:a.before ?? 0,after:a.after ?? 6,lineSpacing:a.lineSpacing ?? 1.5,
    linePoints:a.linePoints ?? null,atLeast:!!a.atLeast,keepNext:!!a.keepNext,keepLines:!!a.keepLines,
  }
})
const em = computed(()=>{
  void rev.value
  const editor = ed.value
  const { $from } = editor.state.selection
  const node = $from.depth ? editor.view.nodeDOM($from.before()) : null
  return node instanceof HTMLElement ? parseFloat(getComputedStyle(node).fontSize) : 16
})
const tableCell = computed(()=>{
  void rev.value
  return editor.value?.getAttributes(active('tableHeader') ? 'tableHeader' : 'tableCell') ?? {}
})
const tabs = computed(()=>['开始','插入','布局','审阅','视图',...(active('table') ? ['表格工具'] : []),...(active('image') ? ['图片工具'] : [])])
watch(tabs,values=>{ if (!values.includes(ribbon.value)) ribbon.value='开始' })
const style = computed(() => { void rev.value; return ed.value?.getAttributes('textStyle') ?? {} })
const fontSize = computed(()=>pointsFor(style.value.fontSize,Math.round(em.value*1.5)/2))
function setFontSize(n?:number) {
  const chain = ed.value.chain()
  if (n) chain.setFontSize(n+'pt').run()
  else chain.unsetFontSize().run()
  ed.value.view.focus()
}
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
function dateTime(time=false) {
  const now=new Date()
  const text=time ? now.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})
    : now.getFullYear()+'年'+(now.getMonth()+1)+'月'+now.getDate()+'日'
  ed.value.chain().focus().insertContent(text).run()
}
function openLink() {
  const {state} = ed.value
  const {from,to} = state.selection
  url.value = ed.value.getAttributes('link').href || ''
  linkText.value = state.doc.textBetween(from,to,' ')
  dialog.value = 'link'
}
function insert() {
  const editor = ed.value
  if (dialog.value==='table') {
    editor.chain().focus().insertTable({rows:rows.value,cols:cols.value,withHeaderRow:withHeader.value}).run()
    ribbon.value = '表格工具'
  } else if (dialog.value==='row') {
    const pos = currentRow(editor)
    if (pos>=0) changeRowHeight(editor,pos,Math.round(rowSize.value*4/3))
  } else if (dialog.value==='image') {
    sizeImage(imageWidth.value,alt.value)
  } else if (dialog.value==='link') {
    const chain = editor.chain().focus().extendMarkRange('link')
    if (!url.value) chain.unsetLink().run()
    else if (!/^https?:\/\//i.test(url.value) || !URL.canParse(url.value)) return notify('请输入 HTTP 或 HTTPS 网址。',true)
    else if (editor.state.selection.empty && !editor.isActive('link'))
      chain.insertContent({type:'text',text:linkText.value.trim() || url.value,marks:[{type:'link',attrs:{href:url.value}}]}).run()
    else chain.setLink({href:url.value}).run()
  }
  dialog.value = undefined
}
function setParagraph(value:ParagraphFormat) { dialog.value=undefined; formatParagraphs(ed.value,value) }
function setPage(value:Partial<Page>) { dialog.value=undefined; changeLayout(ed.value,{...page.value,...value}) }
function showHeight() {
  const pos = currentRow(ed.value)
  if (pos<0) return
  const row = ed.value.view.nodeDOM(pos) as HTMLElement
  rowSize.value = Math.round(row.getBoundingClientRect().height*75/zoom.value)
  dialog.value = 'row'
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
  const {doc,selection} = ed.value.state
  const text = doc.textBetween(selection.from,selection.to,'\n')
  if (text && text.length<=200 && !text.includes('\n')) term.value = text
  searching.value = true
  nextTick(()=>searchBox.value?.select())
}
watch([term,searching,matchCase,whole],()=>{
  if (!editor.value) return
  search(editor.value,{term:searching.value ? term.value : '',matchCase:matchCase.value,whole:whole.value})
  nextTick(()=>{
    const current = root.value?.querySelector('.word-match.current')
    if (current) current.scrollIntoView({block:'nearest'})
  })
},{flush:'post'})
function closeSearch() { searching.value=false; ed.value.commands.focus() }
function replace(all=false) {
  const n = replaceText(ed.value,replacement.value,all)
  if (all && n) notify('已替换 '+n+' 处')
}
const paint = shallowRef<{marks:readonly Mark[];paragraph?:ParagraphFormat;repeat:boolean}>()
function painter(repeat=false) {
  if (paint.value && !repeat) { paint.value=undefined; return }
  const {selection} = ed.value.state
  const start = selection.$from
  paint.value = {
    repeat,
    marks:(start.nodeAfter?.marks ?? start.marks()).filter(mark=>!['link','wordComment'].includes(mark.type.name)),
    paragraph:selection.empty || selection.$from.parent!==selection.$to.parent ? paragraph.value : undefined,
  }
  ed.value.commands.focus()
}
function paintSelection() {
  if (!paint.value) return
  syncSelection(ed.value.view)
  const { state,view } = ed.value
  const { from,to } = state.selection
  const source = paint.value
  if (from===to && !source.paragraph) return
  const tr = closeHistory(state.tr)
  for (const mark of Object.values(state.schema.marks)) if (!['link','wordComment'].includes(mark.name)) tr.removeMark(from,to,mark)
  for (const mark of source.marks) tr.addMark(from,to,mark)
  if (source.paragraph) state.doc.nodesBetween(from,to,(node,pos)=>{
    if (node.isTextblock) for (const [name,value] of Object.entries(source.paragraph!))
      tr.setNodeAttribute(pos,name,value)
  })
  view.dispatch(tr)
  if (!source.repeat) paint.value = undefined
}
const edgeCursor = ref(false)
function tableMove(event:PointerEvent) {
  if (event.buttons) return
  edgeCursor.value = !!rowEdge(ed.value,event,zoom.value)
}
function tableDown(event:PointerEvent) {
  if (event.button || !event.isPrimary) return
  const edge = rowEdge(ed.value,event,zoom.value)
  if (!edge) return
  start(event,{
    axis:'y',size:edge.height,zoom:zoom.value/100,anchor:edge.bottom,
    limit:n=>Math.max(16,Math.min(1400,Math.round(n))),
    label:n=>'行高 '+Math.round(n*.75*10)/10+' 磅',
    commit:n=>changeRowHeight(ed.value,edge.pos,n),
  })
}
function resetHeight(e:MouseEvent) {
  if (e.target instanceof HTMLImageElement) {
    e.preventDefault()
    e.stopPropagation()
    ed.value.commands.setNodeSelection(ed.value.view.posAtDOM(e.target,0))
    imageDialog()
    return
  }
  const edge = rowEdge(ed.value,e,zoom.value)
  if (!edge) return
  e.preventDefault()
  e.stopPropagation()
  changeRowHeight(ed.value,edge.pos,null)
}
const menu = ref<{x:number;y:number}>()
function context(e:MouseEvent) {
  if (!(e.target as Element).closest('td,th')) return
  e.preventDefault()
  const editor = ed.value
  const point = editor.view.posAtCoords({left:e.clientX,top:e.clientY})
  if (point && (point.pos<editor.state.selection.from || point.pos>editor.state.selection.to))
    editor.commands.setTextSelection(point.pos)
  menu.value = {x:e.clientX,y:e.clientY}
}
const imageHandle = shallowRef<CSSProperties>()
function selectedImage() {
  const ed = editor.value
  const element = ed && ed.isActive('image') && ed.view.nodeDOM(ed.state.selection.from)
  if (element instanceof HTMLImageElement) return element
}
function positionHandle() {
  const img = selectedImage()
  if (!img || !root.value || !img.offsetWidth) { imageHandle.value=undefined; return }
  const bounds = img.getBoundingClientRect()
  const box = root.value.getBoundingClientRect()
  const scale = zoom.value/100
  imageHandle.value = {left:(bounds.right-box.left)/scale-6+'px',top:(bounds.bottom-box.top)/scale-6+'px'}
}
watch([rev,zoom,breaks],positionHandle,{flush:'post'})
function sizeImage(width:number|null,description?:string) {
  const {state,view} = ed.value
  const pos = state.selection.from
  if (state.doc.nodeAt(pos)?.type.name!=='image') return
  const tr = closeHistory(state.tr).setNodeAttribute(pos,'width',width).setNodeAttribute(pos,'height',null)
  if (description!==undefined) tr.setNodeAttribute(pos,'alt',description)
  view.dispatch(tr)
  view.focus()
}
function startImageResize(event:PointerEvent) {
  const image = selectedImage()
  if (!image) return
  start(event,{
    axis:'x',size:image.offsetWidth,zoom:zoom.value/100,
    limit:n=>Math.min(Math.round(size.value.bodyWidth),Math.max(24,Math.round(n))),
    label:n=>'宽度 '+Math.round(n/96*254)/10+' 毫米',
    commit:width=>sizeImage(width),
  })
}
function imageDialog() {
  const img = selectedImage()
  if (!img) return
  imageWidth.value = img.offsetWidth
  alt.value = img.alt
  dialog.value = 'image'
}
function fitPage() {
  zoom.value = Math.max(35,Math.min(200, Math.floor((pane.value!.clientWidth-44)*25.4/96/size.value.width*100)))
}
function keys(e:KeyboardEvent) {
  if (e.isComposing || document.querySelector('dialog[open]')) return
  const k = e.key.toLowerCase()
  if (((e.ctrlKey || e.metaKey) && k==='g') || e.key==='F5') {
    e.preventDefault()
    showGoTo()
    return
  }
  if (e.altKey && e.shiftKey && !e.ctrlKey && ed.value.view.hasFocus() && (k==='d' || k==='t')) {
    e.preventDefault()
    dateTime(k==='t')
    return
  }
  if ((e.ctrlKey || e.metaKey) && ed.value.view.hasFocus() && !e.altKey) {
    if (e.shiftKey && e.code==='Digit8') { e.preventDefault(); showMarks.value=!showMarks.value; return }
    const step = e.code==='BracketLeft' ? -1 : e.code==='BracketRight' ? 1 : 0
    const preset = e.shiftKey && (e.code==='Comma' || e.code==='Period')
    if (step || preset) {
      e.preventDefault()
      setFontSize(nextSize(fontSize.value,step || (e.code==='Comma' ? -1 : 1),!!step))
      return
    }
    if (k==='d' && !e.shiftKey) { e.preventDefault(); dialog.value='font'; return }
  }
  if ((e.ctrlKey || e.metaKey) && e.altKey && k==='m') { e.preventDefault(); editComment(); return }
  if ((e.ctrlKey || e.metaKey) && ['f','h','k'].includes(k)) {
    e.preventDefault()
    if (k==='k') openLink()
    else find()
  }
  if (k==='escape') {
    if (paint.value) paint.value=undefined
    else if (searching.value) closeSearch()
    else if (reviewing.value) reviewing.value=false
    else outline.value=false
  }
}
onMounted(() => {
  editor.value = new Editor({
    element:root.value!,content:normalizeDocument(props.model),autofocus:'start',
    extensions:[
      StarterKit.configure({ link:{ openOnClick:false, autolink:false },codeBlock:false,horizontalRule:false }),
      TextStyleKit.configure({ lineHeight:false }),TextAlign.configure({types:['heading','paragraph']}),
      Highlight.configure({multicolor:true}),TableKit.configure({table:{resizable:true,cellMinWidth:38}}),
      Image.configure({inline:true,allowBase64:true}),Formatting,PageBreak,Superscript,Subscript,Find,Pages,Comment,
    ],
    editorProps:{
      attributes:{'aria-label':'文档正文',role:'textbox','aria-multiline':'true',spellcheck:'false'},
      handleDOMEvents:{
        blur:syncSelection,
        keyup:(view,event)=>event.shiftKey && syncSelection(view),
      },
      handleClick(_,__,event) {
        if ((event.target as Element)?.closest('.commented')) reviewing.value=true
        return false
      },
      handlePaste(_,event) {
        const file = event.clipboardData?.files[0]
        if (!file?.type.startsWith('image/')) return false
        void picture(file)
        return true
      },
    },
    onTransaction:()=>rev.value++,
    onUpdate:({editor})=>{
      docRev.value++
      emit('change',editor.getJSON())
    },
  })
  window.addEventListener('keydown',keys)
  schedule()
})
onUnmounted(()=>{editor.value?.destroy(); window.removeEventListener('keydown',keys)})
defineExpose({
  commit() {},
  prepare(value:boolean) { printing.value = value },
  async output(plain:boolean) {
    const model = ed.value.getJSON()
    if (plain) return plainText(model)
    return (await import('./export')).toDocx(model)
  },
})
</script>

<template>
  <Ribbon v-if="editor" v-model="ribbon" :tabs="tabs" name="文档工具" :undo="canUndo" :redo="canRedo"
    @undo="ed.chain().focus().undo().run()" @redo="ed.chain().focus().redo().run()">
    <template #quick>
      <button title="导航窗格" :aria-pressed="outline" @click="outline=!outline"><ListTree /><span class="command-label">大纲</span></button>
      <button title="插入表格" @click="dialog='table'"><Table2 /><span class="command-label">表格</span></button>
      <button title="插入图片" @click="image?.click()"><ImagePlus /><span class="command-label">图片</span></button>
      <button title="显示批注" :aria-pressed="reviewing" @click="reviewing=!reviewing"><MessageSquare /><span class="command-label">批注{{ annotations.length || '' }}</span></button>
      <button title="查找和替换" :aria-pressed="searching" @click="find"><Search /><span class="command-label">查找</span></button>
    </template>
    <template v-if="ribbon==='开始'">
      <div class="ribbon-group">
        <button title="格式刷" :aria-pressed="!!paint" @click="painter()" @dblclick="painter(true)"><Paintbrush /></button>
        <select aria-label="段落样式" :value="level" @change="heading">
          <option value="0">正文</option><option v-for="n of 6" :key="n" :value="n">标题 {{ n }}</option>
        </select>
        <select aria-label="字体" :value="style.fontFamily || ''" @change="value($event) ? ed.chain().focus().setFontFamily(value($event)).run() : ed.chain().focus().unsetFontFamily().run()">
          <option value="">默认字体</option>
          <option v-if="style.fontFamily && !fonts.includes(style.fontFamily)">{{ style.fontFamily }}</option>
          <option v-for="font of fonts" :key="font">{{ font }}</option>
        </select>
        <FontSize word :size="fontSize" @set="setFontSize" @cancel="ed.commands.focus()" />
        <button title="字体设置 (Ctrl+D)" @click="dialog='font'">字体</button>
      </div>
      <div class="ribbon-group">
        <button v-for="[mark,label,icon] of marks" :key="mark" :title="label" :aria-pressed="active(mark)" @click="ed.chain().focus().toggleMark(mark).run()"><component :is="icon" /></button>
      <label class="color" title="文字颜色" :style="{ '--swatch':style.color || '#265dc6' }"><Type /><input type="color" aria-label="文字颜色" :value="style.color || '#265dc6'" @change="ed.chain().focus().setColor(value($event)).run()" /></label>
      <button title="高亮" :aria-pressed="active('highlight')" @click="ed.chain().focus().toggleHighlight({ color:'#ffea88' }).run()"><Highlighter /></button>
        <button title="清除格式" @click="clearFormat"><Eraser /></button>
      </div>
      <div class="ribbon-group">
        <button v-for="[a,label,icon] of align" :key="a" :title="label" :aria-pressed="paragraph.textAlign===a" @click="ed.chain().focus().setTextAlign(a).run()"><component :is="icon" /></button>
        <select aria-label="行距" :value="paragraph.linePoints ? 'points' : paragraph.lineSpacing" @change="formatParagraphs(ed,{lineSpacing:Number(value($event))})">
          <option v-if="paragraph.linePoints" value="points" disabled>{{ paragraph.linePoints }} 磅</option>
          <option v-for="n of [...new Set([1,1.15,1.5,2,2.5,3,paragraph.lineSpacing])]" :key="n" :value="n">{{ n }} 倍</option>
        </select>
        <button title="减少缩进" @click="indent(ed,-1)"><IndentDecrease /></button>
        <button title="增加缩进" @click="indent(ed,1)"><IndentIncrease /></button>
        <button title="段落设置" @click="dialog='paragraph'">段落</button>
      </div>
      <div class="ribbon-group">
        <button title="项目符号" :aria-pressed="active('bulletList')" @click="ed.chain().focus().toggleBulletList().run()"><List /></button>
        <button title="编号列表" :aria-pressed="active('orderedList')" @click="ed.chain().focus().toggleOrderedList().run()"><ListOrdered /></button>
        <button title="插入链接" :aria-pressed="active('link')" @click="openLink"><Link2 /></button>
      </div>
    </template>
    <template v-else-if="ribbon==='插入'">
      <div class="ribbon-group">
        <button title="插入分页符 (Ctrl+Enter)" :disabled="active('table') || active('listItem')" @click="pageBreak(ed)"><ScissorsLineDashed />分页符</button>
        <button @click="dialog='table'"><Table2 />插入表格</button>
        <button @click="image?.click()"><ImagePlus />本机图片</button>
        <button @click="openLink"><Link2 />链接</button>
      </div>
      <div class="ribbon-group">
        <button title="插入当前日期 (Alt+Shift+D)" @click="dateTime()">日期</button>
        <button title="插入当前时间 (Alt+Shift+T)" @click="dateTime(true)">时间</button>
        <button @click="showPage()"><PanelTop />页眉和页脚</button>
        <button :aria-pressed="page.pageNumbers" @click="setPage({pageNumbers:!page.pageNumbers})">页码</button>
      </div>
    </template>
    <template v-else-if="ribbon==='布局'">
      <div class="ribbon-group">
        <button @click="showPage()">页面设置</button>
        <select aria-label="纸张大小" :value="page.paper" @change="setPage({paper:value($event) as Page['paper']})">
          <option v-for="name of papers" :key="name">{{ name }}</option>
        </select>
        <select aria-label="纸张方向" :value="page.landscape ? '横向' : '纵向'" @change="setPage({landscape:value($event)==='横向'})">
          <option>纵向</option><option>横向</option>
        </select>
        <select aria-label="页边距" :value="''" @change="setPage(margins[value($event) as keyof typeof margins]); ($event.target as HTMLSelectElement).value=''">
          <option disabled value="">页边距</option>
          <option v-for="(_,name) in margins" :key="name">{{ name }}</option>
        </select>
      </div>
      <div class="ribbon-group">
        <button title="段落设置" @click="dialog='paragraph'">段落</button>
        <button :aria-pressed="paragraph.firstLine===2" @click="formatParagraphs(ed,{firstLine:paragraph.firstLine===2 ? 0 : 2})">首行缩进 2 字符</button>
        <button @click="formatParagraphs(ed,{before:paragraph.before ? 0 : 6})">{{ paragraph.before ? '删除段前间距' : '添加段前间距' }}</button>
        <button @click="formatParagraphs(ed,{after:paragraph.after ? 0 : 6})">{{ paragraph.after ? '删除段后间距' : '添加段后间距' }}</button>
      </div>
    </template>
    <template v-else-if="ribbon==='审阅'">
      <button @click="dialog='counts'">字数统计</button>
      <button title="新建批注 (Ctrl+Alt+M)" :disabled="!selected?.chars" @click="editComment()"><MessageSquarePlus />新建批注</button>
      <button :aria-pressed="reviewing" @click="reviewing=!reviewing"><MessageSquare />查看批注</button>
    </template>
    <template v-else-if="ribbon==='视图'">
      <button :aria-pressed="outline" @click="outline=!outline"><ListTree />导航窗格</button>
      <button :aria-pressed="ruler" @click="ruler=!ruler">标尺</button>
      <button title="定位到页 (Ctrl+G)" @click="showGoTo">定位</button>
      <button title="显示或隐藏段落标记 (Ctrl+Shift+8)" :aria-pressed="showMarks" @click="showMarks=!showMarks"><Pilcrow />段落标记</button>
      <button @click="fitPage">适应页宽</button>
      <button @click="zoom=100">原始大小</button>
      <button @click="dialog='counts'">字数统计</button>
    </template>
    <template v-else-if="ribbon==='表格工具'">
      <div class="ribbon-group">
        <button @click="ed.chain().focus().addRowBefore().run()">上方插行</button>
        <button @click="ed.chain().focus().addRowAfter().run()">下方插行</button>
        <button @click="ed.chain().focus().addColumnBefore().run()">左侧插列</button>
        <button @click="ed.chain().focus().addColumnAfter().run()">右侧插列</button>
      </div>
      <div class="ribbon-group">
        <button :disabled="!ed.can().mergeOrSplit()" @click="ed.chain().focus().mergeOrSplit().run()">合并 / 拆分</button>
        <button @click="showHeight">行高</button>
        <button @click="equalColumns(ed)">平均分布列</button>
        <button @click="ed.chain().focus().toggleHeaderRow().run()">切换标题行</button>
        <label class="color" title="单元格底色" :style="{'--swatch':tableCell.fill || '#e2efff'}">
          <PaintBucket /><input type="color" aria-label="单元格底色" :value="tableCell.fill || '#e2efff'" @change="ed.chain().focus().setCellAttribute('fill',value($event)).run()" />
        </label>
        <button @click="ed.chain().focus().setCellAttribute('fill',null).run()">无底色</button>
        <select aria-label="单元格垂直对齐" :value="tableCell.vertical || 'top'" @change="ed.chain().focus().setCellAttribute('vertical',value($event)).run()">
          <option value="top">顶端对齐</option><option value="middle">垂直居中</option><option value="bottom">底端对齐</option>
        </select>
      </div>
      <div class="ribbon-group">
        <button @click="ed.chain().focus().deleteRow().run()">删行</button>
        <button @click="ed.chain().focus().deleteColumn().run()">删列</button>
        <button @click="ed.chain().focus().deleteTable().run()">删除表格</button>
      </div>
    </template>
    <template v-else-if="ribbon==='图片工具'">
      <button @click="imageDialog">图片大小与替代文字</button>
      <button @click="sizeImage(null)">原始大小</button>
      <button @click="sizeImage(Math.round(size.bodyWidth))">适应正文宽度</button>
      <button @click="ed.chain().focus().deleteSelection().run()">删除图片</button>
    </template>
  </Ribbon>
  <input ref="image" hidden type="file" accept="image/png,image/jpeg,image/gif" @change="picture(image?.files?.[0])" />
  <div v-if="searching && editor" class="ribbon word-search">
    <input ref="searchBox" v-model="term" placeholder="查找文字" @keydown.enter="navigateHit(ed,$event.shiftKey ? -1 : 1)" />
    <small v-if="term" aria-live="polite">{{ (hits?.active ?? -1)+1 }} / {{ hits?.matches.length }}</small>
    <button title="上一处" :disabled="!hits?.matches.length" @click="navigateHit(ed,-1)"><ChevronUp /></button>
    <button title="下一处" :disabled="!hits?.matches.length" @click="navigateHit(ed,1)"><ChevronDown /></button>
    <button title="区分大小写" :aria-pressed="matchCase" @click="matchCase=!matchCase">Aa</button>
    <button :aria-pressed="whole" @click="whole=!whole">全字匹配</button>
    <input v-model="replacement" placeholder="替换为" @keydown.enter="replace()" />
    <button :disabled="!hits?.matches.length" @click="replace()">替换</button>
    <button :disabled="!hits?.matches.length" @click="replace(true)">全部替换</button>
    <button title="关闭查找" @click="closeSearch"><X /></button>
  </div>
  <div class="word-body">
    <aside v-if="outline" class="word-outline">
      <div class="line"><b class="grow">文档大纲</b><button class="icon-btn" title="关闭大纲" @click="outline=false"><X /></button></div>
      <div class="heading-list">
        <button v-for="h of headings" :key="h.pos" :title="h.title" :aria-current="h.pos===currentHeading"
          :style="{'--level':h.level}" @click="ed.chain().focus().setTextSelection(h.pos).scrollIntoView().run()">{{ h.title }}</button>
        <p v-if="!headings.length">应用标题样式后，标题会显示在这里。</p>
      </div>
    </aside>
    <div ref="pane" class="page-area" @wheel="zoomWheel" @scroll.passive="scrollPage">
      <Ruler v-if="editor && ruler" :style="pageStyle" :page="page" :zoom="zoom" :block="paragraph" :em="em" :start="start"
        @change="formatParagraphs(ed,$event)" @settings="dialog='paragraph'" />
      <div class="page-stack" :style="pageStyle">
        <div v-for="n of pages" :key="n" class="page-furniture" :style="{'--page':n-1}" aria-hidden="true">
          <div v-if="n>1" class="page-gutter"></div>
          <div class="paper-header" title="双击编辑页眉" @mousedown.prevent @dblclick="showPage('header')">{{ page.header }}</div>
          <div class="paper-footer" title="双击编辑页脚" @mousedown.prevent @dblclick="showPage('footer')">{{ page.footer }}<span v-if="page.pageNumbers">{{ n }}</span></div>
        </div>
        <div ref="root" class="manuscript" :class="{ 'row-edge':edgeCursor, 'show-marks':showMarks, painting:paint }"
          @pointermove="tableMove" @pointerdown.capture="tableDown" @dblclick.capture="resetHeight"
          @contextmenu="context" @pointerup="paint && nextTick(paintSelection)" @load.capture="positionHandle"></div>
        <button v-if="imageHandle" class="image-handle" :style="imageHandle" title="拖动调整图片大小"
          @pointerdown="startImageResize" @dblclick="imageDialog"></button>
      </div>
    </div>
    <Comments v-if="reviewing" :items="annotations" :current="currentComment" :can-add="!!selected?.chars" @edit="editComment"
      @select="revealComment" @remove="removeComment" @close="reviewing=false" />
  </div>
  <footer class="office-status">
    <button title="转到指定页 (Ctrl+G)" @click="showGoTo">第 {{ currentPage }} / {{ pages }} 页</button>
    <button title="字数统计" @click="dialog='counts'">{{ selected ? '已选 '+selected.words+' / ' : '' }}{{ counts.words }} 字</button>
    <span v-if="paint">{{ paint.repeat ? '连续格式刷' : '格式刷' }}</span>
    <span class="grow"></span>
    <button title="适应页宽" @click="fitPage">适应页宽</button>
    <Zoom v-model="zoom" :min="35" :max="200" />
  </footer>
  <ResizeGuide :guide="guide" />
  <ContextMenu v-if="menu" :x="menu.x" :y="menu.y" label="表格操作" @close="menu=undefined">
    <button role="menuitem" @click="ed.chain().focus().addRowBefore().run()">在上方插入行</button>
    <button role="menuitem" @click="ed.chain().focus().addRowAfter().run()">在下方插入行</button>
    <button role="menuitem" @click="ed.chain().focus().addColumnBefore().run()">在左侧插入列</button>
    <button role="menuitem" @click="ed.chain().focus().addColumnAfter().run()">在右侧插入列</button>
    <hr />
    <button role="menuitem" @click="showHeight">行高…</button>
    <button role="menuitem" @click="changeRowHeight(ed,currentRow(ed),null)">自动调整行高</button>
    <button role="menuitem" @click="equalColumns(ed)">平均分布列</button>
    <button role="menuitem" :disabled="!ed.can().mergeOrSplit()" @click="ed.chain().focus().mergeOrSplit().run()">合并 / 拆分</button>
    <hr />
    <button role="menuitem" class="destructive" @click="ed.chain().focus().deleteRow().run()">删除行</button>
    <button role="menuitem" class="destructive" @click="ed.chain().focus().deleteColumn().run()">删除列</button>
  </ContextMenu>
  <DeskDialog v-if="editingComment" :title="commentTarget ? '编辑批注' : '新建批注'" :width="398" submit="保存"
    :disabled="!commentText.trim()" @close="editingComment=false" @submit="saveComment">
    <textarea v-model="commentText" aria-label="批注内容" rows="5" autofocus maxlength="8000"></textarea>
  </DeskDialog>
  <DeskDialog v-if="dialog==='goto'" title="定位到页" submit="转到" :width="330" @close="dialog=undefined; nextTick(()=>ed.view.focus())"
    @submit="dialog=undefined; goToPage(pageNumber)">
    <label>页码（共 {{ pages }} 页）
      <input v-model.number="pageNumber" aria-label="页码" type="number" min="1" :max="pages" step="1" required autofocus @focus="($event.target as HTMLInputElement).select()" />
    </label>
  </DeskDialog>
  <PageDialog v-else-if="dialog==='page'" :initial="page" :field="pageField" @close="dialog=undefined" @save="setPage" />
  <FontDialog v-else-if="dialog==='font'" :editor="ed" :fonts="fonts" :size="fontSize"
    @close="dialog=undefined; nextTick(()=>ed.view.focus())" />
  <ParagraphDialog v-else-if="dialog==='paragraph'" :initial="paragraph" @close="dialog=undefined" @save="setParagraph" />
  <DeskDialog v-else-if="dialog==='counts'" title="字数统计" :width="340" @close="dialog=undefined">
    <div class="count-row"><span>页数</span><b>{{ pages }}</b></div>
    <div class="count-row"><span>字数</span><b>{{ counts.words }}</b></div>
    <div class="count-row"><span>字符数（不计空格）</span><b>{{ counts.chars }}</b></div>
    <div class="count-row"><span>字符数（计空格）</span><b>{{ counts.spaces }}</b></div>
    <div class="count-row"><span>段落数</span><b>{{ counts.paragraphs }}</b></div>
    <div v-if="selected" class="count-row"><span>选中文字</span><b>{{ selected.words }} 字</b></div>
  </DeskDialog>
  <DeskDialog v-else-if="dialog" :width="400" :title="({link:'插入链接',table:'插入表格',row:'行高',image:'图片大小与替代文字'})[dialog]"
    submit="确定" @close="dialog=undefined" @submit="insert">
    <template v-if="dialog==='link'">
      <label v-if="ed.state.selection.empty && !active('link')">显示文字<input v-model="linkText" /></label>
      <label>网址<input v-model.trim="url" type="url" placeholder="https://" autofocus :required="!active('link')" /></label>
      <button v-if="active('link')" type="button" class="action" @click="url='';insert()">取消链接</button>
    </template>
    <template v-else-if="dialog==='table'">
      <div class="word-fields">
        <label>行数<input v-model.number="rows" type="number" min="1" max="100" required /></label>
        <label>列数<input v-model.number="cols" type="number" min="1" max="20" required /></label>
      </div>
      <label class="line"><input v-model="withHeader" type="checkbox" />首行作为标题行</label>
    </template>
    <template v-else-if="dialog==='image'">
      <label>宽度（像素）<input v-model.number="imageWidth" type="number" min="24" :max="Math.round(size.bodyWidth)" required /></label>
      <label>替代文字<input v-model="alt" maxlength="500" /></label>
    </template>
    <label v-else>最小行高（磅）<input v-model.number="rowSize" type="number" min="12" max="1050" step="0.5" autofocus required /></label>
  </DeskDialog>
</template>
