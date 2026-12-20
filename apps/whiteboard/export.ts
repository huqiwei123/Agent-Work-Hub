import { copyOf, exportAs } from '../../packages/sdk/desk'
import { canvasBlob, dataUrl, inlineImage } from '../../packages/sdk/images'
import { bounds, resolved, type Board } from './scene'

export async function exportBoard(board: Board, layer: SVGGElement, format: 'png' | 'svg' | 'json') {
  const snapshot = copyOf(board)
  const images = new Map<string, string>()
  const nodes = layer.cloneNode(true) as SVGGElement
  for (const item of snapshot.elements) if (item.src) {
    if (!images.has(item.src)) images.set(item.src, await inlineImage(item.src))
    item.src = images.get(item.src)
  }
  const name = (snapshot.name || '白板') + '.' + format
  if (format === 'json') return exportAs(name, JSON.stringify({ format: 'awh-board-1', board: snapshot }))
  const b = bounds(resolved(snapshot.elements))
  const w = Math.ceil(b.w + 72), h = Math.ceil(b.h + 72)
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', [b.x - 36, b.y - 36, w, h].join(' '))
  svg.setAttribute('width', String(w))
  svg.setAttribute('height', String(h))
  const bg = document.createElementNS(svg.namespaceURI, 'rect')
  for (const [k, value] of Object.entries({ x: b.x - 36, y: b.y - 36, width: w, height: h, fill: '#ffffff' }))
    bg.setAttribute(k, String(value))
  nodes.removeAttribute('transform')
  for (const node of nodes.querySelectorAll('[data-hit]')) node.remove()
  for (const image of nodes.querySelectorAll('image')) image.setAttribute('href', images.get(image.getAttribute('href')!) || '')
  svg.append(bg, nodes)
  const contents = new XMLSerializer().serializeToString(svg)
  if (format === 'svg') return exportAs(name, contents)
  const canvas = document.createElement('canvas')
  const scale = Math.min(2, 8192 / Math.max(w, h), Math.sqrt(32e6 / (w * h)))
  canvas.width = Math.max(1, Math.round(w * scale))
  canvas.height = Math.max(1, Math.round(h * scale))
  const img = new Image()
  img.src = await dataUrl(new Blob([contents], { type: 'image/svg+xml' }))
  await img.decode()
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
  const blob = await canvasBlob(canvas)
  return exportAs(name, new Uint8Array(await blob.arrayBuffer()))
}
