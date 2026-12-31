import { GIFEncoder, applyPalette, quantize } from 'gifenc'
import { dataUrl } from '../../packages/sdk/images'

const invalidSheet = '模型未画出完整的九帧连续动作，请简化动作后重新生成。'

// Some models return a flat matte instead of alpha. Flood from the outside
// only, so that matching colours enclosed by the sticker outline survive.
function clearMatte({ data, width, height }: ImageData) {
  const last = width * height - 1
  const corners = [0, width - 1, last - width + 1, last]
  const [r, g, b, a] = data
  if (a < 240) return
  const tolerance = r > 180 && g < 80 && b > 180 ? 95 : 22
  function matches(i: number) {
    return Math.abs(data[i] - r) <= tolerance && Math.abs(data[i + 1] - g) <= tolerance &&
      Math.abs(data[i + 2] - b) <= tolerance
  }
  if (!corners.every(pixel => matches(pixel * 4))) return
  const queue = new Uint32Array(width * height)
  let end = 0
  function visit(pixel: number) {
    const i = pixel * 4
    if (!data[i + 3] || !matches(i)) return
    data[i + 3] = 0
    queue[end++] = pixel
  }
  corners.forEach(visit)
  for (let i = 0; i < end; i++) {
    const pixel = queue[i]
    if (pixel % width) visit(pixel - 1)
    if ((pixel + 1) % width) visit(pixel + 1)
    if (pixel >= width) visit(pixel - width)
    if (pixel + width <= last) visit(pixel + width)
  }
}

// A single palette prevents colour flicker. Index zero is always transparent,
// including the background restored by disposal method 2 between frames.
function encodeSheet(sheet: ImageData) {
  const { width, height, data } = sheet
  const w = width / 3, h = height / 3
  const palette = quantize(data, 255, { format: 'rgb444' })
  const indexed = applyPalette(data, palette, 'rgb444')
  palette.unshift([0, 0, 0])
  const gif = GIFEncoder()
  let first: Uint8Array | undefined
  let changed = false
  for (let n = 0; n < 9; n++) {
    const start = (n % 3) * w + Math.floor(n / 3) * h * width
    const frame = new Uint8Array(w * h)
    let ink = 0, edge = 0
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const pixel = start + y * width + x
        if (data[4 * pixel + 3] < 128) continue
        frame[y * w + x] = indexed[pixel] + 1
        ink++
        if (!x || !y || x === w - 1 || y === h - 1) edge++
      }
    }
    // Refuse single drawings sliced into pieces or missing cells.
    if (ink < w * h * .015 || edge > (w + h) * .12) throw Error(invalidSheet)
    first ??= frame
    if (!changed) changed = frame.some((value, i) => value !== first![i])
    gif.writeFrame(frame, w, h, {
      palette: n === 0 ? palette : undefined, delay: 130, repeat: 0,
      transparent: true, transparentIndex: 0, dispose: 2,
    })
  }
  if (!changed) throw Error(invalidSheet)
  gif.finish()
  return new Blob([gif.bytes()], { type: 'image/gif' })
}

export async function stickerPreview(source: string, animated: boolean) {
  const image = new Image()
  image.src = source
  await image.decode()
  const w = image.naturalWidth, h = image.naturalHeight
  if (animated && (Math.min(w, h) < 144 || Math.abs(w - h) > .15 * Math.max(w, h))) throw Error(invalidSheet)
  const scale = Math.min(1, (animated ? 960 : 768) / Math.max(w, h))
  const grid = animated ? 3 : 1
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * scale / grid)) * grid
  canvas.height = Math.max(1, Math.round(h * scale / grid)) * grid
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
  clearMatte(pixels)
  if (animated) return dataUrl(encodeSheet(pixels))
  if (!pixels.data.some((value, i) => i % 4 === 3 && value >= 128))
    throw Error('模型返回了空白贴图，请重新生成。')
  ctx.putImageData(pixels, 0, 0)
  return canvas.toDataURL('image/webp', .95)
}
