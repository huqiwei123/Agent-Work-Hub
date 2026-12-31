import { isNoteImage } from '../../packages/shared/creative'
import { pictureFile, unpackImage } from '../../packages/sdk/images'
import hills from './hills.webp?no-inline'
import lake from './lake.webp?no-inline'
import sunset from './sunset.webp?no-inline'
import ink from './covers/ink.webp?no-inline'
import bloom from './covers/bloom.webp?no-inline'
import nap from './covers/nap.webp?no-inline'
import midnight from './covers/midnight.webp?no-inline'
import whale from './covers/whale.webp?no-inline'
import orbit from './covers/orbit.webp?no-inline'
import tide from './covers/tide.webp?no-inline'
import silk from './covers/silk.webp?no-inline'
import forms from './covers/forms.webp?no-inline'
import aurora from './covers/aurora.webp?no-inline'
import terraces from './covers/terraces.webp?no-inline'
import tram from './covers/tram.webp?no-inline'
import otter from './covers/otter.webp?no-inline'
import capybara from './covers/capybara.webp?no-inline'
import bunnies from './covers/bunnies.webp?no-inline'
import observatory from './covers/observatory.webp?no-inline'
import photon from './covers/photon.webp?no-inline'
import skyport from './covers/skyport.webp?no-inline'

export const covers = {
  hills, lake, sunset, ink, bloom, nap, midnight, whale, orbit, tide, silk, forms,
  aurora, terraces, tram, otter, capybara, bunnies, observatory, photon, skyport,
}
export const names = {
  hills: '山野', lake: '晴湖', sunset: '晚霞', ink: '墨江', bloom: '花信', nap: '猫的午后',
  midnight: '午夜街角', whale: '蓝鲸', orbit: '星环', tide: '黑沙海岸', silk: '流光', forms: '构成',
  aurora: '极夜微光', terraces: '云上梯田', tram: '海岸列车', otter: '海獭与贝壳', capybara: '柚子温泉', bunnies: '草莓野餐',
  observatory: '太空花园', photon: '光子晶核', skyport: '云端之城',
}
export function cover(key?: string) {
  if (isNoteImage(key)) return key
  if (key && /^data:image\/(?:webp|jpeg|png|gif);base64,/.test(key)) return key
  return covers[key as keyof typeof covers]
}

// Reproduce the header's object-fit: cover at its unscrolled position.
export function extendCover(button: HTMLButtonElement, canvas: HTMLCanvasElement, scroll: HTMLElement) {
  const image = button.querySelector('img')!
  function paint() {
    if (!image.naturalWidth) return
    const frame = button.getBoundingClientRect()
    const area = canvas.getBoundingClientRect()
    const scale = Math.max(frame.width / image.naturalWidth, frame.height / image.naturalHeight) * devicePixelRatio
    const width = Math.round(image.naturalWidth * scale)
    const height = Math.round(image.naturalHeight * scale)
    const focus = parseFloat(getComputedStyle(image).getPropertyValue('--focus') || '50%') / 100
    const x = frame.left - area.left
    const y = frame.top - area.top + scroll.scrollTop
    const crop = (height / devicePixelRatio - frame.height) * focus
    const left = Math.round((x + frame.width / 2) * devicePixelRatio - width / 2)
    const top = Math.round((y - crop) * devicePixelRatio)
    image.style.left = x + 'px'
    image.style.top = y + 'px'
    image.style.width = frame.width + 'px'
    image.style.setProperty('--reflection-offset', 2 * crop + 'px')
    canvas.style.setProperty('--gutter', Math.max(0, left / devicePixelRatio) + 'px')
    canvas.width = Math.round(area.width * devicePixelRatio)
    canvas.height = Math.round(area.height * devicePixelRatio)
    const ctx = canvas.getContext('2d')!
    // Reveal the cropped parts first, then reflect only beyond the source edges.
    for (const x of [-1, 0, 1]) {
      for (const y of [-1, 0, 1]) {
        ctx.setTransform(x ? -1 : 1, 0, 0, y ? -1 : 1,
          left + (x === 1 ? 2 * width : 0), top + (y === 1 ? 2 * height : 0))
        ctx.drawImage(image, 0, 0, width, height)
      }
    }
  }
  const observer = new ResizeObserver(paint)
  observer.observe(canvas)
  observer.observe(button)
  image.addEventListener('load', paint)
  return () => {
    observer.disconnect()
    image.removeEventListener('load', paint)
    image.removeAttribute('style')
  }
}

// Store only the resized local image, without its file path or camera metadata.
export async function readPhoto(file: File | HTMLImageElement) {
  const picture = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 1280 / Math.max(picture.width, picture.height))
  canvas.width = Math.max(1, Math.round(picture.width * scale))
  canvas.height = Math.max(1, Math.round(picture.height * scale))
  canvas.getContext('2d')!.drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  return canvas.toDataURL('image/webp', 0.78)
}

// Private notes keep the bytes inside their encrypted snapshot. Only the built-in
// notebook can use its own media store, separate from whiteboard previews.
export async function storePhoto(source: File | string, inline: boolean) {
  // Never round-trip a generated GIF through a single-frame canvas.
  if (typeof source === 'string' && source.startsWith('data:image/gif;base64,')) {
    if (inline) return source
    return window.awh.builtin('image', new Uint8Array(await pictureFile(source).arrayBuffer()))
  }
  const webp = typeof source === 'string' && source.startsWith('data:image/webp;base64,') && source.length <= 8 * 1024 * 1024
    ? source : await readPhoto(typeof source === 'string' ? pictureFile(source) : source)
  return inline ? webp : unpackImage(webp)
}

export async function noteImage(key: string, format: 'jpeg' | 'png' = 'jpeg') {
  const src = cover(key)
  if (!src) throw Error('笔记图片不可用')
  const image = new Image()
  image.src = src
  await image.decode()
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 1280 / Math.max(image.width, image.height))
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))
  const ctx = canvas.getContext('2d')!
  if (format === 'jpeg') {
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/' + format, 0.86)
}
