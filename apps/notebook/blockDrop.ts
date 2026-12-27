import { closeHistory } from '@tiptap/pm/history'
import { Fragment, type Node as Block } from '@tiptap/pm/model'
import { NodeSelection, Selection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

function nearestRow(container: Element, y: number) {
  for (const row of container.children) {
    if (row.getBoundingClientRect().bottom >= y) return row
  }
  return container.lastElementChild
}

// Resolve the row under the pointer, including list markers and the blank
// space alongside a photo. Text offsets must not affect the drop position.
function targetAt(view: EditorView, event: DragEvent) {
  const { clientX: x, clientY: y } = event
  const hit = event.target === view.dom
    ? document.elementFromPoint(view.dom.getBoundingClientRect().left + 4, y)
    : event.target
  let row = (hit instanceof Element && hit.closest('li, ul, ol, [data-column], [data-column] > *, .tiptap > *'))
    || nearestRow(view.dom, y)
  while (row?.matches('ul, ol, [data-column], [data-columns]')) {
    const box = row.getBoundingClientRect()
    if (row.hasAttribute('data-columns')) {
      if (y < box.top || y > box.bottom) break
      row = row.children[x < box.left + box.width / 2 ? 0 : 1]
    } else row = nearestRow(row, y)
  }
  if (!row || !view.dom.contains(row)) return
  const parent = row.parentElement!
  const pos = view.posAtDOM(parent, Array.prototype.indexOf.call(parent.childNodes, row))
  const rect = row.getBoundingClientRect()
  const left = row.matches('li') ? parent.getBoundingClientRect().left : rect.left
  const box = new DOMRect(left, rect.top, rect.right - left, rect.height)
  const line = row.matches('li') ? row.querySelector('p')?.getBoundingClientRect() ?? box : box
  const inset = Math.min(14, line.height * .22)
  const edge = Math.min(48, box.width * .25)
  const side = y > line.top + inset && y < line.bottom - inset && x >= box.left &&
    (x < box.left + edge || x > box.right - edge)
  const after = side ? x > box.left + box.width / 2 : y > line.top + line.height / 2
  return { pos, side, after, box }
}

function asBlock(parent: Block, node: Block) {
  return parent.type.isInGroup('list') ? parent.copy(Fragment.from(node)) : node
}

function moveBlock(view: EditorView, from: number, drop: NonNullable<ReturnType<typeof targetAt>>) {
  const { doc, schema } = view.state
  const $from = doc.resolve(from)
  const source = $from.nodeAfter!
  const tr = closeHistory(view.state.tr)
  // An item leaving its list takes its own wrapper. Remove an empty source list.
  if ($from.parent.type.isInGroup('list') && $from.parent.childCount === 1)
    tr.delete($from.before(), $from.after())
  else tr.delete(from, from + source.nodeSize)

  const pos = tr.mapping.map(drop.pos)
  const $target = tr.doc.resolve(pos)
  const target = $target.nodeAfter!
  const parent = $target.parent
  const inList = parent.type.isInGroup('list')
  let start = pos + (drop.after ? target.nodeSize : 0)
  if (!drop.side && (!inList || target.type === source.type)) {
    tr.insert(start, inList ? source : asBlock($from.parent, source))
  } else {
    let block = asBlock($from.parent, source)
    let offset = 0
    if (drop.side) {
      const other = asBlock(parent, target)
      const pair = (drop.after ? [other, block] : [block, other]).map(n => schema.nodes.column.create(null, n))
      block = schema.nodes.columns.create(null, pair)
      offset = 2 + (drop.after ? pair[0].nodeSize : 0)
    }
    if (inList) {
      // Split around the targeted item (or insertion boundary) without
      // folding the other items into a column or changing their type.
      const cut = drop.side ? $target.parentOffset : start - $target.start()
      const before = parent.content.cut(0, cut)
      const after = parent.content.cut(cut + (drop.side ? target.nodeSize : 0))
      const parts = [block]
      if (before.size) parts.unshift(parent.copy(before))
      if (after.size) parts.push(parent.copy(after))
      start = $target.before() + (before.size ? parts[0].nodeSize : 0)
      tr.replaceWith($target.before(), $target.after(), parts)
    } else {
      start = pos
      tr.replaceWith(pos, pos + target.nodeSize, block)
    }
    start += offset
  }
  if (tr.doc.eq(doc)) return
  tr.setSelection(Selection.near(tr.doc.resolve(start)))
  view.focus()
  view.dispatch(tr.setMeta('uiEvent', 'drop'))
}

export function blockDrop(view: EditorView, event: DragEvent, marker: HTMLElement) {
  const slice = view.dragging?.slice
  if (!slice || slice.openStart || slice.openEnd || slice.content.childCount !== 1) return false
  const source = slice.content.firstChild!
  if (!source.isBlock) return false
  const { selection, doc } = view.state
  let from = selection instanceof NodeSelection && selection.node === source ? selection.from : -1
  // A photo dragged directly may not be selected.
  if (from < 0) doc.descendants((node, pos) => {
    if (node === source) from = pos
    return from < 0
  })
  if (from < 0) return false
  event.preventDefault()
  const drop = targetAt(view, event)
  if (event.type === 'drop') view.dragging = null
  if (!drop || (drop.pos >= from && drop.pos < from + source.nodeSize)) {
    marker.remove()
    return true
  }
  if (event.type === 'drop') {
    marker.remove()
    moveBlock(view, from, drop)
    return true
  }
  const { box, side, after } = drop
  const root = view.dom.parentElement!
  const rect = root.getBoundingClientRect()
  marker.className = side ? 'column-drop' : 'block-drop'
  marker.style.left = (side && after ? box.right : box.left) - rect.left + 'px'
  marker.style.top = (!side && after ? box.bottom : box.top) - rect.top + 'px'
  marker.style.width = side ? '' : box.width + 'px'
  marker.style.height = side ? box.height + 'px' : ''
  if (!marker.isConnected) root.append(marker)
  return true
}
