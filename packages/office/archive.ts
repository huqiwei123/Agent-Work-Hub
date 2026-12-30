import { unzipSync } from 'fflate'

// Inspect central-directory sizes before handing a ZIP to an Office parser.
export function archive(bytes: Uint8Array, required: string, keep: (path: string) => boolean) {
  let total = 0
  let found = false
  let count = 0
  try {
    const files = unzipSync(bytes, { filter(entry) {
      total += entry.originalSize
      if (++count > 10000 || total > 64 * 1024 ** 2) throw Error()
      if (entry.name === required) found = true
      return keep(entry.name)
    } })
    if (found) return files
  } catch {
    throw Error('无法解压文档，请检查加密状态或解压后大小是否超过 64 MiB。')
  }
  throw Error('文件结构与扩展名不符。')
}
