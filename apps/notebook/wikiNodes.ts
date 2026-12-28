import { Extension, Node } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { shallowReactive } from 'vue'
import { describe, kinds, type WikiTarget } from './wiki.ts'
import type { Note } from './book'

export const Anchors = Extension.create({
  name: 'notebookAnchors',
  addGlobalAttributes: () => [{
    types: Object.keys(kinds),
    attributes: { anchor: { default: null, rendered: false, keepOnSplit: false } },
  }],
  addProseMirrorPlugins: () => [new Plugin({
    // A drag-copy or a split must not leave two targets with the same ID.
    appendTransaction(transactions, old, state) {
      if (!transactions.some(tr => tr.docChanged)) return
      const seen = new Map<string, number>()
      const tr = state.tr
      state.doc.descendants((node, pos) => {
        const id = node.attrs.anchor
        if (!id) return !node.isTextblock
        const first = seen.get(id)
        if (first === undefined) seen.set(id, pos)
        else {
          let original = -1
          old.doc.descendants((prev, at) => { if (prev.attrs.anchor === id) original = at })
          for (const step of transactions) original = step.mapping.map(original)
          tr.setNodeAttribute(original === pos ? first : pos, 'anchor', null)
          if (original === pos) seen.set(id, pos)
        }
        return !node.isTextblock
      })
      if (tr.docChanged) return tr
    },
  })],
})

export function wikiNodes(notes: () => Note[]) {
  const views = shallowReactive(new Map<number, { dom: HTMLElement; target: WikiTarget; sync: boolean }>())
  let key = 0
  function reference(sync: boolean) {
    const tag = sync ? 'div' : 'span'
    const name = sync ? 'syncBlock' : 'wikiLink'
    return Node.create({
      name, group: sync ? 'block' : 'inline', inline: !sync, atom: true, draggable: sync,
      addAttributes: () => ({
        id: { default: '', rendered: false }, blockId: { default: null, rendered: false },
      }),
      parseHTML: () => [{ tag: tag + '[data-wiki]', getAttrs: el => ({
        id: el.dataset.wiki, blockId: el.dataset.block || null,
      }) }],
      renderHTML({ node, HTMLAttributes }) {
        const { id, blockId } = node.attrs
        const { caption } = describe(notes().find(n => n.id === id), blockId)
        return [tag, { ...HTMLAttributes, 'data-wiki': id, 'data-block': blockId }, caption]
      },
      addNodeView: () => ({ node }) => {
        const dom = document.createElement(tag)
        dom.className = sync ? 'wiki-sync' : 'wiki-inline'
        dom.contentEditable = 'false'
        const index = key++
        views.set(index, { dom, target: { id: node.attrs.id, blockId: node.attrs.blockId }, sync })
        return {
          dom, ignoreMutation: () => true,
          stopEvent: event => (event.target as Element)?.closest?.('button') != null,
          destroy: () => { views.delete(index) },
        }
      },
    })
  }
  return { views, extensions: [Anchors, reference(false), reference(true)] }
}
