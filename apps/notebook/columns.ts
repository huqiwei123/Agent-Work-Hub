import { Node } from '@tiptap/core'
import type { Node as Block } from '@tiptap/pm/model'
import { Plugin, Selection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

const Column = Node.create({
  name: 'column', content: 'block*', isolating: true,
  parseHTML: () => [{ tag: 'div[data-column]' }],
  renderHTML: () => ['div', { 'data-column': '' }, 0],
})

function canPair(node: Block) {
  return node.isTextblock || node.type.name === 'photo'
}

function sideDrop(view: EditorView, event: DragEvent) {
  const slice = view.dragging?.slice
  if (!slice || slice.openStart || slice.openEnd || slice.content.childCount !== 1) return
  const source = slice.content.firstChild!
  if (!canPair(source)) return

  const { clientX, clientY } = event
  // The space beside a small photo belongs to the same row.
  const hit = event.target === view.dom
    ? document.elementFromPoint(view.dom.getBoundingClientRect().left + 4, clientY)
    : event.target
  const row = hit instanceof Element && hit.closest('.tiptap > *')
  if (!row || row.parentElement !== view.dom) return
  const box = row.getBoundingClientRect()
  const inset = Math.min(14, box.height * .18)
  if (clientY < box.top + inset || clientY > box.bottom - inset) return
  const right = clientX >= box.right - box.width * .25
  if (!right && clientX > box.left + box.width * .25) return

  const pos = view.posAtDOM(view.dom, Array.prototype.indexOf.call(view.dom.childNodes, row))
  const target = view.state.doc.nodeAt(pos)
  if (!target || target === source || !canPair(target)) return
  return { source, target, pos, right, box }
}

export const Columns = Node.create({
  name: 'columns', group: 'block', content: 'column{2}', isolating: true,
  addExtensions: () => [Column],
  parseHTML: () => [{ tag: 'div[data-columns]' }],
  renderHTML: () => ['div', { 'data-columns': '' }, 0],
  addProseMirrorPlugins() {
    const marker = document.createElement('div')
    marker.className = 'column-drop'
    const clear = () => marker.remove()
    return [new Plugin({
      view(view) {
        const root = view.dom.parentElement!
        root.addEventListener('dragend', clear)
        return { destroy() { root.removeEventListener('dragend', clear); clear() } }
      },
      props: {
        handleDOMEvents: {
          dragover(view, event) {
            const drop = sideDrop(view, event)
            if (!drop) return clear()
            const { box, right } = drop
            const root = view.dom.parentElement!
            const rect = root.getBoundingClientRect()
            marker.style.left = (right ? box.right : box.left) - rect.left + 'px'
            marker.style.top = box.top - rect.top + 'px'
            marker.style.height = box.height + 'px'
            if (!marker.isConnected) root.append(marker)
          },
          dragleave(view, event) {
            if (!view.dom.contains(event.relatedTarget as HTMLElement)) clear()
          },
          drop: clear,
        },
        handleDrop(view, event, _, move) {
          const drop = sideDrop(view, event)
          if (!drop || !move) return false
          const { source, target, pos, right } = drop
          const { doc, schema, tr } = view.state
          // Direct photo drags need not have selected the image first.
          let from = -1
          doc.descendants((node, offset) => {
            if (node === source) from = offset
            return node.type.name === 'columns' || node.type.name === 'column'
          })
          if (from < 0) return false
          const pair = (right ? [target, source] : [source, target]).map(block => schema.nodes.column.create(null, block))
          tr.delete(from, from + source.nodeSize)
          const start = tr.mapping.map(pos)
          tr.replaceWith(start, start + target.nodeSize, schema.nodes.columns.create(null, pair))
          tr.setSelection(Selection.near(tr.doc.resolve(start + 2 + (right ? pair[0].nodeSize : 0))))
          view.focus()
          view.dispatch(tr.setMeta('uiEvent', 'drop'))
          return true
        },
      },
      appendTransaction(transactions, _, state) {
        if (!transactions.some(tr => tr.docChanged)) return
        const tr = state.tr
        state.doc.forEach((node, pos) => {
          if (node.type.name !== 'columns') return
          const left = node.child(0), right = node.child(1)
          if (left.childCount && right.childCount) return
          const start = tr.mapping.map(pos)
          tr.replaceWith(start, start + node.nodeSize, (left.childCount ? left : right).content)
        })
        return tr.docChanged ? tr : null
      },
    })]
  },
})
