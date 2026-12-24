import { exportToBlob, exportToSvg, getNonDeletedElements, loadFromBlob, serializeAsJSON } from '@excalidraw/excalidraw'
import type { BinaryFiles, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { exportAs, readText } from '../../packages/sdk/desk'
import { canvasBlob, importImage, pictureFile, unpackImage } from '../../packages/sdk/images'
import { newBoard, readBoard } from './scene'

async function storePicture(url: string) {
  if (!url.startsWith('data:image/svg+xml')) return (await importImage(pictureFile(url))).src
  // Rasterize in an image context. Only WebP bytes enter the local media store.
  const image = new Image()
  image.src = url
  await image.decode()
  const canvas = document.createElement('canvas')
  const scale = Math.min(2, 2560 / Math.max(image.width, image.height))
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  const blob = await canvasBlob(canvas, 'image/webp', .91)
  return window.awh.builtin('image', new Uint8Array(await blob.arrayBuffer()))
}

export async function saveImages(elements: ReturnType<typeof getNonDeletedElements>, files: BinaryFiles,
  cache: Map<string, Promise<string>>) {
  const images: Record<string, string> = {}
  for (const e of elements) {
    if (e.type !== 'image') continue
    if (!e.fileId || !files[e.fileId]) throw Error('画布缺少图片文件，请检查原图。')
    const id = e.fileId
    if (!cache.has(id)) {
      cache.set(id, storePicture(files[id].dataURL).catch(error => {
        cache.delete(id)
        throw error
      }))
    }
    images[id] = await cache.get(id)!
  }
  return images
}

export async function importBoardFile(file: File) {
  const text = await readText(file, 96)
  const source = JSON.parse(text)
  if (source?.format === 'awh-board-1') {
    const board = readBoard(text)
    for (const e of board.elements) if (e.kind === 'image' && e.src) e.src = await unpackImage(e.src)
    return board
  }
  if (source?.type !== 'excalidraw' || !Array.isArray(source.elements) || source.elements.length > 10000)
    throw Error('请选择 .excalidraw 或白板 JSON 文件')
  const scene = await loadFromBlob(new Blob([text], { type: 'application/json' }), null, null)
  const elements = getNonDeletedElements(scene.elements)
  const images = await saveImages(elements, scene.files, new Map())
  const board = newBoard(file.name.replace(/\.(excalidraw|json)$/i, '').slice(0, 80))
  board.scene = { elements, images, background: scene.appState.viewBackgroundColor }
  return board
}

export async function exportBoard(api: ExcalidrawImperativeAPI, name: string, format: 'png' | 'svg' | 'json' | 'excalidraw') {
  const elements = api.getSceneElements()
  const files = api.getFiles()
  const appState = { ...api.getAppState(), exportBackground: true, exportWithDarkMode: false }
  const file = name + '.' + format
  if (format === 'json' || format === 'excalidraw')
    return exportAs(file, serializeAsJSON(elements, appState, files, 'local'))
  if (!elements.length) throw Error('画布为空')
  if (format === 'svg') {
    const svg = await exportToSvg({ elements, appState, files, skipInliningFonts: true })
    return exportAs(file, new XMLSerializer().serializeToString(svg))
  }
  const blob = await exportToBlob({ elements, appState, files, getDimensions(width: number, height: number) {
    const scale = Math.min(2, 6144 / Math.max(width, height))
    return { width: Math.ceil(width * scale), height: Math.ceil(height * scale), scale }
  } })
  return exportAs(file, new Uint8Array(await blob.arrayBuffer()))
}
