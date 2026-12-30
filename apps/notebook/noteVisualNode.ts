import { Node, type JSONContent } from '@tiptap/core'
import { inlinePhoto, parseVisual, visual, visualHtml, visualText, type NoteVisual } from './noteVisual'
import { storePhoto } from './art'
import './noteVisual.css'

export const NoteVisualBlock = Node.create({
  name: 'noteVisual',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return { layout: { default: null, rendered: false } }
  },
  parseHTML() {
    return [{
      tag: 'div[data-note-visual]',
      getAttrs(el) {
        const layout = parseVisual(el.getAttribute('data-note-visual') ?? '', true)
        return layout ? { layout } : false
      },
    }]
  },
  renderHTML({ node, HTMLAttributes }) {
    const layout = visual(node.attrs.layout, true)
    const el = document.createElement('div')
    el.className = 'note-visual'
    if (layout) {
      el.dataset.noteVisual = JSON.stringify(layout)
      el.innerHTML = visualHtml(layout)
    }
    for (const [name, value] of Object.entries(HTMLAttributes)) el.setAttribute(name, value)
    return el
  },
  renderText({ node }) {
    const layout = visual(node.attrs.layout, true)
    return layout ? visualText(layout) : ''
  },
})

// Wait for confirmation before creating any notebook media. Repeated uses share a single asset.
export async function saveVisualPictures(doc: JSONContent) {
  const saved = new Map<string, string>()
  async function visit(node: JSONContent) {
    if (node.type === 'noteVisual') {
      const layout: NoteVisual = node.attrs!.layout
      if (layout.type === 'meter') return
      for (const item of layout.items) {
        if (typeof item.src !== 'string' || !inlinePhoto(item.src)) continue
        if (!saved.has(item.src)) saved.set(item.src, await storePhoto(item.src, false))
        item.src = saved.get(item.src)
      }
    }
    for (const child of node.content ?? []) await visit(child)
  }
  await visit(doc)
}
