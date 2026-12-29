import { Node } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { getNodeRangeDecorations, NodeRangeSelection } from '@tiptap/extension-node-range'
import { blockDrop, startBlockDrag } from './blockDrop.ts'

const Column = Node.create({
  name: 'column', content: 'block*', isolating: true,
  parseHTML: () => [{ tag: 'div[data-column]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', { ...HTMLAttributes, 'data-column': '' }, 0],
})

export const Columns = Node.create({
  name: 'columns', group: 'block', content: 'column{2}', isolating: true,
  addExtensions: () => [Column],
  parseHTML: () => [{ tag: 'div[data-columns]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', { ...HTMLAttributes, 'data-columns': '' }, 0],
  addProseMirrorPlugins() {
    const marker = document.createElement('div')
    const clear = () => marker.remove()
    return [new Plugin({
      view(view) {
        const root = view.dom.parentElement!
        root.addEventListener('dragend', clear)
        return { destroy() { root.removeEventListener('dragend', clear); clear() } }
      },
      props: {
        decorations({ selection }) {
          return selection instanceof NodeRangeSelection ? getNodeRangeDecorations([...selection.ranges]) : null
        },
        handleDOMEvents: {
          dragstart: (view, event) => startBlockDrag(view, event),
          dragenter: (view, event) => blockDrop(view, event, marker),
          dragover: (view, event) => blockDrop(view, event, marker),
          drop: (view, event) => blockDrop(view, event, marker),
          dragleave(view, event) {
            if (!view.dom.contains(event.relatedTarget as HTMLElement)) clear()
          },
        },
      },
      appendTransaction(transactions, _, state) {
        if (!transactions.some(tr => tr.docChanged)) return
        const tr = state.tr
        state.doc.descendants((node, pos) => {
          if (node.type.name !== 'columns') return
          const left = node.child(0), right = node.child(1)
          if (left.childCount && right.childCount) return
          const start = tr.mapping.map(pos)
          tr.replaceWith(start, start + node.nodeSize, (left.childCount ? left : right).content)
          return false
        })
        return tr.docChanged ? tr : null
      },
    })]
  },
})
