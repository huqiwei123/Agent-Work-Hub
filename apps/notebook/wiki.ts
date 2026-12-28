import type { Editor, JSONContent } from '@tiptap/core'
import type { InjectionKey } from 'vue'
import { label, plain, type Note } from './book.ts'

export const kinds: Record<string, string> = {
  heading: '章节', paragraph: '段落', table: '表格', codeBlock: '代码', blockquote: '引用',
  bulletList: '无序列表', orderedList: '有序列表', taskList: '任务列表', callout: '提示块',
}
export interface WikiTarget { id: string; blockId?: string }
export interface Block { node: JSONContent; path: number[]; title: string; kind: string }
export const navigation: InjectionKey<{
  pin: (note: Note, block: Block) => string | undefined
  follow: (target: WikiTarget) => void
}> = Symbol('notebook-links')

export function blocks(body: JSONContent) {
  const result: Block[] = []
  function visit(parent: JSONContent, path: number[]) {
    parent.content?.forEach((node, index) => {
      const kind = kinds[node.type!]
      const next = [...path, index]
      if (kind) {
        const text = plain(node).trim().replace(/\s+/g, ' ')
        if (text || node.type === 'table' || node.attrs?.anchor)
          result.push({ node, path: next, title: text || kind, kind })
      }
      // A table or a list is one reference, not a menu entry for every cell.
      if (node.content && !kind) visit(node, next)
    })
  }
  visit(body, [])
  return result
}

export function findBlock(body: JSONContent, id: string): JSONContent | undefined {
  for (const node of body.content ?? []) {
    if (node.attrs?.anchor === id) return node
    const child = node.content && findBlock(node, id)
    if (child) return child
  }
}

// Export what is visible, expanding exactly one level even in cyclic documents.
export function exportBlocks(body: JSONContent, notes: Note[]): JSONContent {
  if (body.type === 'syncBlock' && body.attrs?.blockId) {
    const source = notes.find(n => n.id === body.attrs?.id)
    if (source) return findBlock(source.body, body.attrs.blockId) ?? body
  }
  return body.content ? { ...body, content: body.content.map(n => exportBlocks(n, notes)) } : body
}

export function describe(note: Note | undefined, blockId?: string) {
  const block = note && blockId ? findBlock(note.body, blockId) : undefined
  const missing = !note || (!!blockId && !block)
  const title = note ? label(note) : '文档已删除或受保护'
  let detail = ''
  if (note && blockId) {
    if (!block) detail = '原文块已删除'
    else {
      const text = plain(block).trim().replace(/\s+/g, ' ')
      detail = (block.type === 'table' ? '表格 · ' : '') + (text.slice(0, 38) || kinds[block.type!]) + (text.length > 38 ? '…' : '')
    }
  }
  return { block, missing, title, detail, caption: detail ? title + ' › ' + detail : title }
}

export function excerpt(note: Note, block?: JSONContent) {
  const list = blocks(note.body)
  if (block && block.type !== 'heading') return plain(block).trim()
  let text = ''
  const start = block ? list.findIndex(b => b.node === block) + 1 : 0
  for (const item of list.slice(start)) {
    if (block && item.node.type === 'heading' && item.node.attrs?.level <= block.attrs?.level) break
    text += item.title + '\n'
    if (text.length > 180) break
  }
  return text.trim().slice(0, 200)
}

export function queryAt(text: string) {
  const match = text.match(/(!?)\[\[([^[\]\n\uFFFC]*)(\]\]?)?$/)
  if (!match) return
  const [, prefix, query, end] = match
  const hash = query.indexOf('#')
  const fragment = hash < 0 ? '' : query.slice(hash + 1).trim()
  return {
    length: match[0].length, closed: end === ']]', sync: !!prefix,
    title: (hash < 0 ? query : query.slice(0, hash)).trim(), drill: hash >= 0,
    blocksOnly: fragment.startsWith('^'), search: fragment.replace(/^\^/, '').trim(),
  }
}

// Only assign an ID when this block is first referenced. Keep the live source
// editor and its saved JSON in sync without adding a user edit or an undo step.
export function pinBlock(note: Note, block: Block, editor?: Editor) {
  if (block.node.attrs?.anchor) return block.node.attrs.anchor as string
  let node = note.body
  let pm = editor?.state.doc
  let pos = -1
  for (const index of block.path) {
    node = node.content![index]
    if (pm) {
      if (index >= pm.childCount) return
      pos++
      for (let i = 0; i < index; i++) pos += pm.child(i).nodeSize
      pm = pm.child(index)
    }
  }
  if (node !== block.node || (pm && pm.type.name !== node.type)) return
  const anchor = crypto.randomUUID()
  if (editor) {
    editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, 'anchor', anchor)
      .setMeta('addToHistory', false).setMeta('preventUpdate', true).setMeta('notebookAnchor', true))
    if (editor.state.doc.nodeAt(pos)?.attrs.anchor !== anchor) return
  }
  node.attrs = { ...node.attrs, anchor }
  return anchor
}
