import { Extension } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { liftListItem, sinkListItem } from '@tiptap/pm/schema-list'
import type { Node } from '@tiptap/pm/model'
import { NodeSelection, Plugin, type Transaction } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'

function level(value: unknown) {
  const n = Number(value)
  return Number.isInteger(n) && n > 0 ? Math.min(n, 8) : 0
}

// Preserve the attribute used by existing bullet items, including after a list type change.
const indentKey = (node: Node) => node.type.name === 'listItem' ? 'bulletIndent' : 'blockIndent'
const indentOf = (node: Node) => level(node.attrs[indentKey(node)])
const listItem = (node: Node) => node.type.name === 'listItem' || node.type.name === 'taskItem'
const blocks = ['paragraph', 'heading', 'codeBlock', 'blockquote', 'callout', 'horizontalRule',
  'bulletList', 'orderedList', 'taskList', 'taskItem', 'table', 'photo', 'whiteboard', 'card', 'syncBlock', 'columns', 'column',
  'blockMath', 'mermaid', 'attachment']

function indentAttrs(n: number) {
  return { 'data-block-indent': String(n), style: '--block-inset: ' + n * 24 + 'px' }
}

// Custom node views, e.g. resizable tables, position their wrapper outside the serialized HTML.
function decorate(doc: Node) {
  const decorations: Decoration[] = []
  doc.descendants((node, pos) => {
    const n = indentOf(node)
    if (n) decorations.push(Decoration.node(pos, pos + node.nodeSize, indentAttrs(n)))
    return !node.isTextblock
  })
  return DecorationSet.create(doc, decorations)
}
const indentPlugin: Plugin<DecorationSet> = new Plugin<DecorationSet>({
  state: {
    init: (_, state) => decorate(state.doc),
    apply: (tr, previous) => tr.docChanged ? decorate(tr.doc) : previous,
  },
  props: { decorations(state) { return indentPlugin.getState(state) } },
})

export const BlockIndent = Extension.create({
  name: 'blockIndent',
  addGlobalAttributes: () => ['bulletIndent', 'blockIndent'].map(key => ({
    types: key === 'bulletIndent' ? ['listItem'] : blocks,
    attributes: {
      [key]: {
        default: 0,
        parseHTML: el => level(el.dataset.blockIndent ?? el.dataset.bulletIndent),
        renderHTML: attrs => level(attrs[key]) ? indentAttrs(level(attrs[key])) : {},
      },
    },
  })),
  addProseMirrorPlugins: () => [indentPlugin],
})

function nestItem(view: EditorView, outdent: boolean) {
  const { state } = view
  const { $from } = state.selection
  const item = $from.node(-1)
  const indent = indentOf(item)
  const key = indentKey(item)
  // Nesting inherits the parent's margin. Transfer that margin back when lifting the item.
  if (outdent && !indent) {
    const parent = $from.node(-3)
    if (parent.type !== item.type) return false
    const inherited = indentOf(parent)
    return liftListItem(item.type)(state, tr => {
      if (inherited) tr.setNodeAttribute(tr.selection.$from.before(-1), key, inherited)
      view.dispatch(tr)
    })
  }
  const index = $from.index(-2)
  if (!outdent && index > 0) {
    const previous = $from.node(-2).child(index - 1)
    const inherited = indentOf(previous)
    if (inherited <= indent && sinkListItem(item.type)(state, tr => {
      if (inherited) tr.setNodeAttribute(tr.selection.$from.before(-1), key, indent - inherited)
      view.dispatch(tr)
    })) return true
  }
  return false
}

function indentBlock(tr: Transaction, node: Node, pos: number, step: number) {
  const indent = indentOf(node)
  const next = level(indent + step)
  if (next !== indent) tr.setNodeAttribute(pos, indentKey(node), next)
}

export function blockTab(view: EditorView, event: KeyboardEvent) {
  if (event.key !== 'Tab' || event.ctrlKey || event.metaKey || event.altKey || event.isComposing || view.composing)
    return false
  const { state } = view
  const { selection } = state
  const { $from, from, to } = selection
  // Cell navigation belongs to TableKit. A selected table node is a block like any other.
  if (selection instanceof CellSelection) return false
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === 'table') return false
  const step = event.shiftKey ? -1 : 1
  const tr = closeHistory(state.tr)
  if (selection instanceof NodeSelection) {
    if (!selection.node.isBlock) return false
    indentBlock(tr, selection.node, from, step)
  } else if ($from.sameParent(selection.$to) && $from.parent.isTextblock) {
    let depth = $from.depth
    const parent = $from.node(-1)
    if (listItem(parent)) {
      if (nestItem(view, event.shiftKey)) return true
      depth--
    } else if (parent.type.name === 'blockquote' || parent.type.name === 'callout') depth--
    indentBlock(tr, $from.node(depth), $from.before(depth), step)
  } else {
    // Apply the change once per sibling, without also indenting its descendants.
    const depth = $from.sharedDepth(to)
    $from.node(depth).nodesBetween(from - $from.start(depth), to - $from.start(depth), (node, pos) => {
      if (node.isBlock) indentBlock(tr, node, pos, step)
      return false
    }, $from.start(depth))
  }
  if (tr.docChanged) view.dispatch(tr)
  return true
}
