import { isNoteImage, mediaPrefix, mediaKey } from '../shared/creative.ts'

export const imageTypes = 'image/png,image/jpeg,image/webp,image/gif,image/avif'
export async function importImage(file: File) {
  if (file.size > 25 * 1024 * 1024 || !imageTypes.split(',').includes(file.type))
    throw Error('请选择 25 MB 以内的 PNG、JPEG、WebP、GIF 或 AVIF 图片')
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 2560 / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await canvasBlob(canvas, 'image/webp', .91)
    const src = await window.awh.builtin('image', new Uint8Array(await blob.arrayBuffer()))
    return { src, w: canvas.width, h: canvas.height }
  } finally {
    bitmap.close()
  }
}
function fromBase64(encoded: string) {
  const binary = atob(encoded)
  const bytes = new Uint8Array(binary.length)
  for (let n = 0; n < binary.length; n++) bytes[n] = binary.charCodeAt(n)
  return bytes
}
export function pictureFile(value: string) {
  const [header, data] = value.split(',')
  const type = header.match(/^data:(image\/(?:webp|jpeg|png|gif|avif));base64$/)?.[1]
  if (!type || !data) throw Error('无法识别图片')
  return new File([fromBase64(data)], '图片', { type })
}
export function canvasBlob(canvas: HTMLCanvasElement, type = 'image/png', quality?: number) {
  // Chromium may defer PNG toBlob for seconds in an embedded view. Limit the
  // synchronous path to ordinary exports so a poster-sized image stays async.
  if (type === 'image/png' && canvas.width * canvas.height <= 8_000_000) {
    const encoded = canvas.toDataURL(type).split(',')[1]
    if (!encoded) throw Error('无法生成 PNG 图片')
    return Promise.resolve(new Blob([fromBase64(encoded)], { type }))
  }
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('图片尺寸过大')), type, quality)
  })
}
export function dataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(Error('无法读取图片'))
    reader.readAsDataURL(blob)
  })
}
export async function inlineImage(src: string) {
  if (!isNoteImage(src) && (!src.startsWith(mediaPrefix) || !mediaKey.test(src.slice(mediaPrefix.length)))) throw Error('图片地址无效')
  const result = await fetch(src)
  if (!result.ok) throw Error('未找到原图片')
  return dataUrl(await result.blob())
}
export async function unpackImage(value: string) {
  const prefix = 'data:image/webp;base64,'
  if (!value.startsWith(prefix) || value.length > 9 * 1024 * 1024) throw Error('备份中的图片无效')
  return window.awh.builtin('image', fromBase64(value.slice(prefix.length)))
}
