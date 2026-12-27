import type { Range } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

const empty = { query: '', hits: [] as Range[], index: 0, decorations: DecorationSet.empty }
export const findKey = new PluginKey<typeof empty>('notebookFind')

function matches(doc: Node, query: string) {
  const pattern = new RegExp(query.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&'), 'giu')
  const hits: Range[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return
    // Marks can split a word into several nodes. Keep one position per inline leaf.
    const text = node.textBetween(0, node.content.size, '', '\n')
    for (const match of text.matchAll(pattern)) {
      const from = pos + 1 + match.index
      hits.push({ from, to: from + match[0].length })
    }
    return false
  })
  return hits
}

export const findPlugin = new Plugin<typeof empty>({
  key: findKey,
  state: {
    init: () => empty,
    apply(tr, previous) {
      const action = tr.getMeta(findKey)
      if (!action && (!tr.docChanged || !previous.query)) return previous
      const query = action?.query ?? previous.query
      if (!query) return empty
      const hits = tr.docChanged || query !== previous.query ? matches(tr.doc, query) : previous.hits
      const anchor = action?.from ?? (tr.docChanged ? tr.mapping.map(previous.hits[previous.index]?.from ?? 0) : 0)
      const index = action?.index ?? Math.max(0, hits.findIndex(hit => hit.from >= anchor))
      const decorations = DecorationSet.create(tr.doc, hits.map(({ from, to }, i) =>
        Decoration.inline(from, to, { class: i === index ? 'find-hit find-current' : 'find-hit' })))
      return { query, hits, index, decorations }
    },
  },
  props: { decorations(state) { return findKey.getState(state)?.decorations } },
})

export function replaceMatches(state: EditorState, text: string, all: boolean) {
  const { hits, index } = findKey.getState(state)!
  const tr = closeHistory(state.tr)
  // Replace backwards so every range still refers to its original text and marks.
  const targets = all ? hits : hits.slice(index, index + 1)
  for (const { from, to } of targets.toReversed()) {
    if (text) tr.replaceWith(from, to, state.schema.text(text, state.doc.resolve(from).nodeAfter!.marks))
    else tr.delete(from, to)
  }
  return tr.setMeta(findKey, { from: all || !hits.length ? 0 : hits[index].from + text.length })
}
