import { lstat, open } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { mediaKey } from '../packages/shared/creative.ts'

export const videoChunkSize = 1024 * 1024
export const videoTypes = new Map([
  ['mp4', 'video/mp4'], ['m4v', 'video/mp4'], ['mov', 'video/quicktime'], ['webm', 'video/webm'],
])
export const videoTable = `CREATE TABLE IF NOT EXISTS videos (
  id TEXT, part INTEGER, mime TEXT, size INTEGER, bytes BLOB NOT NULL, PRIMARY KEY (id, part)
) WITHOUT ROWID`
export type VideoChunk = { mime: string; size: number; bytes: Uint8Array }

export function videoIds(content: string) {
  return new Set(Array.from(content.matchAll(/awh:\/\/app\/video\/([a-f0-9-]{36})/g), m => m[1]).filter(id => mediaKey.test(id)))
}

export function cleanVideos(db: DatabaseSync, content: string) {
  const used = videoIds(content)
  const remove = db.prepare('DELETE FROM videos WHERE id=?')
  for (const row of db.prepare('SELECT id FROM videos WHERE part=0').all())
    if (!used.has(String(row.id))) remove.run(row.id)
}

export function validVideo(mime: string, bytes: Uint8Array) {
  const header = Buffer.from(bytes.subarray(0, 12))
  if (mime === 'video/webm') return header.toString('hex', 0, 4) === '1a45dfa3'
  return (mime === 'video/mp4' || mime === 'video/quicktime') && header.toString('ascii', 4, 8) === 'ftyp'
}

// Only the host file chooser supplies a path. Keep video bytes outside the JSON snapshot.
export async function importVideo(db: DatabaseSync, path: string, active: () => boolean) {
  try {
    const mime = videoTypes.get(extname(path).slice(1).toLowerCase())
    if (!mime || !(await lstat(path)).isFile()) throw Error()
    const file = await open(path, 'r')
    try {
      const { size } = await file.stat()
      if (!size) throw Error()
      const id = crypto.randomUUID()
      db.exec(videoTable + '; BEGIN')
      const insert = db.prepare('INSERT INTO videos VALUES (?, ?, ?, ?, ?)')
      const buffer = Buffer.allocUnsafe(videoChunkSize)
      for (let pos = 0; pos < size; pos += videoChunkSize) {
        const bytes = buffer.subarray(0, Math.min(videoChunkSize, size - pos))
        const { bytesRead } = await file.read(bytes)
        if (!active() || bytesRead !== bytes.length || (!pos && !validVideo(mime, bytes))) throw Error()
        insert.run(id, pos / videoChunkSize, mime, size, bytes)
      }
      db.exec('COMMIT')
      return { url: 'awh://app/video/' + id, name: basename(path), size }
    } finally {
      await file.close()
    }
  } catch {
    throw Error('视频导入失败，请检查视频格式和磁盘空间')
  } finally {
    db.close()
  }
}

export async function videoResponse(req: Request, read: (part: number) => Promise<VideoChunk | undefined>) {
  const range = req.headers.get('Range')
  const match = range?.match(/^bytes=(\d+)-(\d*)$/)
  const start = match ? Number(match[1]) : 0
  let chunk = await read(Math.floor(start / videoChunkSize))
  if (!chunk) return new Response(null, { status: range ? 416 : 404 })
  const { size, mime } = chunk
  const end = Math.min(size - 1, match?.[2] ? Number(match[2]) : size - 1)
  if ((range && !match) || start > end)
    return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } })
  const headers = new Headers({
    'Accept-Ranges': 'bytes', 'Content-Type': mime, 'Content-Length': String(end - start + 1),
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  })
  if (range) headers.set('Content-Range', `bytes ${start}-${end}/${size}`)
  let pos = start
  const body = new ReadableStream({
    async pull(controller) {
      chunk ??= await read(Math.floor(pos / videoChunkSize))
      if (!chunk) throw Error('视频不可用')
      const from = pos % videoChunkSize
      const bytes = chunk.bytes.subarray(from, from + end - pos + 1)
      if (!bytes.length) throw Error('视频数据不完整')
      controller.enqueue(bytes)
      pos += bytes.length
      chunk = undefined
      if (pos > end) controller.close()
    },
  })
  return new Response(body, { headers, status: range ? 206 : 200 })
}
