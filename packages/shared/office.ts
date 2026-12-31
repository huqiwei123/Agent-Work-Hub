import { videoMime } from './video.ts'

export type OfficeApp = 'word' | 'excel'
export const officeFormats = {
  word: /\.(docx?|txt)$/i,
  excel: /\.(xlsx|csv|tsv)$/i,
}

export const fileTools = ['xmind', 'whiteboard', 'devtools', 'image-editor'] as const
export const pictureFile = /\.(png|jpe?g|webp|gif|avif|bmp|svg)$/i
export type FileTool = typeof fileTools[number]
export function isFileTool(id: string): id is FileTool {
  return fileTools.some(app => app === id)
}

const textType = /\.(md|markdown|txt|csv|tsv|json|jsonl|log|xml|html|css|scss|js|jsx|ts|tsx|vue|mjs|cjs|py|rb|go|rs|java|cs|c|cpp|h|swift|sql|sh|toml|ya?ml|ini|env|tex|rst|srt|vtt|diff|kt|php|bat|ps1)$/i
export function supportsReference(name: string) {
  return /^\.env(\..+)?$/i.test(name) || (name.lastIndexOf('.') > 0 &&
    (textType.test(name) || /\.(pdf|docx|xlsx|pptx|png|jpe?g|webp)$/i.test(name)))
}

export function devTool(name: string) {
  if (/\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(name)) return 'image'
  if (/\.(md|markdown)$/i.test(name)) return 'markdown'
  if (/\.ya?ml$/i.test(name)) return 'yaml'
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  if (ext === 'json' || ext === 'toml' || ext === 'xml' || ext === 'sql' || ext === 'html') return ext
  if (textType.test(name) && !/\.(env|txt|csv|tsv)$/i.test(name)) return 'count'
}

export function documentApp(name: string) {
  if (name.lastIndexOf('.') <= 0) return
  if (officeFormats.word.test(name)) return 'word'
  if (officeFormats.excel.test(name)) return 'excel'
  if (/\.pdf$/i.test(name)) return 'pdf'
  if (/\.xmind$/i.test(name)) return 'xmind'
  if (/\.excalidraw$/i.test(name)) return 'whiteboard'
  if (pictureFile.test(name)) return 'image-editor'
  if (videoMime(name)) return 'video-player'
  if (devTool(name)) return 'devtools'
}

export function checkSize(bytes: number) {
  if (!bytes || bytes > 32 * 1024 ** 2) throw Error('文件为空或超过 32 MiB')
}
