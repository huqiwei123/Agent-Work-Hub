export type Position = { version: string; time: number }
export type PlayerData = { positions: Position[] }
export const speeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3]

export function clock(seconds: number) {
  const s = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  const two = (n: number) => String(n).padStart(2, '0')
  return (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + two(Math.floor(s / 60) % 60) + ':' + two(s % 60)
}

export function fileSize(bytes: number) {
  if (bytes < 1024 ** 2) return Math.ceil(bytes / 1024) + ' KiB'
  if (bytes < 1024 ** 3) return (bytes / 1024 ** 2).toFixed(1) + ' MiB'
  return (bytes / 1024 ** 3).toFixed(2) + ' GiB'
}

export function resumable(time: number, duration: number) {
  return Number.isFinite(time) && Number.isFinite(duration) && time >= 2 && duration - time > Math.min(5, duration * .05)
}

// Retain only opaque file versions, never local paths, names, URLs or subtitle content.
export function remember(data: PlayerData, version: string, time: number, duration: number) {
  const positions = data.positions.filter(item => item.version !== version)
  if (resumable(time, duration)) positions.unshift({ version, time })
  else if (positions.length === data.positions.length) return
  data.positions = positions.slice(0, 100)
}
