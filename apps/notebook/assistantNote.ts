import { generateJSON, type JSONContent } from '@tiptap/core'
import { StarterKit } from '@tiptap/starter-kit'
import { TableKit } from '@tiptap/extension-table'
import { noteMarkdown, renderNote } from './noteMarkdown'
import { NoteVisualBlock } from './noteVisualNode'

export function assistantNote(title: string, body: string, preserveLayout = false): JSONContent {
  const source = noteMarkdown(title, body, preserveLayout)
  const doc: JSONContent = generateJSON(renderNote(source), [StarterKit, TableKit, NoteVisualBlock])
  if (preserveLayout && doc.content?.length) return doc
  // Keep plain lines independently editable, without creating paragraphs for blank separators.
  const blocks: JSONContent[] = []
  for (const block of doc.content ?? []) {
    if (block.type !== 'paragraph') {
      blocks.push(block)
      continue
    }
    let line: JSONContent[] = []
    for (const node of block.content ?? []) {
      if (node.type === 'hardBreak') line = []
      else {
        if (!line.length) blocks.push({ type: 'paragraph', content: line })
        line.push(node)
      }
    }
  }
  if (!blocks.length) throw Error('笔记正文不能为空。')
  return { type: 'doc', content: blocks }
}
