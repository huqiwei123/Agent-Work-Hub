import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { digest, open, seal, type Block, type Credentials, type Index, type Records } from './githubSync.ts'
import type { SyncOptions } from '../packages/shared/sync.ts'

type Point = { time: number; index: Index; scope: SyncOptions }
type Ledger = {
  base: Index; head?: string; last: number; history: Point[]
  rollback?: { point: Point; keys: string[] }
}

// Only encrypted objects and encrypted manifests live on disk. Snapshots share unchanged objects.
export class SyncCache {
  dir: string
  key: Buffer
  ledger: Ledger
  constructor(device: string, root: string, auth: Credentials) {
    this.dir = join(device, 'sync-' + digest(root + '\n' + auth.header.space))
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    this.key = Buffer.from(auth.key, 'base64url')
    const path = join(this.dir, 'ledger')
    this.ledger = existsSync(path) ? JSON.parse(open(this.key, 'ledger', readFileSync(path)))
      : { base: {}, last: 0, history: [] }
  }
  save(ledger: Ledger) {
    const path = join(this.dir, 'ledger')
    writeFileSync(path + '.tmp', seal(this.key, 'ledger', JSON.stringify(ledger)), { mode: 0o600 })
    renameSync(path + '.tmp', path)
    this.ledger = ledger
  }
  path(block: Block) {
    if (!/^[a-f0-9]{64}$/.test(block.oid)) throw Error('对象标识无效')
    return join(this.dir, block.oid)
  }
  put(name: string, data: string, previous?: Block) {
    const hash = digest(data)
    if (previous?.hash === hash && existsSync(this.path(previous))) return previous
    const bytes = seal(this.key, name, data)
    const block = { hash, oid: digest(bytes), size: bytes.length, lfs: bytes.length > 3 * 1024 ** 2 }
    writeFileSync(this.path(block), bytes, { mode: 0o600 })
    return block
  }
  read(name: string, block: Block) {
    const bytes = readFileSync(this.path(block))
    if (digest(bytes) !== block.oid || bytes.length !== block.size) throw Error('同步文件不完整')
    const result = open(this.key, name, bytes)
    if (digest(result) !== block.hash) throw Error('同步文件内容校验失败')
    return result
  }
  async fetch(name: string, block: Block, get: () => Promise<Buffer>) {
    const path = this.path(block)
    if (!existsSync(path)) {
      const bytes = await get()
      if (digest(bytes) !== block.oid || bytes.length !== block.size) throw Error('下载内容校验失败')
      writeFileSync(path, bytes, { mode: 0o600 })
    }
    return this.read(name, block)
  }
  point(data: Records, scope: SyncOptions): Point {
    const index: Index = {}
    for (const [name, value] of Object.entries(data)) index[name] = this.put(name, value, this.ledger.base[name])
    return { time: Date.now(), index, scope }
  }
  restore(point: Point) {
    return Object.fromEntries(Object.entries(point.index).map(([key, block]) => [key, this.read(key, block)]))
  }
  clean(remote: Index) {
    const used = new Set<string>()
    for (const index of [remote, this.ledger.base, ...this.ledger.history.map(p => p.index)])
      for (const block of Object.values(index)) used.add(block.oid)
    for (const name of readdirSync(this.dir))
      if (/^[a-f0-9]{64}$/.test(name) && !used.has(name)) unlinkSync(join(this.dir, name))
  }
}
