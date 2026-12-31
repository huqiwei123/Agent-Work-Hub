import type { JSONContent } from '@tiptap/core'

// Ordered-list numbers are drawn by the editor and are absent from the text nodes.
function blocks(doc: JSONContent) {
  const rows: { node: JSONContent; text: string; label: string }[] = []
  function visit(parent: JSONContent, prefix = '') {
    parent.content?.forEach((node, index) => {
      if (node.type === 'paragraph' || node.type === 'heading') {
        const text = node.content?.map(n => n.text ?? ' ').join('').trim()
        if (text) rows.push({ node, text, label: (index === 0 ? prefix : '') + text })
      } else if (node.type === 'listItem' || node.type === 'taskItem') {
        visit(node, parent.type === 'orderedList' ? (Number(parent.attrs?.start ?? 1) + index) + '. ' : '')
      } else if (['orderedList', 'bulletList', 'taskList', 'blockquote'].includes(node.type ?? '')) visit(node)
    })
  }
  visit(doc)
  return rows
}

function compact(text: string) {
  return text.replace(/\s+/g, '').replace(/^(\d+)[、．]/, '$1.')
}

export function noteBlocks(doc: JSONContent, request: string) {
  const query = compact(request)
  const rows = blocks(doc)
  const relevant = rows.filter(row => query.includes(compact(row.text)))
  const headings = rows.filter(row => row.node.type === 'heading')
  return [...new Set([...relevant, ...headings, ...rows])].slice(0, 30)
    .map(row => row.label.length > 160 ? row.label.slice(0, 159) + '…' : row.label)
}

export function insertAfterBlock(doc: JSONContent, original: string, addition: JSONContent) {
  const key = compact(original)
  const matches = blocks(doc).filter(row => compact(row.label) === key || compact(row.text) === key)
  if (!matches.length) throw Error('未找到指定标题、段落或列表项，请核对插入位置。')
  if (matches.length !== 1) throw Error('有多处符合指定位置，请先明确要插入的位置。')
  const target = matches[0].node
  function insert(node: JSONContent): JSONContent {
    if (!node.content) return node
    const at = node.content.indexOf(target)
    if (at >= 0) {
      // Keep a continuation inside its list item, preserving subsequent numbering.
      const content = node.content.slice()
      content.splice(at + 1, 0, ...addition.content ?? [])
      return { ...node, content }
    }
    return { ...node, content: node.content.map(insert) }
  }
  return insert(doc)
}
