import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, scryptSync } from 'node:crypto'
import { gzipSync, gunzipSync } from 'node:zlib'

export type Records = Record<string, string>
export type Block = { hash: string; oid: string; size: number; lfs: boolean }
export type Index = Record<string, Block>
export type Header = { version: 1; space: string; salt: string; wrapped: string }
export type Credentials = { repo: string; token: string; repoId: number; branch: string; key: string; header: Header }
export type Remote = { head: string; index: Index }
export const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
const hex = /^[a-f0-9]{64}$/

export function seal(key: Buffer, context: string, text: string) {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  cipher.setAAD(Buffer.from(context))
  return Buffer.concat([nonce, cipher.update(gzipSync(text)), cipher.final(), cipher.getAuthTag()])
}

export function open(key: Buffer, context: string, bytes: Buffer) {
  try {
    const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
    cipher.setAAD(Buffer.from(context))
    cipher.setAuthTag(bytes.subarray(-16))
    return gunzipSync(Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]),
      { maxOutputLength: 512 * 1024 ** 2 }).toString()
  } catch {
    throw Error('同步口令或恢复密钥不正确，或数据校验失败')
  }
}

function derive(password: string, salt: string) {
  return scryptSync(password, Buffer.from(salt, 'base64'), 32, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 ** 2 })
}

export function createSpace(password: string) {
  if (password.trim().length < 12) throw Error('同步口令至少需要 12 个字符')
  const key = randomBytes(32).toString('base64url')
  const space = randomUUID(), salt = randomBytes(16).toString('base64')
  const wrapped = seal(derive(password, salt), space, key).toString('base64')
  const header: Header = { version: 1, space, salt, wrapped }
  return { key, header }
}

function encode({ header, key }: Credentials, index: Index) {
  const data = seal(Buffer.from(key, 'base64url'), header.space, JSON.stringify(index)).toString('base64')
  return JSON.stringify({ header, data })
}

function decode(raw: string, secret: string, known?: Header) {
  const { header, data } = JSON.parse(raw)
  if (header?.version !== 1 || !header.space || !header.salt || !header.wrapped ||
      (known && JSON.stringify(known) !== JSON.stringify(header))) throw Error('仓库或同步格式已变化，已停止同步')
  const key = known ? secret : secret.startsWith('AWH1-') && /^AWH1-[\w-]{43}$/.test(secret)
    ? secret.slice(5) : open(derive(secret, header.salt), header.space, Buffer.from(header.wrapped, 'base64'))
  const index: Index = JSON.parse(open(Buffer.from(key, 'base64url'), header.space, Buffer.from(data, 'base64')))
  if (!index || Array.isArray(index) || typeof index !== 'object') throw Error('版本清单无效')
  for (const [name, block] of Object.entries(index)) {
    if (!name.includes(':') || !hex.test(block.oid) || !hex.test(block.hash) ||
        !Number.isSafeInteger(block.size) || block.size < 28 || block.size > 512 * 1024 ** 2)
      throw Error('同步记录无效')
  }
  return { header, key, index }
}

export class RetrySync extends Error {}
const marker = 'awh-sync.json'
const message = 'AWH workspace sync'
const attributes = '*.awhlfs filter=lfs diff=lfs merge=lfs -text\n'
const path = (b: Block) => b.oid + (b.lfs ? '.awhlfs' : '.awh')
const pointer = (b: Block) => 'version https://git-lfs.github.com/spec/v1\noid sha256:' + b.oid + '\nsize ' + b.size + '\n'

async function send(url: string, options: RequestInit) {
  let result
  try {
    result = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(90000) })
  } catch {
    throw Error('无法连接 GitHub，请检查网络后重试')
  }
  if (result.status === 429 || (result.status === 403 && result.headers.get('x-ratelimit-remaining') === '0'))
    throw Error('GitHub 请求受限，请稍后重试')
  if (result.status === 401 || result.status === 403) throw Error('请检查 GitHub 令牌和仓库内容读写权限')
  return result
}

// Only GitHub receives the PAT. LFS transfer URLs use their own short-lived headers.
export class Github {
  repo: string
  token: string
  blobs = new Map<string, string>()
  constructor(repo: string, token: string) {
    if (!/^[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(repo) || /\/\.+$/.test(repo) || !token.trim())
      throw Error('请填写「所有者/仓库名」和 GitHub 令牌')
    this.repo = repo
    this.token = token
  }
  private async api(route = '', method = 'GET', body?: unknown, allow?: number) {
    const result = await send('https://api.github.com/repos/' + this.repo + route, {
      method, headers: { Authorization: 'Bearer ' + this.token, 'Content-Type': 'application/json', 'User-Agent': 'AWH' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (result.status === allow) return
    if (result.status === 409 || result.status === 422) throw new RetrySync('远端已更新或拒绝提交，请重试并检查分支保护')
    if (!result.ok) throw Error('无法读写 GitHub 私有仓库（' + result.status + '），请检查仓库与授权')
    return result.json()
  }
  private async check(auth?: Credentials) {
    const repo = await this.api()
    if (repo.private !== true || repo.archived || repo.permissions?.push === false)
      throw Error('请使用可写的 GitHub 私有仓库')
    if (auth && (auth.repoId !== repo.id || auth.branch !== repo.default_branch))
      throw Error('仓库身份或默认分支已变化，已停止同步')
    return { repoId: repo.id, branch: repo.default_branch, repo: this.repo, token: this.token }
  }
  async connect(create: boolean, secret: string) {
    const info = await this.check()
    if (create) {
      const branches = await this.api('/branches?per_page=1')
      if (!Array.isArray(branches) || branches.length) throw Error('首次上传需要未初始化的空私有仓库')
      const auth = { ...info, ...createSpace(secret) }
      await this.api('/contents/' + marker, 'PUT', { message, content: Buffer.from(encode(auth, {})).toString('base64') })
      return auth
    }
    const { raw } = await this.readHead(info.branch)
    const { header, key } = decode(raw, secret)
    return { ...info, key, header }
  }
  private branch(branch: string) {
    return '/git/refs/heads/' + branch.split('/').map(encodeURIComponent).join('/')
  }
  private async readHead(branch: string, previous?: string, cached?: Remote) {
    const ref = await this.api(this.branch(branch).replace('/refs/', '/ref/'))
    const head = ref.object.sha
    if (cached?.head === head && this.blobs.has(marker)) return { head, raw: '' }
    if (previous && previous !== head) {
      const comparison = await this.api('/compare/' + previous + '...' + head + '?per_page=1')
      if (comparison.status !== 'ahead') throw Error('远端历史被改写，请先核对仓库')
    }
    const commit = await this.api('/git/commits/' + head)
    const tree = await this.api('/git/trees/' + commit.tree.sha)
    if (tree.truncated || !tree.tree.every((i: any) =>
      i.type === 'blob' && (i.path === marker || i.path === '.gitattributes' || /^[a-f0-9]{64}\.awh(lfs)?$/.test(i.path))))
      throw Error('该仓库含其他文件，请使用 AWH 专用仓库')
    this.blobs = new Map(tree.tree.map((i: any) => [i.path, i.sha]))
    if (!this.blobs.has(marker)) throw Error('没有找到 AWH 同步清单')
    return { head, raw: (await this.blob(marker)).toString() }
  }
  private async blob(file: string) {
    const sha = this.blobs.get(file)
    if (!sha) throw Error('缺少同步文件')
    const blob = await this.api('/git/blobs/' + sha)
    return Buffer.from(blob.content, 'base64')
  }
  async read(auth: Credentials, previous?: string, cached?: Remote): Promise<Remote> {
    await this.check(auth)
    const { raw, head } = await this.readHead(auth.branch, previous, cached)
    if (!raw && cached) return cached
    const { index } = decode(raw, auth.key, auth.header)
    for (const b of Object.values(index)) if (!this.blobs.has(path(b))) throw Error('远端同步文件缺失')
    return { head, index }
  }
  private async lfs(block: Block, upload?: Buffer) {
    const operation = upload ? 'upload' : 'download'
    const headers = { Authorization: 'Basic ' + Buffer.from('x-access-token:' + this.token).toString('base64'),
      Accept: 'application/vnd.git-lfs+json', 'Content-Type': 'application/vnd.git-lfs+json', 'User-Agent': 'AWH' }
    const object = { oid: block.oid, size: block.size }
    const result = await send('https://github.com/' + this.repo + '.git/info/lfs/objects/batch',
      { method: 'POST', headers, body: JSON.stringify({ operation, transfers: ['basic'], objects: [object] }) })
    const item = result.ok && (await result.json()).objects?.[0]
    if (item?.oid !== block.oid || item.error) throw Error('Git LFS 不可用，请检查仓库权限或额度')
    const transfer = async (action: any, method: string, body?: BodyInit) => {
      const url = new URL(action.href)
      if (url.protocol !== 'https:') throw Error('大文件地址无效')
      const response = await send(url.href, { method, headers: action.header, body })
      if (!response.ok) throw Error('大文件传输失败，请检查 Git LFS 额度')
      return response
    }
    if (!upload) return Buffer.from(await (await transfer(item.actions.download, 'GET')).arrayBuffer())
    if (item.actions?.upload) {
      await transfer(item.actions.upload, 'PUT', new Uint8Array(upload))
      if (item.actions.verify) await transfer(item.actions.verify, 'POST', JSON.stringify(object))
    }
    return upload
  }
  async uploadLarge(block: Block, bytes: Buffer) {
    if (!this.blobs.has(path(block))) await this.lfs(block, bytes)
  }
  async download(block: Block) {
    return block.lfs ? this.lfs(block) : Buffer.from((await this.blob(path(block))).toString(), 'base64')
  }
  async publish(auth: Credentials, head: string, index: Index, bytes: (b: Block) => Buffer) {
    const tree: { path: string; mode: string; type: string; sha?: string; content?: string }[] = []
    function add(path: string, value: { sha: string } | { content: string }) {
      tree.push({ path, type: 'blob', mode: '100644', ...value })
    }
    add(marker, { content: encode(auth, index) })
    add('.gitattributes', { content: attributes })
    for (const b of Object.values(index)) {
      const file = path(b), sha = this.blobs.get(file)
      if (sha) add(file, { sha })
      else if (b.lfs) {
        add(file, { content: pointer(b) })
      } else {
        const content = bytes(b).toString('base64')
        if (content.length < 32768) add(file, { content })
        else {
          const blob = await this.api('/git/blobs', 'POST', { encoding: 'utf-8', content })
          add(file, { sha: blob.sha })
        }
      }
    }
    const root = await this.api('/git/trees', 'POST', { tree })
    const next = await this.api('/git/commits', 'POST', { message, tree: root.sha, parents: [head] })
    await this.check(auth)
    await this.api(this.branch(auth.branch), 'PATCH', { sha: next.sha, force: false })
    return next.sha as string
  }
}
