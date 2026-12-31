import type { Editor, JSONContent } from '@tiptap/core'
import { describe, exportBlocks } from './wiki'
import { DOMSerializer } from '@tiptap/pm/model'
import { label, type Note } from './book'
import { cover } from './art'
import { embedNoteImages } from './noteImages'
import { exportMarkdown, exportName } from './exportMarkdown'
import './print.css'
import { renderSource, type SourceType } from './richBlocks'

function inlinePhoto(id: string, editor: Editor) {
  const src = cover(id)
  if (src?.startsWith('data:image/')) return src
  const image = Array.from(editor.view.dom.querySelectorAll<HTMLImageElement>('img.photo, img[data-note-emoji], img.nv-photo'))
    .find(img => img.getAttribute('src') === src)
  if (!image?.naturalWidth) throw Error('图片尚未加载')
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  canvas.getContext('2d')!.drawImage(image, 0, 0)
  return canvas.toDataURL('image/webp', .92)
}

function printDocument(note: Note, body: JSONContent, editor: Editor, reference: (type: string, id: string) => string) {
  const page = document.createElement('section')
  page.id = 'notebook-print'
  const style = getComputedStyle(editor.view.dom)
  page.style.fontFamily = style.fontFamily
  page.style.fontSize = style.fontSize
  const src = cover(note.cover)
  if (src) {
    const image = document.createElement('img')
    image.className = 'print-cover'
    image.src = src
    page.append(image)
  }
  const title = document.createElement('h1')
  title.className = 'print-title'
  title.textContent = label(note)
  page.append(title)
  // Serialize the complete model without editor widgets, selections or folded decorations.
  const { schema } = editor.state
  const doc = schema.nodeFromJSON(body)
  page.append(DOMSerializer.fromSchema(schema).serializeFragment(doc.content))
  for (const el of page.querySelectorAll<HTMLElement>('[data-card], [data-whiteboard]')) {
    const item = document.createElement('p')
    item.className = 'print-reference'
    if (el.dataset.blockIndent) {
      item.dataset.blockIndent = el.dataset.blockIndent
      item.style.setProperty('--block-inset', el.style.getPropertyValue('--block-inset'))
    }
    item.textContent = el.dataset.card ? reference('card', el.dataset.card) : reference('whiteboard', el.dataset.whiteboard!)
    el.replaceWith(item)
  }
  return page
}

export async function exportNote(format: 'md' | 'pdf', note: Note, notes: Note[], editor: Editor,
  reference: (type: string, id: string) => string) {
  const title = label(note)
  const name = exportName(title, format)
  const body = exportBlocks(editor.getJSON(), notes)
  if (format === 'md') {
    const text = exportMarkdown(title, await embedNoteImages(body), node => {
      if (node.type === 'wikiLink' || node.type === 'syncBlock') {
        const { title, detail } = describe(notes.find(n => n.id === node.attrs?.id), node.attrs?.blockId)
        return title + (detail ? '#' + detail : '')
      }
      return reference(node.type!, node.attrs!.id)
    }, node => inlinePhoto(node.attrs!.src, editor))
    return window.awh.exportFile(name, text)
  }

  const page = printDocument(note, body, editor, reference)
  document.body.append(page)
  try {
    for (const el of page.querySelectorAll('details')) el.open = true
    for (const el of page.querySelectorAll<HTMLElement>('[data-formula]')) {
      const source = el.dataset.source!
      await renderSource(el, el.dataset.formula as SourceType, source).catch(() => { el.textContent = source })
    }
    await Promise.all(Array.from(page.querySelectorAll('img'), image => image.decode()))
    await document.fonts.ready
    if (editor.isDestroyed || !page.isConnected) return false
    return await window.awh.exportFile(name, null)
  } finally {
    page.remove()
  }
}
