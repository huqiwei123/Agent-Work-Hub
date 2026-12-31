// File Center playback is independent of the smaller video.import allowlist.
const formats = new Map([
  ['mp4', 'video/mp4'], ['m4v', 'video/mp4'], ['mov', 'video/quicktime'],
  ['webm', 'video/webm'], ['mkv', 'video/matroska'], ['3gp', 'video/3gpp'],
])

export const videoAccept = [...formats.keys()].map(ext => '.' + ext).join(',')

export function videoMime(name: string) {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? formats.get(name.slice(dot + 1).toLowerCase()) : undefined
}

export type VideoItem = { name: string; size: number }
export type VideoQueue = { key: string; index: number; files: VideoItem[] }
export type VideoSelection = { key: string; index: number }
export type VideoSource = { url: string; version: string; name: string }
