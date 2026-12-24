import hills from './hills.webp'
import lake from './lake.webp'
import sunset from './sunset.webp'
import ink from './covers/ink.webp'
import bloom from './covers/bloom.webp'
import nap from './covers/nap.webp'
import midnight from './covers/midnight.webp'
import whale from './covers/whale.webp'
import orbit from './covers/orbit.webp'
import tide from './covers/tide.webp'
import silk from './covers/silk.webp'
import forms from './covers/forms.webp'

export const covers = { hills, lake, sunset, ink, bloom, nap, midnight, whale, orbit, tide, silk, forms }
export const names = {
  hills: '山野', lake: '晴湖', sunset: '晚霞', ink: '墨江', bloom: '花信', nap: '猫的午后',
  midnight: '午夜街角', whale: '蓝鲸', orbit: '星环', tide: '黑沙海岸', silk: '流光', forms: '构成',
}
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
