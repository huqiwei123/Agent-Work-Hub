import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'

type Section = { heading: number; from: number; to: number }
type Folds = { sections: Section[]; folded: number[]; decorations: DecorationSet }
export const foldKey = new PluginKey<Folds>('notebookFolds')

function sectionsIn(doc: Node) {
  const sections: Section[] = []
  doc.descendants((node, heading, parent, index) => {
    if (node.type.name !== 'heading' || !parent) return !node.isTextblock
    // A heading in a column or quote can only fold siblings in that container.
    const from = heading + node.nodeSize
    let to = from
    for (let i = index + 1; i < parent.childCount; i++) {
      const next = parent.child(i)
      if (next.type.name === 'heading' && next.attrs.level <= node.attrs.level) break
      to += next.nodeSize
    }
    if (to > from) sections.push({ heading, from, to })
    return false
  })
  return sections
}

export function toggleSection(state: EditorState, heading: number) {
  const { sections, folded } = foldKey.getState(state)!
  const section = sections.find(s => s.heading === heading)
  if (!section) return
  const tr = state.tr
  const next = new Set(folded)
  if (!next.delete(heading)) {
    next.add(heading)
    if (state.selection.from < section.to && state.selection.to > section.from)
      tr.setSelection(TextSelection.create(state.doc, section.from - 1))
  }
  return tr.setMeta(foldKey, [...next]).setMeta('addToHistory', false)
}

export function revealSection(view: EditorView, pos: number) {
  const { sections, folded } = foldKey.getState(view.state)!
  if (!folded.length) return
  const next = new Set(folded)
  for (const s of sections) if (pos >= s.from && pos < s.to) next.delete(s.heading)
  if (next.size !== folded.length) view.dispatch(view.state.tr.setMeta(foldKey, [...next]))
}

function arrow(heading: number, collapsed: boolean) {
  return Decoration.widget(heading + 1, (view, getPos) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'section-toggle'
    button.title = collapsed ? '展开章节' : '收起章节'
    button.setAttribute('aria-label', button.title)
    button.setAttribute('aria-expanded', String(!collapsed))
    button.onmousedown = event => event.preventDefault()
    button.onclick = () => {
      const pos = getPos()
      if (pos == null) return
      const tr = toggleSection(view.state, pos - 1)
      if (tr) view.dispatch(tr)
    }
    return button
  }, { side: -1, key: 'section-' + collapsed, ignoreSelection: true, stopEvent: () => true })
}

function decorate(doc: Node, sections: Section[], folded: number[]): Folds {
  const decorations: Decoration[] = []
  const hidden = new Set(folded)
  let hiddenUntil = 0
  for (const { heading, from, to } of sections) {
    if (heading < hiddenUntil) continue
    decorations.push(Decoration.node(heading, from, { class: 'section-heading' }), arrow(heading, hidden.has(heading)))
    if (!hidden.has(heading)) continue
    hiddenUntil = to
    doc.nodesBetween(from, to, (node, pos) => {
      if (pos < from) return true
      decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'section-hidden' }))
      return false
    })
  }
  return { sections, folded, decorations: DecorationSet.create(doc, decorations) }
}

export const foldPlugin = new Plugin<Folds>({
  key: foldKey,
  state: {
    init: (_, state) => decorate(state.doc, sectionsIn(state.doc), []),
    apply(tr, previous) {
      const requested: number[] | undefined = tr.getMeta(foldKey)
      if (!tr.docChanged && !requested && (!tr.selectionSet || !previous.folded.length)) return previous
      const sections = tr.docChanged ? sectionsIn(tr.doc) : previous.sections
      const keep = new Set(requested ?? previous.folded.flatMap(pos => {
        const mapped = tr.mapping.mapResult(pos)
        return mapped.deleted ? [] : [mapped.pos]
      }))
      const folded = sections.filter(s => keep.has(s.heading) &&
        !(tr.selectionSet && tr.selection.from < s.to && tr.selection.to > s.from)).map(s => s.heading)
      if (!tr.docChanged && !requested && folded.length === previous.folded.length) return previous
      return decorate(tr.doc, sections, folded)
    },
  },
  props: { decorations: state => foldKey.getState(state)?.decorations },
})
