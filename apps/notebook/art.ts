import hills from './hills.webp'
import lake from './lake.webp'
import sunset from './sunset.webp'

export const covers = { hills, lake, sunset }
export const names = { hills: '山野', lake: '晴湖', sunset: '晚霞' }
export function cover(key?: string) {
  if (key?.startsWith('data:image/webp;base64,')) return key
  return covers[key as keyof typeof covers]
}

// Store only the resized local image, without its file path or camera metadata.
export async function readPhoto(file: File) {
  const picture = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 1280 / Math.max(picture.width, picture.height))
  canvas.width = Math.max(1, Math.round(picture.width * scale))
  canvas.height = Math.max(1, Math.round(picture.height * scale))
  canvas.getContext('2d')!.drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  return canvas.toDataURL('image/webp', 0.78)
}
