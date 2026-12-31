import type { JSONContent } from '@tiptap/core'
import type { AppCall } from '../../packages/shared/model'
import type { NotebookAppend } from '../../packages/shared/collaboration'
import { label, type Note } from './book.ts'
import { articleDraft } from './noteMarkdown.ts'

export const noteOperations = {
  create: '新建笔记', append: '追加正文', replace: '替换文字', rename: '修改标题',
  insertAfter: '在指定位置后写入', rewrite: '重写全文', delete: '删除笔记',
}

function noteOperation({ tool, args }: AppCall): keyof typeof noteOperations {
  if (tool === 'notebook_create') return 'create'
  if (tool === 'notebook_delete') return 'delete'
  const op = args.operation
  if (tool === 'notebook_edit' && (op === 'append' || op === 'insertAfter' || op === 'replace' || op === 'rename' || op === 'rewrite')) return op
  throw Error('请选择有效的笔记操作。')
}

// Validate the same command before showing a preview and again in the notebook.
export function noteCommand(call: AppCall, blankNote = false) {
  const { args } = call
  const title = typeof args.title === 'string' ? args.title.trim() : ''
  const operation = noteOperation(call)
  if (!title || /[\r\n]/.test(title) || (operation === 'create' && title.length > 100))
    throw Error('请提供完整的笔记标题，新标题最多 100 字。')
  const original = typeof args.original === 'string' ? args.original : ''
  const body = typeof args.body === 'string' ? args.body : ''
  if (operation === 'insertAfter' && (!original.trim() || /[\r\n]/.test(original)))
    throw Error('请提供插入位置的标题、段落或列表项原文。')
  if (operation === 'replace') {
    if (!original.trim() || typeof args.body !== 'string' || /[\r\n]/.test(original + body) || original === body)
      throw Error('请提供段落中需要替换的原文和修改后的文字。')
  } else if (operation !== 'delete' && !body.trim()) throw Error('请提供需要写入的内容。')
  if (operation === 'rename' && (body.trim().length > 100 || /[\r\n]/.test(body) || body.trim() === title))
    throw Error('请输入不同的新标题，最多 100 字。')
  const writing = blankNote && (operation === 'append' || operation === 'rewrite')
  const documentTitle = writing && typeof args.documentTitle === 'string' ? args.documentTitle.trim() : ''
  if (documentTitle.length > 100 || /[\r\n]/.test(documentTitle))
    throw Error('请提供不超过 100 字的单行文章标题。')
  const content = operation === 'replace' ? body : body.trim()
  const draft = writing ? articleDraft(content, documentTitle) : { body: content, documentTitle: '' }
  return { operation, title, original, ...draft, ...(args.preserveLayout === true && { preserveLayout: true }) }
}

export type NoteCommand = ReturnType<typeof noteCommand>
export type NoteScope = { version: string; revisions: Map<string, number> }

export function emptyNoteBody(doc: JSONContent) {
  const blocks = doc.content ?? []
  const [first] = blocks
  return !blocks.length || (blocks.length === 1 && first.type === 'paragraph' && !first.content?.length &&
    !first.marks?.length && !first.attrs)
}

export function appendNoteBody(doc: JSONContent, addition: JSONContent): JSONContent {
  return { ...doc, content: [...(emptyNoteBody(doc) ? [] : doc.content ?? []), ...(addition.content ?? [])] }
}

// Only an explicitly named destination can fall back to creating a new note.
// Resolve against the public book at commit time, never the current tab or selection.
export function appendTarget(title: string, binding: NotebookAppend, notes: Note[]) {
  const matches = notes.filter(n => !n.deleted && ('id' in binding ? n.id === binding.id : n.title.trim() === title))
  if (matches.length > 1) throw Error('有多篇同名笔记，请打开目标笔记并指定追加到当前笔记。')
  const item = matches[0]
  if (!item) {
    if ('id' in binding) throw Error('原笔记已不可用，未写入其他笔记。')
    if (!binding.createIfMissing) throw Error('未找到同名笔记，笔记助手没有协作新建权限。')
    if (title.length > 100) throw Error('新笔记标题最多 100 字。')
    return
  }
  if (item.readOnly) throw Error('这篇笔记已锁定为只读，请先解锁。')
  return item
}

export function noteTarget(command: NoteCommand, scope: Note[], snapshot: NoteScope, single: boolean) {
  const matches = scope.filter(n => !n.deleted && label(n) === command.title)
  if (matches.length > 1) throw Error('有多篇同名笔记，请打开目标笔记后重新提问。')
  const note = matches[0]
  if (!note || !snapshot.revisions.has(note.id) || snapshot.revisions.get(note.id) !== note.changed)
    throw Error('笔记已变化或不在本轮来源中，请打开目标笔记后重新提问。')
  if (note.readOnly) throw Error('这篇笔记已锁定为只读，请先解锁。')
  if (command.operation === 'rewrite' && !single) throw Error('请打开目标笔记后再重写全文。')
  return note
}

// Match only contiguous text in one block. Marks can split a phrase into
// several text nodes, but an image, line break or embedded node is a boundary.
export function replaceNoteText(doc: JSONContent, original: string, replacement: string): JSONContent {
  let found = false
  function visit(node: JSONContent): JSONContent {
    const children = node.content
    if (!children) return node
    const content: JSONContent[] = []
    for (let i = 0; i < children.length;) {
      if (children[i].type !== 'text') {
        content.push(visit(children[i++]))
        continue
      }
      const start = i
      let text = ''
      while (children[i]?.type === 'text') text += children[i++].text ?? ''
      const from = text.indexOf(original)
      if (from < 0) {
        content.push(...children.slice(start, i))
        continue
      }
      if (found || text.indexOf(original, from + 1) >= 0) throw Error('原文出现多次，请补充前后文以定位唯一位置。')
      found = true
      let offset = 0
      for (const part of children.slice(start, i)) {
        const value = part.text ?? ''
        const end = offset + value.length
        const to = from + original.length
        if (end <= from || offset >= to) content.push(part)
        else {
          const next = value.slice(0, Math.max(0, from - offset)) +
            (offset <= from ? replacement : '') + value.slice(to - offset)
          if (next) content.push({ ...part, text: next })
        }
        offset = end
      }
    }
    return { ...node, content }
  }
  const result = visit(doc)
  if (!found) throw Error('没有找到完全匹配的原文，请核对笔记后重新提问。')
  return result
}
