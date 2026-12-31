import { Extension, type Editor, type Range } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

type Options = { term:string; matchCase:boolean; whole:boolean }
type State = Options & { matches:Range[]; active:number; marks:DecorationSet }
export const wordFind = new PluginKey<State>('wordFind')
const empty:State = { term:'',matchCase:false,whole:false,matches:[],active:-1,marks:DecorationSet.empty }

export function searchDocument(doc:Node, options:Options) {
  const hits:Range[] = []
  if (!options.term) return hits
  const text = options.term.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&')
  const pattern = new RegExp(options.whole ? '(?<![\\p{L}\\p{N}_])'+text+'(?![\\p{L}\\p{N}_])' : text,options.matchCase ? 'gu' : 'giu')
  doc.descendants((node,pos) => {
    if (!node.isTextblock) return
    // Each inline leaf, including an image or a line break, occupies one document position.
    const content = node.textBetween(0,node.content.size,'','\uFFFC')
    for (const result of content.matchAll(pattern)) {
      const from = pos + 1 + result.index
      hits.push({from,to:from+result[0].length})
    }
    return false
  })
  return hits
}

export const Find = Extension.create({
  name:'wordFind',
  addProseMirrorPlugins() {
    return [new Plugin<State>({
      key:wordFind,
      state:{
        init:()=>empty,
        apply(tr,prior) {
          const action = tr.getMeta(wordFind)
          if (!action && (!tr.docChanged || !prior.term)) return prior
          const options:Options = action?.options ?? prior
          if (!options.term) return empty
          const matches = tr.docChanged || action?.options ? searchDocument(tr.doc,options) : prior.matches
          const anchor = action?.from ?? tr.mapping.map(prior.matches[prior.active]?.from ?? 0)
          const active = matches.length ? (action?.index ?? Math.max(0,matches.findIndex(m=>m.from>=anchor))) : -1
          const marks = DecorationSet.create(tr.doc,matches.map(({from,to},index)=>Decoration.inline(from,to,{
            class:index===active ? 'word-match current' : 'word-match',
          })))
          return {...options,matches,active,marks}
        },
      },
      props:{ decorations:state=>wordFind.getState(state)?.marks },
    })]
  },
})

export function search(editor:Editor,options:Options) {
  editor.view.dispatch(editor.state.tr.setMeta(wordFind,{ options,from:editor.state.selection.from }))
}
export function navigateHit(editor:Editor,direction:number) {
  const { state,view } = editor
  const {matches,active} = wordFind.getState(state)!
  if (!matches.length) return
  const index = (active+direction+matches.length)%matches.length
  const {from,to} = matches[index]
  view.dispatch(state.tr.setMeta(wordFind,{index}).setSelection(TextSelection.create(state.doc,from,to)).scrollIntoView())
}
export function replaceText(editor:Editor,text:string,all:boolean) {
  const { state,view } = editor
  const {matches,active} = wordFind.getState(state)!
  if (!matches.length) return 0
  const targets = all ? matches : [matches[active]]
  const tr = closeHistory(state.tr)
  for (const {from,to} of targets.toReversed()) {
    if (!text) tr.delete(from,to)
    else {
      const marks = state.doc.resolve(from).nodeAfter?.marks
      tr.replaceWith(from,to,state.schema.text(text,marks))
    }
  }
  view.dispatch(tr.setMeta(wordFind,{from:all ? 0 : targets[0].from+text.length}))
  if (!all) navigateHit(editor,0)
  return targets.length
}
