import { Mark } from '@tiptap/core'
import { Code } from '@tiptap/extension-code'
import { closeHistory } from '@tiptap/pm/history'
import type { Node } from '@tiptap/pm/model'
import type { EditorState } from '@tiptap/pm/state'

// Keep inline code exclusive of other formatting while allowing annotations.
export const InlineCode = Code.extend({ excludes: 'code bold italic strike underline link highlight' })
export const Annotation = Mark.create({
  name: 'annotation', inclusive: false, clearable: false, keepOnSplit: false, excludes: '',
  addAttributes: () => ({ id: { default: null, rendered: false }, comment: { default: '', rendered: false } }),
  renderHTML: ({ mark }) => ['span', { 'data-annotation': mark.attrs.id }, 0],
  addGlobalAttributes: () => [{ types: ['photo'], attributes: { annotations: { default: null, rendered: false } } }],
})

type Comment = { id: string; comment: string }
type Entry = Comment & { from: number; to: number; text: string; photo?: string }

export function readAnnotations(doc: Node) {
  const entries = new Map<string, Entry>()
  doc.descendants((node, pos) => {
    function append({ id, comment }: Comment) {
      const entry = entries.get(id) ?? { id, comment, from: pos, to: pos, text: '' }
      if (node.type.name === 'photo') entry.photo ??= node.attrs.src
      else {
        if (pos > entry.to && entry.text) entry.text += '\n'
        entry.text += node.text ?? '\n'
      }
      entry.to = pos + node.nodeSize
      entries.set(id, entry)
    }
    if (node.type.name === 'photo') node.attrs.annotations?.forEach(append)
    for (const mark of node.marks) if (mark.type.name === 'annotation') append(mark.attrs as Comment)
  })
  return entries
}

export function addAnnotation(state: EditorState, entry: Comment) {
  const tr = closeHistory(state.tr)
  for (const { $from, $to } of state.selection.ranges) {
    tr.addMark($from.pos, $to.pos, state.schema.marks.annotation.create(entry))
    state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
      if (node.type.name === 'photo') tr.setNodeAttribute(pos, 'annotations', [...node.attrs.annotations ?? [], entry])
    })
  }
  return tr
}

export function updateAnnotation(state: EditorState, id: string, comment?: string) {
  const tr = closeHistory(state.tr)
  state.doc.descendants((node, pos) => {
    if (node.type.name === 'photo') {
      const entries: Comment[] = node.attrs.annotations ?? []
      if (!entries.some(e => e.id === id)) return
      const next = comment === undefined ? entries.filter(e => e.id !== id) : entries.map(e => e.id === id ? { id, comment } : e)
      tr.setNodeAttribute(pos, 'annotations', next.length ? next : null)
    }
    for (const mark of node.marks) {
      if (mark.type.name !== 'annotation' || mark.attrs.id !== id) continue
      const end = pos + node.nodeSize
      tr.removeMark(pos, end, mark)
      if (comment !== undefined) tr.addMark(pos, end, mark.type.create({ id, comment }))
    }
  })
  return tr
}
