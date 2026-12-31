export type Cue = { start: number; end: number; text: string }
export const subtitleFile = /\.(srt|vtt)$/i

function timestamp(input: string) {
  const m = input.match(/^(?:(\d+):)?([0-5]\d):([0-5]\d)[.,](\d{1,3})$/)
  if (!m) return NaN
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number('0.' + m[4])
}

export function parseSubtitles(input: string) {
  const cues: Cue[] = []
  for (const block of input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/)) {
    const lines = block.trim().split('\n')
    const i = lines[0].includes('-->') ? 0 : 1
    const timing = lines[i]?.match(/^\s*(\S+)\s*-->\s*(\S+)/)
    if (!timing) continue
    const start = timestamp(timing[1]), end = timestamp(timing[2])
    const text = lines.slice(i + 1).join('\n').replace(/<\/?[^>\n]{1,256}>/g, '').trim()
    if (Number.isFinite(start) && Number.isFinite(end) && start < end && text)
      cues.push({ start, end, text })
    if (cues.length > 30000) throw Error('字幕条目过多，请拆分后载入')
  }
  if (!cues.length) throw Error('未找到有效的 SRT 或 WebVTT 字幕')
  return cues
}

export async function readSubtitles(file: File) {
  if (!subtitleFile.test(file.name) || file.size > 4 * 1024 ** 2) throw Error('请选择 4 MiB 以内的 SRT 或 VTT 字幕')
  const bytes = await file.arrayBuffer()
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    text = new TextDecoder('gb18030').decode(bytes)
  }
  return parseSubtitles(text)
}
