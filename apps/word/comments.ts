import { Mark, type Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node, Mark as TextMark } from '@tiptap/pm/model'

export type CommentInfo = {id:string; text:string; author?:string; date?:string}
export type TextComment = CommentInfo & {from:number;to:number;quote:string;mark:TextMark}

export const Comment = Mark.create({
  name:'wordComment',
  inclusive:false,
  excludes:'',
  keepOnSplit:false,
  addAttributes() {
    return {
      id:{default:null,rendered:false},text:{default:'',rendered:false},
      author:{default:'',rendered:false},date:{default:null,rendered:false},
    }
  },
  renderHTML({mark}) {
    return ['span',{class:'commented','data-comment-id':mark.attrs.id,title:mark.attrs.text},0]
  },
})

export function comments(doc:Node) {
  const list = new Map<string,TextComment>()
  doc.descendants((node,pos)=>{
    if (!node.isText) return
    for (const mark of node.marks) {
      if (mark.type.name!=='wordComment') continue
      const {id,text,author,date} = mark.attrs
      const prior = list.get(id)
      if (prior) {
        prior.to = pos+node.nodeSize
        if (prior.quote.length<120) prior.quote += node.text
      } else list.set(id,{id,text,author,date,from:pos,to:pos+node.nodeSize,quote:node.text!.slice(0,120),mark})
    }
  })
  return [...list.values()]
}

export function annotate(editor:Editor,text:string,existing?:TextComment) {
  const {state,view} = editor
  const {from,to} = existing ?? state.selection
  const tr = closeHistory(state.tr)
  const attrs = {
    id:existing?.id ?? crypto.randomUUID(),
    author:existing?.author || '我',date:existing?.date || new Date().toISOString(),text:text.trim(),
  }
  const updated = state.schema.marks.wordComment.create(attrs)
  state.doc.nodesBetween(from,to,(node,pos)=>{
    if (!node.isText || existing && !existing.mark.isInSet(node.marks)) return
    const start = Math.max(from,pos),end = Math.min(to,pos+node.nodeSize)
    if (existing) tr.removeMark(start,end,existing.mark)
    if (attrs.text) tr.addMark(start,end,updated)
  })
  if (tr.docChanged) view.dispatch(tr)
  return attrs.id
}
