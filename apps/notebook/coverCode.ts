const svgNamespace = 'http://www.w3.org/2000/svg'
const shapes = new Set(['g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polygon', 'polyline',
  'defs', 'linearGradient', 'radialGradient', 'stop'])
const attributes = new Set([
  'x', 'y', 'width', 'height', 'x1', 'x2', 'y1', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'fx', 'fy',
  'points', 'd', 'transform', 'opacity', 'fill-opacity', 'fill-rule', 'stroke-opacity', 'stroke-width',
  'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-miterlimit',
  'id', 'offset', 'gradientUnits', 'gradientTransform', 'spreadMethod', 'stop-opacity', 'shape-rendering',
])
const paint = /^(?:#[\da-f]{3,8}|[a-z]+|(?:rgb|hsl)a?\([\d.,% /+-]+\)|url\(#[\w.-]+\))$/i
const invalid = '模型返回的绘图代码不完整或无法绘制，请重试或降低画面丰富度。'
const unsupported = '绘图代码含有不支持的内容，请重新生成。'

// Only copy static geometry into a new, detached SVG. Never mount or load the model's markup.
function illustration(result: unknown) {
  if (typeof result !== 'string' || result.length > 96000) throw Error(invalid)
  const start = result.search(/<svg\b/)
  const end = result.indexOf('</svg>', start)
  if (start < 0 || end < 0) throw Error(invalid)
  const source = result.slice(start, end + 6)
  if (/<!(?!--)|<\?/.test(source)) throw Error(invalid)
  const root = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement
  if (root.localName !== 'svg' || root.querySelector('parsererror')) throw Error(invalid)

  let count = 0
  function copy(node: Element, depth: number): SVGElement {
    if (++count > 512 || depth > 20 || (depth && !shapes.has(node.localName))) throw Error(unsupported)
    const safe = document.createElementNS(svgNamespace, node.localName)
    for (const { name, value } of node.attributes) {
      if (/^on|^(?:xlink:)?href$/i.test(name)) throw Error(unsupported)
      if (name === 'fill' || name === 'stroke' || name === 'stop-color' || name === 'color') {
        if (!paint.test(value.trim())) throw Error(unsupported)
      } else if (!attributes.has(name)) continue
      safe.setAttribute(name, value)
    }
    for (const child of node.children) {
      if (child.localName !== 'title' && child.localName !== 'desc') safe.append(copy(child, depth + 1))
    }
    return safe
  }
  const svg = copy(root, 0)
  const box = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number) ??
    [0, 0, parseFloat(root.getAttribute('width') || '1600'), parseFloat(root.getAttribute('height') || '600')]
  if (box.length !== 4 || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0) throw Error(invalid)
  svg.setAttribute('viewBox', box.join(' '))
  svg.setAttribute('width', '1600')
  svg.setAttribute('height', '600')
  svg.setAttribute('preserveAspectRatio', 'xMidYMid slice')
  return new XMLSerializer().serializeToString(svg)
}

export async function renderCoverCode(result: unknown, background: string) {
  const image = new Image()
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(illustration(result))
  try {
    await image.decode()
  } catch {
    throw Error(invalid)
  }
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = background
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image, 0, 0)
  // Empty paths or a background alone are not useful previews.
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
  const colors = new Uint32Array(pixels.buffer)
  if (!colors.some(color => color !== colors[0])) throw Error(invalid)
  return canvas.toDataURL('image/webp', 0.94)
}
