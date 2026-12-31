import type { PageViewport, PDFDocumentProxy } from 'pdfjs-dist'

// Store marks in PDF points so they remain anchored through zoom, rotation and export.
export type Box = { x: number; y: number; width: number; height: number }
export type Mark = { page: number; boxes: Box[]; quote: string; note: string }
export type Progress = {
  page: number; continuous?: boolean; bookmarks: number[]; marks: Mark[]
  zoom?: number | 'width'; rotation?: number; panel?: boolean
  position?: { page: number; offset: number; left: number }
}

export function box(x: number, y: number, x2: number, y2: number): Box {
  return { x: Math.min(x, x2), y: Math.min(y, y2), width: Math.abs(x2 - x), height: Math.abs(y2 - y) }
}
export function toPdf(v: PageViewport, r: Box) {
  const a = v.convertToPdfPoint(r.x, r.y)
  const b = v.convertToPdfPoint(r.x + r.width, r.y + r.height)
  return box(a[0], a[1], b[0], b[1])
}
export function fromPdf(v: PageViewport, r: Box) {
  const [x, y] = v.convertToViewportPoint(r.x, r.y)
  const [x2, y2] = v.convertToViewportPoint(r.x + r.width, r.y + r.height)
  return box(x, y, x2, y2)
}

export function pageText(pdf: PDFDocumentProxy) {
  const pages = new Map<number, Promise<string>>()
  return (page: number) => {
    if (!pages.has(page)) {
      const result = pdf.getPage(page).then(p => p.getTextContent()).then(content =>
        content.items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : '') : '').join('').trim())
      pages.set(page, result)
      result.catch(() => pages.delete(page))
    }
    return pages.get(page)!
  }
}

export async function fullText(count: number, text: (page: number) => Promise<string>, valid: () => boolean) {
  let body = ''
  for (let i = 1; i <= count; i++) {
    if (!valid()) throw Error('文档或选区已变化')
    const value = await text(i)
    if (value) body += '【第 ' + i + ' 页】\n' + value + '\n\n'
    // Let the host reject oversized documents. Never present a truncated body as complete.
    if (body.length > 320000) break
  }
  return body
}

export async function annotated(bytes: Uint8Array, marks: Mark[]) {
  if (!marks.length) return bytes
  const { PDFDocument, PDFHexString, PDFName, rgb, BlendMode } = await import('pdf-lib')
  const doc = await PDFDocument.load(bytes)
  for (const mark of marks) {
    const page = doc.getPage(mark.page - 1)
    for (const rect of mark.boxes) {
      page.drawRectangle({ ...rect, color: rgb(1, .85, .14), opacity: .43, blendMode: BlendMode.Multiply })
    }
    if (mark.note) {
      const { x, y, height } = mark.boxes[0]
      const note = doc.context.obj({
        Type: PDFName.of('Annot'), Subtype: PDFName.of('Text'), Rect: [x, y + height - 18, x + 18, y + height],
        Contents: PDFHexString.fromText(mark.note), Name: PDFName.of('Comment'), C: [1, .8, 0],
      })
      page.node.addAnnot(doc.context.register(note))
    }
  }
  return doc.save()
}
