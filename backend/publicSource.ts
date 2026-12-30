import { lookup } from 'node:dns/promises'
import { get } from 'node:https'
import { isIP } from 'node:net'
import type { IncomingMessage } from 'node:http'
import ip from 'ipaddr.js'
import { appLinkLimit } from '../packages/shared/browser.ts'
import type { Source } from '../packages/shared/creative.ts'

export function webUrl(value: string) {
  if (typeof value !== 'string' || value.length > appLinkLimit || !URL.canParse(value))
    throw Error('请输入完整的网址')
  const url = new URL(value)
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
    throw Error('仅支持不带登录信息的网页地址')
  return url
}

export function sourceUrl(value: string) {
  const url = webUrl(value)
  if (url.protocol !== 'https:' || url.port || isIP(url.hostname) || url.hostname.startsWith('[') ||
      !url.hostname.includes('.') || /(?:^|\.)(localhost|local|internal|home|lan)\.?$/i.test(url.hostname))
    throw Error('请使用公网 HTTPS 域名，不支持 IP 地址和自定义端口')
  return url
}

export function publicAddress(value: string) {
  if (!isIP(value)) return false
  const address = ip.parse(value)
  if (address.range() !== 'unicast') return false
  return address.kind() === 'ipv4' || (address.toByteArray()[0] & 0xe0) === 0x20
}

const rasterTypes = ['image/webp', 'image/avif', 'image/png', 'image/jpeg', 'image/gif']
const pictureTypes = {
  ideas: rasterTypes,
  reader: [...rasterTypes, 'image/svg+xml'],
  icon: [...rasterTypes, 'image/svg+xml', 'image/x-icon', 'image/vnd.microsoft.icon', 'image/ico'],
}
type Picture = false | keyof typeof pictureTypes

// Only the reader may send an origin to the article host or its own CDN.
// Re-evaluate on redirects. Never forward the path, query, credentials or cookies.
function mediaOrigin(target: URL, article?: string) {
  if (!article) return
  let page: URL
  try { page = sourceUrl(article) } catch { return }
  if (target.hostname === page.hostname || target.hostname.endsWith('.' + page.hostname))
    return page.origin + '/'
}

type ApproveProxy = (hostname: string) => Promise<boolean>
export async function connectSource(url: URL, signal: AbortSignal, picture: Picture | 'video', approve?: ApproveProxy,
  article?: string, range?: string) {
  sourceUrl(url.href)
  const referer = picture === 'reader' || picture === 'video' ? mediaOrigin(url, article) : undefined
  const addresses = await lookup(url.hostname, { all: true, order: 'ipv4first' })
  signal.throwIfAborted()
  const target = addresses.find(a => publicAddress(a.address))
  // Some local DNS proxies return a synthetic IPv4 in the benchmarking range.
  // Never use arbitrary private, link-local or loopback addresses, even with approval.
  const proxy = addresses.find(a => /^198\.(18|19)\./.test(a.address))
  const selected = target || (proxy && await approve?.(url.hostname) ? proxy : undefined)
  if (!selected) throw Error('不支持访问非公网地址')
  signal.throwIfAborted()
  return new Promise<IncomingMessage>((resolve, reject) => {
    get(url, {
      agent: false, signal,
      headers: {
        ...(referer && { Referer: referer }),
        ...(range && { Range: range }),
        Accept: picture === 'video' ? 'video/mp4, video/webm, video/ogg' : picture === 'icon' ? 'image/*' : picture ? pictureTypes[picture].join(', ') :
          'application/rss+xml, application/atom+xml, application/feed+json, application/xml, text/xml, application/json, text/html',
        'User-Agent': 'Agent-Work-Hub Reader/1.0',
      },
      family: selected.family,
      lookup: (_host, _options, done) => done(null, selected.address, selected.family),
    }, resolve).on('error', reject)
  })
}

async function download(url: URL, signal: AbortSignal, picture: Picture, approve?: ApproveProxy, article?: string) {
  const response = await connectSource(url, signal, picture, approve, article)
  const status = response.statusCode ?? 0
  if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
    response.destroy()
    return sourceUrl(new URL(response.headers.location, url).href)
  }
  if (status !== 200) {
    response.destroy()
    throw Error('网站返回 ' + status)
  }
  const contentType = response.headers['content-type'] || ''
  const mime = contentType.split(';')[0].trim().toLowerCase()
  if (picture && !pictureTypes[picture].includes(mime)) {
    response.destroy()
    throw Error('不支持此图片类型')
  }
  const parts: Buffer[] = []
  let size = 0
  for await (const chunk of response) {
    size += chunk.length
    if (picture === 'icon' && size > 1024 * 1024) throw Error('网站图标过大')
    if (size > 5 * 1024 * 1024) throw Error('网站响应超过 5 MB')
    parts.push(chunk)
  }
  const bytes = Buffer.concat(parts)
  if (picture) return 'data:' + mime + ';base64,' + bytes.toString('base64')
  const charset = contentType.match(/charset=["']?([\w.-]+)/i)?.[1]
  return { url: url.href, text: new TextDecoder(charset || 'utf-8').decode(bytes) }
}

export async function readSource(value: string, abort: AbortSignal, approve?: ApproveProxy, picture: Picture = false,
  article?: string): Promise<Source | string> {
  let url = sourceUrl(value)
  const signal = AbortSignal.any([abort, AbortSignal.timeout(30000)])
  let retries = 1
  for (let step = 0; step <= 4;) {
    try {
      const result = await download(url, signal, picture, approve, article)
      if (!(result instanceof URL)) return result
      url = result
      step++
    } catch (e) {
      if (signal.aborted) throw Error('连接已取消或超时')
      const { code } = e as NodeJS.ErrnoException
      if (code && ['ECONNRESET', 'EPIPE', 'EAI_AGAIN'].includes(code) && retries-- > 0) continue
      if (code || e instanceof TypeError || e instanceof RangeError) throw Error('无法读取该网站，请检查地址或网络')
      throw e
    }
  }
  throw Error('网页重定向次数过多')
}
