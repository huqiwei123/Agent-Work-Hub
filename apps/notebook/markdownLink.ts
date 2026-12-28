import type MarkdownIt from 'markdown-it'
import { closeHistory } from '@tiptap/pm/history'
import { Plugin, TextSelection, type EditorState } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

export const webLink = (url: string) => /^https?:\/\//i.test(url) && URL.canParse(url)

// Match from the opening bracket only. A URL may contain a balanced pair of parentheses.
export function markdownLink(text: string) {
  const match = /^\[([^[\]\n]+)\]\\?\(((?:[^()\s\\<>]|\\\.|\([^()\s\\<>]*\))+?)\\?\)/.exec(text)
  if (!match || !match[1].trim()) return
  const url = match[2].replaceAll('\\.', '.')
  const absolute = /^https?:\/\//i.test(url)
  if (!absolute && !/^[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+(?::\d+)?(?:[/?#]|$)/u.test(url)) return
  const href = absolute ? url : 'https://' + url
  if (!webLink(href)) return
  const parsed = new URL(href)
  if (parsed.username || parsed.password) return
  return { label: match[1], href, length: match[0].length }
}

export function notebookLinks(md: InstanceType<typeof MarkdownIt>) {
  md.validateLink = webLink
  // Let MarkdownIt handle standard links first, including formatted labels and titles.
  md.inline.ruler.after('link', 'notebook-link', (state, silent) => {
    if (state.linkLevel || state.src[state.pos] !== '[' || /[!\[]/.test(state.src[state.pos - 1] ?? '')) return false
    const link = markdownLink(state.src.slice(state.pos, state.posMax))
    if (!link) return false
    if (!silent) {
      state.push('link_open', 'a', 1).attrSet('href', link.href)
      state.push('text', '', 0).content = link.label
      state.push('link_close', 'a', -1)
    }
    state.pos += link.length
    return true
  })
}

// A saved or pasted link can cover the entire Markdown expression, or just its URL.
// Work across mark boundaries and keep the label's own formatting and annotations.
export function normalizeMarkdownLinks(state: EditorState, from = 0, to = state.doc.content.size, editing = false) {
  const { doc, schema, selection, tr } = state
  doc.nodesBetween(from, to, (block, pos) => {
    if (!block.isTextblock) return true
    if (block.type.spec.code || !block.type.allowsMarkType(schema.marks.link)) return false
    const text = block.textBetween(0, block.content.size, '', '\n')
    for (let i = text.indexOf('['); i >= 0; i = text.indexOf('[', i + 1)) {
      if (/[!\[\\]/.test(text[i - 1] ?? '')) continue
      const link = markdownLink(text.slice(i))
      if (!link) continue
      const start = pos + 1 + i
      const end = start + link.length
      // The paired ')' is already in the document while the user is still typing the URL.
      if (editing && selection.empty && selection.from > start && selection.from < end) continue
      if (block.rangeHasMark(i, i + link.length, schema.marks.code)) continue
      const at = tr.mapping.map(start)
      tr.delete(at + 1 + link.label.length, at + link.length)
      tr.delete(at, at + 1)
      tr.addMark(at, at + link.label.length, schema.marks.link.create({ href: link.href }))
      i += link.length - 1
    }
    return false
  })
  if (!tr.docChanged) return
  if (tr.selection.empty) tr.setStoredMarks(schema.marks.link.removeFromSet(tr.selection.$from.marks()))
  return tr.setMeta('preventAutolink', true)
}

export const markdownLinkPlugin = new Plugin({
  appendTransaction(transactions, old, state) {
    if (transactions.some(tr => tr.getMeta('history$') || tr.getMeta('preserveNotebookText'))) return
    const start = old.doc.content.findDiffStart(state.doc.content)
    if (start != null) {
      const end = old.doc.content.findDiffEnd(state.doc.content)?.b ?? start
      return normalizeMarkdownLinks(state, start, Math.max(start, end), true)
    }
    if (old.selection.empty && old.selection.from !== state.selection.from && old.selection.$from.nodeAfter?.text?.startsWith(')'))
      return normalizeMarkdownLinks(state, old.selection.from, old.selection.from, true)
  },
})

export function finishMarkdownLink(view: EditorView, input: string) {
  const { selection, schema, tr } = view.state
  const { $from, from } = selection
  if (!selection.empty || !$from.parent.isTextblock || $from.parent.type.spec.code ||
      schema.marks.code.isInSet(view.state.storedMarks ?? $from.marks())) return false
  const before = $from.parent.textBetween(0, $from.parentOffset, '', '\n')
  const line = before + input
  const start = line.lastIndexOf('[')
  if (start < 0 || /[!\[\\]/.test(line[start - 1] ?? '')) return false
  const link = markdownLink(line.slice(start))
  if (!link || start + link.length !== line.length) return false
  const paired = $from.nodeAfter?.text?.startsWith(')')
  const pos = $from.start() + start
  if (start > before.length) tr.insertText(input.slice(0, start - before.length), from)
  const marks = schema.marks.link.removeFromSet($from.marks())
  const linked = schema.marks.link.create({ href: link.href }).addToSet(marks)
  tr.replaceWith(pos, Math.max(pos, from) + (paired ? 1 : 0), schema.text(link.label, linked))
  tr.setSelection(TextSelection.create(tr.doc, pos + link.label.length)).setStoredMarks(marks)
  view.dispatch(closeHistory(tr).setMeta('preventAutolink', true).scrollIntoView())
  view.dispatch(closeHistory(view.state.tr))
  return true
}
