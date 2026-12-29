import type { Node as Doc } from '@tiptap/pm/model'
import { AllSelection, NodeSelection, Plugin, Selection, TextSelection } from '@tiptap/pm/state'
import type { Mappable } from '@tiptap/pm/transform'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { NodeRangeSelection } from '@tiptap/extension-node-range'
import { scrollAtEdge } from './sidebarSelection'

// A text selection cannot end between two block nodes. Keep the exact text
// anchor and the outer edge of the last image, without selecting the next line.
class BlockEdgeSelection extends Selection {
  eq(other: Selection) {
    return other instanceof BlockEdgeSelection && this.anchor === other.anchor && this.head === other.head
  }
  map(doc: Doc, mapping: Mappable): Selection {
    const anchor = doc.resolve(mapping.map(this.anchor))
    const head = doc.resolve(mapping.map(this.head))
    if (!anchor.parent.inlineContent || head.parent.inlineContent || anchor.pos === head.pos)
      return TextSelection.between(anchor, head)
    return new BlockEdgeSelection(anchor, head)
  }
  toJSON() {
    return { type: 'notebookBlockEdge', anchor: this.anchor, head: this.head }
  }
  static fromJSON(doc: Doc, value: { anchor: number; head: number }) {
    return new BlockEdgeSelection(doc.resolve(value.anchor), doc.resolve(value.head))
  }
}
Selection.jsonID('notebookBlockEdge', BlockEdgeSelection)

// Start beside a block so dragging the image itself still moves it.
function marginSelection(view: EditorView) {
  const page = view.dom.closest<HTMLElement>('.page-scroll')
  if (!page) return {}
  let drag: AbortController | undefined
  function begin(event: MouseEvent) {
    if (!page || event.button !== 0 || !(event.target instanceof Element) || !event.target.contains(view.dom)) return
    const { left, right, top, bottom } = view.dom.getBoundingClientRect()
    const { clientX: x, clientY: y } = event
    if (y < top || y > bottom || x < left - 44 || x > right + 44 || x >= page.getBoundingClientRect().right - 10 ||
        (x >= left && x <= right && event.target !== view.dom)) return

    // Measure once in scroll coordinates, skipping folded blocks.
    const { doc } = view.state
    const rows: { from: number; to: number; top: number; bottom: number }[] = []
    const offset = page.scrollTop
    doc.forEach((node, pos) => {
      const dom = view.nodeDOM(pos)
      if (!(dom instanceof Element)) return
      const box = dom.getBoundingClientRect()
      if (box.height) rows.push({ from: pos, to: pos + node.nodeSize, top: box.top + offset, bottom: box.bottom + offset })
    })
    const first = rows.find(row => row.top <= y + offset && row.bottom >= y + offset)
    if (!first) return
    // Own the gesture before ProseMirror can start a competing text selection.
    event.preventDefault()
    event.stopPropagation()
    drag?.abort()
    const current = drag = new AbortController()
    const { signal } = current
    let frame = 0, previous = 0, pointer = y
    let last: typeof first | undefined
    const draw = (now: number) => {
      frame = 0
      if (view.state.doc !== doc) return current.abort()
      const scrolling = scrollAtEdge(page, pointer, previous ? Math.min(32, now - previous) : 16)
      previous = now
      const end = rows.find(row => row.bottom >= pointer + page.scrollTop) ?? rows[rows.length - 1]
      if (last !== end) {
        last = end
        const selection = first === end ? NodeSelection.create(doc, first.from)
          : first.from < end.from ? NodeRangeSelection.create(doc, first.from, end.to, 0)
          : NodeRangeSelection.create(doc, first.to, end.from, 0)
        view.dispatch(view.state.tr.setSelection(selection))
        view.focus()
      }
      if (scrolling) frame = requestAnimationFrame(draw)
    }
    window.addEventListener('mousemove', move => {
      if (!(move.buttons & 1)) return current.abort()
      if (!last && Math.hypot(move.clientX - x, move.clientY - y) < 4) return
      pointer = move.clientY
      if (!frame) frame = requestAnimationFrame(draw)
    }, { signal })
    window.addEventListener('mouseup', up => {
      if (frame) {
        cancelAnimationFrame(frame)
        pointer = up.clientY
        draw(performance.now())
      }
      current.abort()
    }, { signal })
    window.addEventListener('blur', () => current.abort(), { signal })
    signal.addEventListener('abort', () => cancelAnimationFrame(frame))
  }
  page.addEventListener('mousedown', begin, true)
  return { destroy() { drag?.abort(); page.removeEventListener('mousedown', begin, true) } }
}

export function blockSelection() {
  let start: MouseEvent | undefined
  return new Plugin({
    view: marginSelection,
    props: {
      decorations({ doc, selection }) {
        if (selection.empty || !(selection instanceof TextSelection || selection instanceof AllSelection ||
            selection instanceof BlockEdgeSelection)) return null
        const marks: Decoration[] = []
        const { from, to } = selection
        doc.nodesBetween(from, to, (node, pos) => {
          if (!node.isText && (node.isAtom || node.type.name === 'table') && pos >= from && pos + node.nodeSize <= to)
            marks.push(Decoration.node(pos, pos + node.nodeSize, { class: 'block-in-selection' }))
        })
        return marks.length ? DecorationSet.create(doc, marks) : null
      },
      handleDOMEvents: {
        mousedown(view, event) {
          const control = event.target instanceof Element &&
            event.target.closest('button, input, select, [contenteditable=false], [data-resize-handle]')
          start = event.button === 0 && !event.shiftKey && event.target !== view.dom &&
            (!control || control === view.dom) ? event : undefined
        },
        dragstart() { start = undefined },
        mouseup(view, event) {
          const down = start
          start = undefined
          if (!down || event.button !== 0 || Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) < 4) return
          const hit = view.posAtCoords({ left: event.clientX, top: event.clientY })
          if (!hit || hit.inside < 0) return
          const { doc, tr } = view.state
          const node = doc.nodeAt(hit.inside)
          if (!node?.isBlock || !node.isAtom) return
          const range = view.dom.ownerDocument.getSelection()
          if (!range?.anchorNode || !view.dom.contains(range.anchorNode)) return
          const anchor = doc.resolve(view.posAtDOM(range.anchorNode, range.anchorOffset))
          if (!anchor.parent.inlineContent) return
          const edge = hit.inside < anchor.pos ? hit.inside : hit.inside + node.nodeSize
          view.dispatch(tr.setSelection(new BlockEdgeSelection(anchor, doc.resolve(edge))))
        },
      },
    },
  })
}
