import { safeStorage } from 'electron'
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import {
  connection,
  download,
  findAuthor,
  following,
  publicTimeline,
  publicVideos,
  readPosts,
  syncFailure,
  type Connection,
} from './feedClient'
import { official, redirectURI, validId, type FeedSource } from '../packages/shared/feed'

const hash = (s: string) => createHash('sha256').update(s).digest('base64url')
async function connectAccount(client: string, signal: AbortSignal, open: (url: string) => Promise<void>) {
  if (!/^[\w-]{8,256}$/.test(client)) throw Error('请输入 X 开发者应用的公开 Client ID')
  const state = randomBytes(32).toString('base64url')
  const verifier = randomBytes(48).toString('base64url')
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: client,
    redirect_uri: redirectURI,
    scope: 'tweet.read users.read follows.read',
    state,
    code_challenge: hash(verifier),
    code_challenge_method: 'S256',
  })
  const session = AbortSignal.any([signal, AbortSignal.timeout(120000)])
  const code = await new Promise<string>((resolve, reject) => {
    const server = createServer((req, res) => {
      if (!req.url?.startsWith('/callback?')) {
        res.writeHead(400).end()
        return
      }
      const url = new URL(req.url, redirectURI)
      if (
        req.method !== 'GET' ||
        url.pathname !== '/callback' ||
        url.searchParams.get('state') !== state
      ) {
        res.writeHead(400).end()
        return
      }
      const code = url.searchParams.get('code')
      res.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      })
      res.end(code ? '授权完成，正在读取关注列表。' : '已取消授权。')
      if (code) resolve(code)
      else reject(Error('已取消授权'))
      stop()
    })
    function stop() {
      server.close()
      session.removeEventListener('abort', abort)
    }
    function abort() {
      stop()
      reject(Error('授权已取消或超时'))
    }
    session.addEventListener('abort', abort, { once: true })
    server.on('error', () => {
      stop()
      reject(Error('无法监听授权回调端口 53687'))
    })
    server.listen(53687, '127.0.0.1', () => {
      open('https://x.com/i/oauth2/authorize?' + params).catch(abort)
    })
  })
  const token = await download(
    official + '/oauth2/token',
    signal,
    undefined,
    new URLSearchParams({
      code,
      client_id: client,
      redirect_uri: redirectURI,
      code_verifier: verifier,
      grant_type: 'authorization_code',
    })
  )
  let key: string
  try {
    key = JSON.parse(token).access_token
  } catch {
    throw Error('授权响应异常')
  }
  if (!key) throw Error('授权失败')
  return following(key, signal)
}

// Only the host can bind a destination. The isolated reader gets IDs, never credentials.
export class FeedAccess {
  private file: string
  private stored: Record<string, string> = {}
  private live = new Map<string, Connection>()
  private controller = new AbortController()
  private auth?: AbortController
  private loaded = false
  constructor(device: string, root: string) {
    this.file = join(device, 'x-feed-' + hash(root) + '.json')
  }
  reset() {
    this.controller.abort()
    this.controller = new AbortController()
    this.cancel()
    this.loaded = false
    this.live.clear()
    this.stored = {}
  }
  cancel() {
    this.auth?.abort()
  }
  private load() {
    if (this.loaded) return
    this.loaded = true
    if (!existsSync(this.file)) return
    try {
      this.stored = JSON.parse(readFileSync(this.file, 'utf8'))
      for (const [id, cipher] of Object.entries(this.stored)) {
        const c = JSON.parse(safeStorage.decryptString(Buffer.from(cipher, 'base64')))
        this.live.set(id, connection(c.kind, c.url, c.key))
      }
    } catch {
      throw Error('无法解密数据源，请重新配置')
    }
  }
  private set(id: string, c?: Connection, remember = false) {
    const saved = { ...this.stored }
    delete saved[id]
    if (c && remember) {
      if (
        !safeStorage.isEncryptionAvailable() ||
        (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
      )
        throw Error('系统加密存储不可用，请取消记住选项')
      saved[id] = safeStorage.encryptString(JSON.stringify(c)).toString('base64')
    }
    if (Object.keys(saved).length) {
      writeFileSync(this.file + '.tmp', JSON.stringify(saved), { mode: 0o600 })
      renameSync(this.file + '.tmp', this.file)
    } else rmSync(this.file, { force: true })
    this.stored = saved
    if (c) this.live.set(id, c)
    else this.live.delete(id)
  }
  async configure(
    config: { kind: FeedSource; url: string; key: string; remember: boolean },
    test: boolean
  ) {
    this.load()
    const { kind, url, key, remember } = config
    const c = connection(kind, url, key)
    const signal = this.controller.signal
    const id = kind === 'rss' ? 'rss-' + hash(c.url) : 'api'
    // The host validates XML in an inert document before committing the address.
    if (test && kind === 'rss') return { kind, id, xml: await download(c.url, signal) }
    if (test) await findAuthor(c, 'X', signal)
    else this.set(id, c, remember)
    return { kind, id }
  }
  async authorize(client: string, open: (url: string, auth: AbortController) => Promise<void>) {
    this.cancel()
    const auth = this.auth = new AbortController()
    try {
      return await connectAccount(client, auth.signal, url => open(url, auth))
    } finally {
      auth.abort()
      if (this.auth === auth) this.auth = undefined
    }
  }
  async read(action: string, data: any, open: (url: string) => Promise<void>) {
    if (action === 'public-videos') return publicVideos(data?.id, this.controller.signal)
    if (action === 'public') return publicTimeline(data?.host, data?.name, this.controller.signal).catch(syncFailure)
    this.load()
    const api = this.live.get('api')
    const signal = this.controller.signal
    if (action === 'status') return { kind: api?.kind, ids: [...this.live.keys()] }
    if (action === 'forget' && data?.id === 'api') {
      this.controller.abort()
      this.controller = new AbortController()
      return this.set('api')
    }
    if (action === 'open') {
      if (validId(data?.id)) return open('https://x.com/i/status/' + data.id)
      if (typeof data?.handle === 'string' && /^\w{1,15}$/.test(data.handle))
        return open('https://x.com/' + data.handle)
    }
    if (action === 'rss' || action === 'forget') {
      const c = this.live.get(data?.id)
      if (!c && action === 'forget') return
      if (!c) return { feedError: { configuration: true, message: '请重新添加此 RSS 地址' } }
      if (c.kind !== 'rss') throw Error('请重新添加此 RSS 地址')
      if (action === 'forget') return this.set(data.id)
      return download(c.url, signal).catch(syncFailure)
    }
    if (!api && action === 'posts') return { feedError: { configuration: true, message: '请先连接 X 官方 API 或兼容服务' } }
    if (!api) throw Error('请先连接 X 官方 API 或兼容服务')
    if (action === 'lookup') return findAuthor(api, data.name, signal)
    if (action === 'posts') return readPosts(api, data.id, data.since, signal).catch(syncFailure)
    throw Error('不支持的订阅操作')
  }
}
