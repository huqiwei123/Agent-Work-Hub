import { Node, type Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { h, render, watchEffect } from 'vue'
import { calloutStyle, customCallout, validName, type Callout } from './callouts'
import './callout.css'
import { finishMarkdownLink } from './markdownLink'

export function calloutNode(items: () => Callout[]) {
  return Node.create({
    name: 'callout', group: 'block', content: 'block+', defining: true,
    addAttributes: () => ({ name: { default: 'Note', rendered: false } }),
    parseHTML: () => [{ tag: 'aside[data-callout]', getAttrs: el =>
      validName(el.dataset.callout!) ? { name: el.dataset.callout } : false }],
    renderHTML: ({ node, HTMLAttributes }) => ['aside', { ...HTMLAttributes, 'data-callout': node.attrs.name }, 0],
    addNodeView: () => ({ node }) => {
      const dom = document.createElement('aside')
      dom.className = 'note-callout'
      dom.dataset.callout = node.attrs.name
      const title = document.createElement('div')
      title.contentEditable = 'false'
      title.className = 'callout-title'
      const contentDOM = document.createElement('div')
      contentDOM.className = 'callout-body'
      dom.append(title, contentDOM)
      const stop = watchEffect(() => {
        const item = items().find(c => c.name.toLowerCase() === node.attrs.name.toLowerCase()) ?? customCallout
        for (const [key, value] of Object.entries(calloutStyle(item))) dom.style.setProperty(key, value)
        render(h('span', [h(item.icon), node.attrs.name]), title)
      })
      return { dom, contentDOM, destroy() { stop(); render(null, title) } }
    },
  })
}

export function insertCallout(editor: Editor, from: number, to: number, name: string) {
  const { view } = editor
  const next = view.state.doc.resolve(to).nodeAfter?.text
  // The closing bracket may already be present from automatic pairing.
  if (next && /^[)）]/.test(next)) to++
  const block = view.state.schema.nodes.callout.createAndFill({ name })!
  const tr = closeHistory(view.state.tr).replaceRangeWith(from, to, block)
  // A command within a paragraph splits it. Put the cursor inside the new block.
  tr.doc.nodesBetween(tr.mapping.map(from, -1), tr.mapping.map(to), (node, pos) => {
    if (node === block) tr.setSelection(TextSelection.create(tr.doc, pos + 2))
  })
  view.dispatch(tr.scrollIntoView())
  view.dispatch(closeHistory(view.state.tr))
  view.focus()
}

const pairs: Record<string, string> = { '(': ')', '（': '）', '[': ']', '【': '】', '{': '}', '"': '"', '“': '”' }

// The default forward join turns an empty paragraph into another list item.
export function deleteBlankAfterList(view: EditorView, event: KeyboardEvent) {
  if (event.key !== 'Delete' || event.isComposing || view.composing ||
      event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false
  const { selection, doc } = view.state
  const cursor = selection instanceof TextSelection && selection.$cursor
  if (!cursor || cursor.parentOffset !== cursor.parent.content.size) return false
  for (let depth = cursor.depth; depth > 0; depth--) {
    if (cursor.node(depth).type.isInGroup('list')) {
      const end = cursor.after(depth)
      const next = doc.resolve(end).nodeAfter
      if (next?.type.name === 'paragraph' && !next.content.size) {
        view.dispatch(closeHistory(view.state.tr).delete(end, end + next.nodeSize).scrollIntoView())
        return true
      }
    }
    if (cursor.indexAfter(depth - 1) < cursor.node(depth - 1).childCount) break
  }
  return false
}

export function typeText(editor: Editor, text: string, items: Callout[]) {
  const { view } = editor
  const { from, to, $from, $to, empty } = view.state.selection
  if (!($from.sameParent($to) && $from.parent.isTextblock)) return false
  if (empty && /[)）]$/.test(text) && !editor.isActive('codeBlock') && !editor.isActive('code')) {
    if (text.endsWith(')') && finishMarkdownLink(view, text)) return true
    const before = $from.parent.textBetween(0, $from.parentOffset, '', '\n')
    const match = (before + text).match(/(?:^|\s)(\/quote[(（][)）]?([^/()（）\n]+)[)）])$/i)
    const name = match?.[2].trim()
    if (match && match[1].length >= text.length && name && validName(name)) {
      const item = items.find(c => c.name.toLowerCase() === name.toLowerCase()) ?? items.find(c => c.label === name)
      insertCallout(editor, from + text.length - match[1].length, to, item?.name ?? name)
      return true
    }
  }
  if (text.length !== 1) return false
  const tr = view.state.tr
  if (empty && Object.values(pairs).includes(text) && $from.nodeAfter?.text?.[0] === text) {
    tr.setSelection(TextSelection.create(tr.doc, from + 1))
  } else if (pairs[text]) {
    tr.insertText(pairs[text], to).insertText(text, from)
    tr.setSelection(TextSelection.create(tr.doc, from + 1, to + 1))
  } else return false
  view.dispatch(tr.scrollIntoView())
  return true
}
