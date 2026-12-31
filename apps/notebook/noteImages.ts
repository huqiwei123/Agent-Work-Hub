import { isNoteImage } from '../../packages/shared/creative.ts'
import { inlineImage } from '../../packages/sdk/images.ts'

// Keep original bytes (including every GIF frame) when a copy must stand alone.
export async function embedNoteImages<T>(data: T) {
  const images = new Map<string, string>()
  const raw = JSON.stringify(data, (key, value) => {
    if ((key === 'cover' || key === 'src') && isNoteImage(value)) images.set(value, '')
    return value
  })
  if (!images.size) return data
  for (const src of images.keys()) images.set(src, await inlineImage(src))
  return JSON.parse(raw, (key, value) =>
    key === 'cover' || key === 'src' ? images.get(value) ?? value : value) as T
}
