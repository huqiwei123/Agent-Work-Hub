import { Extension, Mark, Node, type Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import type { Node as ProseNode } from '@tiptap/pm/model'
import { pageLayout, type Page } from './layout'

// The native selection can change just before a ribbon field takes focus.
// Keep keyboard and mouse selections even when selectionchange is delivered later.
export function syncSelection(view:EditorView) {
  const current=view.state.selection
  if (view.composing || !(current instanceof TextSelection)) return false
  const native=view.dom.ownerDocument.getSelection()
  if (!native?.anchorNode || !native.focusNode || native.isCollapsed ||
      !view.dom.contains(native.anchorNode) || !view.dom.contains(native.focusNode)) return false
  const anchor=view.posAtDOM(native.anchorNode,native.anchorOffset)
  const head=view.posAtDOM(native.focusNode,native.focusOffset)
  if (anchor<0 || head<0 || (current.anchor===anchor && current.head===head)) return false
  const {doc,tr}=view.state
  const selection=TextSelection.between(doc.resolve(anchor),doc.resolve(head))
  view.dispatch(tr.setSelection(selection).setMeta('addToHistory',false))
  return false
}

export type ParagraphFormat = {
  indent:number
  rightIndent:number
  firstLine:number
  before:number
  after:number
  lineSpacing:number
  linePoints:number|null
  atLeast:boolean
  keepNext:boolean
  keepLines:boolean
  textAlign:string
}
const blockTypes = ['paragraph','heading']
function numericAttr(name:string,css:string,unit:string,min:number,max:number) {
  return {
    default:null,
    parseHTML:(el:HTMLElement) => {
      const value = el.style.getPropertyValue(css)
      if (!value || (unit && !value.endsWith(unit))) return null
      const number = unit ? Number.parseFloat(value) : Number(value)
      return Number.isFinite(number) && number>=min && number<=max ? number : null
    },
    renderHTML:(attrs:Record<string,unknown>) => {
      const n = attrs[name]
      return typeof n === 'number' && n>=min && n<=max ? { style:css+':'+n+unit } : {}
    },
  }
}
export const Formatting = Extension.create({
  name:'wordFormatting',
  addGlobalAttributes() {
    return [
      { types:['doc'], attributes:{page:{default:null,rendered:false}} },
      { types:blockTypes, attributes:{
        indent:numericAttr('indent','margin-left','pt',0,720),
        rightIndent:numericAttr('rightIndent','margin-right','pt',0,720),
        firstLine:numericAttr('firstLine','text-indent','em',-40,40),
        before:numericAttr('before','margin-top','pt',0,720),
        after:numericAttr('after','margin-bottom','pt',0,720),
        lineSpacing:numericAttr('lineSpacing','line-height','',.5,10),
        linePoints:{
          ...numericAttr('linePoints','line-height','pt',1,720),
          renderHTML:({linePoints,atLeast})=>typeof linePoints==='number' && linePoints>=1 && linePoints<=720
            ? {style:'line-height:'+(atLeast ? 'max(1.2em, '+linePoints+'pt)' : linePoints+'pt')} : {},
        },
        atLeast:{default:false,rendered:false},
        keepNext:{default:false,renderHTML:({keepNext})=>keepNext ? {'data-keep-next':'true'} : {},
          parseHTML:(el:HTMLElement)=>el.hasAttribute('data-keep-next')},
        keepLines:{default:false,renderHTML:({keepLines})=>keepLines ? {'data-keep-lines':'true'} : {},
          parseHTML:(el:HTMLElement)=>el.hasAttribute('data-keep-lines')},
      } },
      { types:['tableRow'], attributes:{ rowHeight:numericAttr('rowHeight','height','px',12,1400) } },
      { types:['tableCell','tableHeader'], attributes:{
        fill:{
          default:null,
          parseHTML:(el:HTMLElement)=>el.style.backgroundColor || null,
          renderHTML:({fill})=> typeof fill==='string' && /^(#[a-f0-9]{6}|rgb\([\d, ]+\))$/i.test(fill) ? { style:'background-color:'+fill } : {},
        },
        vertical:{
          default:null,
          parseHTML:(el:HTMLElement)=>el.style.verticalAlign || null,
          renderHTML:({vertical})=> ['top','middle','bottom'].includes(vertical) ? { style:'vertical-align:'+vertical } : {},
        },
      } },
    ]
  },
  addKeyboardShortcuts() {
    return {
      'Mod-Enter':() => pageBreak(this.editor),
      'Mod-Shift-n':() => this.editor.commands.setParagraph(),
      'Mod-Shift-l':() => this.editor.commands.toggleBulletList(),
      'Mod-Alt-1':() => this.editor.commands.setHeading({level:1}),
      'Mod-Alt-2':() => this.editor.commands.setHeading({level:2}),
      'Mod-Alt-3':() => this.editor.commands.setHeading({level:3}),
      'Mod-m':() => indent(this.editor,1),
      'Mod-Shift-m':() => indent(this.editor,-1),
      'Mod-l':() => this.editor.commands.setTextAlign('left'),
      'Mod-e':() => this.editor.commands.setTextAlign('center'),
      'Mod-r':() => this.editor.commands.setTextAlign('right'),
      'Mod-j':() => this.editor.commands.setTextAlign('justify'),
      'Mod-1':() => formatParagraphs(this.editor,{lineSpacing:1}),
      'Mod-2':() => formatParagraphs(this.editor,{lineSpacing:2}),
      'Mod-5':() => formatParagraphs(this.editor,{lineSpacing:1.5}),
      'Mod-Space':() => {
        const chain = this.editor.chain()
        for (const name of Object.keys(this.editor.schema.marks)) if (name!=='wordComment') chain.unsetMark(name)
        return chain.run()
      },
      'Mod-Shift-=':() => this.editor.commands.toggleMark('superscript'),
      'Mod-=':() => this.editor.commands.toggleMark('subscript'),
      Tab:() => !this.editor.isActive('table') && indent(this.editor,1),
      'Shift-Tab':() => !this.editor.isActive('table') && indent(this.editor,-1),
      Backspace:() => {
        const {empty,$from} = this.editor.state.selection
        if (!empty || $from.parentOffset || this.editor.isActive('listItem')) return false
        if ($from.parent.attrs.firstLine) return formatParagraphs(this.editor,{firstLine:0})
        if ($from.parent.attrs.indent) return indent(this.editor,-1)
        return false
      },
    }
  },
})
export const PageBreak = Node.create({
  name:'pageBreak',group:'block',atom:true,selectable:true,
  parseHTML:()=>[{ tag:'div[data-page-break]' }],
  renderHTML:()=>['div',{'data-page-break':'',class:'word-page-break',role:'separator','aria-label':'分页符'}],
  renderText:()=>'\f',
})
function scriptMark(name:string,tag:string,other:string) {
  return Mark.create({
    name,excludes:other,
    parseHTML:()=>[{tag}],
    renderHTML:()=>[tag,0],
  })
}
export const Superscript = scriptMark('superscript','sup','subscript')
export const Subscript = scriptMark('subscript','sub','superscript')

export function formatParagraphs(editor:Editor, attrs:Partial<ParagraphFormat> | ((node:ProseNode)=>Partial<ParagraphFormat>)) {
  const { state,view } = editor
  const {from,to} = state.selection
  const tr = closeHistory(state.tr)
  state.doc.nodesBetween(from,to,(node,pos) => {
    if (!blockTypes.includes(node.type.name)) return
    const changes = typeof attrs==='function' ? attrs(node) : attrs
    const values = changes.lineSpacing!=null ? {linePoints:null,atLeast:false,...changes} : changes
    for (const [name,value] of Object.entries(values)) {
      if (node.attrs[name] !== value) tr.setNodeAttribute(pos,name,value)
    }
    return false
  })
  if (tr.docChanged) view.dispatch(tr)
  editor.commands.focus()
  return true
}

export function indent(editor:Editor,direction:1|-1) {
  if (editor.isActive('listItem')) return direction===1
    ? editor.chain().focus().sinkListItem('listItem').run()
    : editor.chain().focus().liftListItem('listItem').run()
  return formatParagraphs(editor,node=>({ indent:Math.min(288,Math.max(0,(node.attrs.indent ?? 0)+direction*24)) }))
}

export function pageBreak(editor:Editor) {
  if (editor.isActive('table') || editor.isActive('listItem')) return false
  const { state,view } = editor
  const tr = closeHistory(state.tr).replaceSelectionWith(state.schema.nodes.pageBreak.create())
  const end = tr.selection.to
  if (!tr.selection.$from.parent.inlineContent) {
    const paragraph = state.schema.nodes.paragraph.create()
    tr.insert(end,paragraph)
    tr.setSelection(TextSelection.create(tr.doc,end+1))
  }
  view.dispatch(tr.scrollIntoView())
  editor.commands.focus()
  return true
}
export function changeLayout(editor:Editor,page:Page) {
  editor.view.dispatch(closeHistory(editor.state.tr).setDocAttribute('page',pageLayout(page)))
  editor.commands.focus()
}
