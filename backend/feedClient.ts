import {
  cdn,
  type Media,
  type PublicVideos,
  official,
  profileImage,
  publicHosts,
  timeline,
  username,
  validId,
  xAuthor,
  type Post,
  type FeedSource,
} from '../packages/shared/feed.ts'

export type Connection = { kind: FeedSource; url: string; key: string }
export function connection(kind: FeedSource, url: string, key: string): Connection {
  if (!['rss', 'official', 'custom'].includes(kind)) throw Error('不支持的数据源')
  const address = kind === 'official' ? official : url.trim()
  if (!URL.canParse(address) || address.length > 4096) throw Error('请检查服务地址')
  const parsed = new URL(address)
  if (
    parsed.username ||
    parsed.password ||
    parsed.hash ||
    (parsed.protocol !== 'https:' &&
      !(
        parsed.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(parsed.hostname)
      ))
  )
    throw Error('请使用 HTTPS 或本机回环地址')
  if (kind === 'rss') return { kind, url: parsed.href, key: '' }
  if (parsed.search || !key.trim() || key.length > 4096 || /[\r\n]/.test(key))
    throw Error('请检查 API 根地址与密钥')
  return { kind, url: parsed.href.replace(/\/+$/, ''), key: key.trim() }
}
class RequestFailure extends Error {
  status: number
  retryAt: number
  constructor(message: string, status = 0, retryAt = 0) {
    super(message)
    this.status = status
    this.retryAt = retryAt
  }
}

// Electron serializes thrown errors as strings. Keep the status and deadline for sync requests.
export function syncFailure(error: unknown) {
  if (!(error instanceof RequestFailure)) throw error
  const { status, message, retryAt } = error
  return { feedError: { status, message, retryAt } }
}

function retryDeadline(headers: Headers) {
  const value = headers.get('retry-after')?.trim()
  const now = Date.now()
  const time = value && /^\d+$/.test(value) ? now + Number(value) * 1000 : Date.parse(value || '')
  if (time > now && time <= 8.64e15) return time
  const reset = Number(headers.get('x-rate-limit-reset')) * 1000
  return reset > now && reset <= 8.64e15 ? reset : 0
}

export async function download(
  url: string,
  signal: AbortSignal,
  key?: string,
  form?: URLSearchParams
) {
  let response: Response
  try {
    response = await fetch(url, {
      method: form ? 'POST' : 'GET',
      body: form,
      headers: key ? { Authorization: 'Bearer ' + key } : form ? {} : { 'User-Agent': 'AgentWorkHub/2.0 (RSS Reader)' },
      signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]),
      redirect: 'error',
    })
  } catch {
    throw new RequestFailure('无法连接数据源，请检查网络和服务地址')
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    const { status, headers } = response
    const reason = [401, 403].includes(status) ? '授权失效或权限不足，请检查连接'
      : status === 429 ? '请求过于频繁，已限流'
      : status === 402 ? '数据源额度不足，请检查用量'
      : status === 404 ? '未找到博主或订阅地址'
      : status >= 500 ? '服务暂时不可用' : '数据源返回错误'
    throw new RequestFailure(reason + '（HTTP ' + status + '）', status, retryDeadline(headers))
  }
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length
    if (size > 4 * 1024 * 1024) throw Error('数据源响应过大')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}
export function publicTimeline(host: string, name: string, signal: AbortSignal) {
  if (!publicHosts.includes(host) || typeof name !== 'string') throw Error('无效的公开订阅源')
  return download(
    'https://' + host + '/' + username(name) + '/rss',
    AbortSignal.any([signal, AbortSignal.timeout(8000)])
  )
}
// The RSS mirrors only provide cover images for X videos. Never forward a subscription URL or key.
export async function publicVideos(id: string, signal: AbortSignal): Promise<PublicVideos> {
  if (!validId(id)) throw Error('无效的推文标识')
  const raw = await download('https://api.fxtwitter.com/status/' + id,
    AbortSignal.any([signal, AbortSignal.timeout(8000)]))
  const { tweet } = JSON.parse(raw)
  if (tweet?.id !== id || tweet.possibly_sensitive !== false || tweet.author?.protected !== false)
    throw Error('无法读取公开视频')
  const media: Media[] = []
  for (const item of tweet.media?.videos?.slice(0, 4) || []) {
    const image = cdn(item.thumbnail_url)
    const video = cdn(item.url, true)
    if (image && video && /\.mp4(?:\?|$)/i.test(video)) media.push({ image, video })
  }
  return {
    media,
    avatar: profileImage(tweet.author.avatar_url),
    verified: tweet.author.verification?.verified === true,
    time: Date.parse(tweet.created_at) || 0,
  }
}
const fields = 'name,username,description,profile_image_url,verified,protected'
export async function query(
  c: Connection,
  path: string,
  params: Record<string, string>,
  signal: AbortSignal
) {
  const raw = await download(c.url + path + '?' + new URLSearchParams(params), signal, c.key)
  try {
    return JSON.parse(raw)
  } catch {
    throw new RequestFailure('数据源未返回 X API v2 格式')
  }
}
export async function findAuthor(c: Connection, name: string, signal: AbortSignal) {
  const res = await query(
    c,
    '/users/by/username/' + username(name),
    { 'user.fields': fields },
    signal
  )
  if (res.data?.protected) throw Error('仅支持公开账号')
  return xAuthor(res.data)
}
export async function readPosts(
  c: Connection,
  id: string,
  since: string | undefined,
  signal: AbortSignal
) {
  if (!validId(id) || (since !== undefined && !validId(since))) throw Error('无效的博主或推文标识')
  const posts: Post[] = []
  let avatar: string | undefined
  const params: Record<string, string> = {
    'tweet.fields':
      'created_at,author_id,attachments,entities,referenced_tweets,public_metrics,note_tweet,possibly_sensitive',
    expansions: 'author_id,attachments.media_keys,referenced_tweets.id,referenced_tweets.id.author_id,referenced_tweets.id.attachments.media_keys',
    'user.fields': fields,
    'media.fields': 'type,url,preview_image_url,variants',
    max_results: since ? '100' : '20',
  }
  if (since) params.since_id = since
  for (let page = 0; page < 32; page++) {
    const res = await query(c, '/users/' + id + '/tweets', params, signal)
    posts.push(...timeline(res, id))
    const author = res.includes?.users?.find((user: { id: string }) => user.id === id)
    avatar ??= profileImage(author?.profile_image_url)
    const next = res.meta?.next_token
    if (!since || !next) return { posts, avatar }
    if (typeof next !== 'string' || next === params.pagination_token) break
    params.pagination_token = next
  }
  throw Error('数据源分页不完整，请稍后重试')
}
export async function following(key: string, signal: AbortSignal) {
  const c = connection('official', '', key)
  const me = xAuthor((await query(c, '/users/me', { 'user.fields': fields }, signal)).data)
  const users = []
  let pages = 0
  const params: Record<string, string> = { 'user.fields': fields, max_results: '1000' }
  do {
    pages++
    const result = await query(c, '/users/' + me.id + '/following', params, signal)
    if (!Array.isArray(result.data) && result.meta?.result_count !== 0) throw Error('读取关注失败')
    for (const user of result.data ?? []) if (!user.protected) users.push(xAuthor(user))
    if (!result.meta?.next_token) return { me, users }
    if (params.pagination_token === result.meta.next_token) break
    params.pagination_token = result.meta.next_token
  } while (users.length < 10000 && pages < 100)
  throw Error('关注列表过大或分页异常，请手动订阅')
}
