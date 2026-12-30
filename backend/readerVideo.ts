import { Readable } from 'node:stream'
import { connectSource, sourceUrl } from './publicSource.ts'

const formats = new Set(['video/mp4', 'video/webm', 'video/ogg'])
const fail = (status: number) => new Response(null, { status })

// Chromium retries with a new byte range on seek. Stream with backpressure,
// never send the upstream response headers, redirects or cookies to the view.
export async function readerVideo(req: Request, lifetime: AbortSignal): Promise<Response> {
  if (req.method !== 'GET') return fail(405)
  const query = new URL(req.url).searchParams
  const range = req.headers.get('range') ?? ''
  const requested = /^bytes=(\d{1,16})-(\d{0,16})$/.exec(range)
  if (range && (!requested || (requested[2] && +requested[2] < +requested[1]))) return fail(416)
  const article = query.get('article') || ''
  const controller = new AbortController()
  const signal = AbortSignal.any([req.signal, lifetime, controller.signal])
  const timer = setTimeout(() => controller.abort(), 30000)
  try {
    let url = sourceUrl(query.get('url') || '')
    for (let hop = 0; hop <= 4; hop++) {
      const stream = await connectSource(url, signal, 'video', async () => true, article, range)
      const status = stream.statusCode ?? 0
      const headers = stream.headers
      if ([301, 302, 303, 307, 308].includes(status) && headers.location) {
        stream.destroy()
        url = sourceUrl(new URL(headers.location, url).href)
        continue
      }
      const mime = headers['content-type']?.split(';')[0].trim().toLowerCase() || ''
      const span = headers['content-range'] ?? ''
      const part = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(span)
      const length = headers['content-length']
      if (!formats.has(mime) || (status !== 200 && status !== 206) ||
          (status === 206 && (!part || !requested || +requested[1] !== +part[1] ||
            (requested[2] && +part[2] > +requested[2]) ||
            +part[2] < +part[1] || +part[2] >= +part[3] || (length && +length !== +part[2] - +part[1] + 1)))) {
        stream.destroy()
        return fail(status === 416 ? 416 : 502)
      }
      const outgoing = new Headers({
        'Content-Type': mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
      })
      if (length) outgoing.set('Content-Length', length)
      if (status === 206 || headers['accept-ranges'] === 'bytes') outgoing.set('Accept-Ranges', 'bytes')
      if (status === 206) outgoing.set('Content-Range', span)
      stream.setTimeout(30000, () => stream.destroy())
      const body = Readable.toWeb(stream, {
        strategy: { highWaterMark: 256 * 1024, size: chunk => chunk.byteLength },
      })
      return new Response(body as ReadableStream<Uint8Array>, { status, headers: outgoing })
    }
    return fail(502)
  } catch {
    return fail(signal.aborted ? 408 : 502)
  } finally {
    clearTimeout(timer)
  }
}
