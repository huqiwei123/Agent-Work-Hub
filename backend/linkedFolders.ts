import { createHash, randomUUID } from 'node:crypto'
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs'
import { lstat, opendir, realpath } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { LinkedFiles, LinkedFolder } from '../packages/shared/agent.ts'
import { documentApp, supportsReference } from '../packages/shared/office.ts'

function inside(parent: string, path: string) {
  const rel = relative(parent, path)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)
}

export function externalPath(device: string, path: string) {
  return !inside(device, path) && !path.split(sep).some(part => part.toLowerCase() === '.awh')
}

// Recheck the opened handle against the inspected file, including on every video seek.
export function fileReader(path: string) {
  const unavailable = '本机文件不可用，请刷新文件中心并重新选择'
  try {
    const stat = lstatSync(path, { bigint: true })
    if (!stat.isFile() || stat.nlink !== 1n || realpathSync.native(path) !== path) throw Error()
    const size = Number(stat.size)
    const stamp = [stat.dev, stat.ino, stat.size, stat.mtimeNs].join(':')
    const read = (start = 0, length = size) => {
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length) || start < 0 || length < 0 || start + length > size)
        throw Error(unavailable)
      let fd: number | undefined
      try {
        fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | constants.O_NONBLOCK)
        const current = fstatSync(fd, { bigint: true })
        if (!current.isFile() || current.nlink !== 1n || stat.dev !== current.dev || stat.ino !== current.ino ||
            stat.size !== current.size || realpathSync.native(path) !== path) throw Error()
        const bytes = Buffer.alloc(length)
        let offset = 0
        while (offset < length) {
          const n = readSync(fd, bytes, offset, length - offset, start + offset)
          if (!n) throw Error()
          offset += n
        }
        if (fstatSync(fd, { bigint: true }).mtimeNs !== stat.mtimeNs) throw Error()
        return bytes
      } catch {
        throw Error(unavailable)
      } finally { if (fd !== undefined) closeSync(fd) }
    }
    return { size, stamp, read }
  } catch {
    throw Error(unavailable)
  }
}

// Only folder grants are durable. Neither filenames nor content enter the workspace file catalog.
export class LinkedFolders {
  private db?: DatabaseSync
  private paths = new Map<string, string>()
  private pending?: Promise<LinkedFiles>
  private workspace: string
  private device: string

  constructor(workspace: string, device: string) {
    this.workspace = workspace
    this.device = device
  }

  private get catalog() {
    if (!this.db) {
      const db = new DatabaseSync(join(this.device, 'linked-folders.db'))
      db.exec('CREATE TABLE IF NOT EXISTS folders (id TEXT PRIMARY KEY, workspace TEXT, path TEXT, UNIQUE(workspace,path))')
      this.db = db
    }
    return this.db
  }

  close() {
    this.db?.close()
  }

  link(input: string) {
    if (!lstatSync(input).isDirectory()) throw Error('请选择普通文件夹，不能关联链接目录')
    const path = realpathSync.native(input)
    if (!externalPath(this.device, path)) throw Error('请选择 AWH 内部目录以外的文件夹')
    const existing = this.catalog.prepare('SELECT id FROM folders WHERE workspace=? AND path=?').get(this.workspace, path)
    if (existing) return existing.id as string
    const id = randomUUID()
    this.catalog.prepare('INSERT INTO folders VALUES (?,?,?)').run(id, this.workspace, path)
    this.pending = undefined
    return id
  }

  unlink(id: string) {
    this.catalog.prepare('DELETE FROM folders WHERE workspace=? AND id=?').run(this.workspace, id)
    this.pending = undefined
    for (const key of this.paths.keys()) if (key.startsWith('local:' + id + ':')) this.paths.delete(key)
  }

  async list(includeOpenable = false) {
    const result = await this.allFiles()
    if (includeOpenable) return result
    return { ...result, files: result.files.filter(f => supportsReference(f.name)) }
  }

  private allFiles() {
    if (this.pending) return this.pending
    const paths = new Map<string, string>()
    const request = this.scan(paths).then(result => {
      if (this.pending === request) this.paths = paths
      return result
    }).finally(() => {
      if (this.pending === request) this.pending = undefined
    })
    this.pending = request
    return request
  }

  private async scan(paths: Map<string, string>): Promise<LinkedFiles> {
    const roots = this.catalog.prepare('SELECT id,path FROM folders WHERE workspace=? ORDER BY rowid').all(this.workspace)
    const result: LinkedFiles = { folders: [], files: [], directories: [] }
    const names = new Set<string>()
    for (const root of roots) {
      const path = String(root.path)
      const base = basename(path) || path
      let name = base
      for (let n = 2; names.has(name); n++) name = base + ' (' + n + ')'
      names.add(name)
      const folder: LinkedFolder = { id: String(root.id), name, path }
      result.folders.push(folder)
      const rootId = 'local:' + folder.id
      result.directories.push({ id: rootId, name, parent: '' })
      const dirs = [path]
      let count = 0
      walk: for (const dir of dirs) {
        try {
          if (!externalPath(this.device, dir) || await realpath(dir) !== dir) throw Error()
          const sub = relative(path, dir).split(sep).join('/')
          const directory = sub ? rootId + '/' + sub : rootId
          for await (const entry of await opendir(dir)) {
            const file = join(dir, entry.name)
            if (entry.isDirectory()) {
              if (!['.git', 'node_modules'].includes(entry.name) && externalPath(this.device, file)) {
                result.directories.push({ id: directory + '/' + entry.name, name: entry.name, parent: directory })
                dirs.push(file)
              }
              continue
            }
            if (!entry.isFile() || (!supportsReference(entry.name) && !documentApp(entry.name))) continue
            const stat = await lstat(file).catch(() => undefined)
            if (!stat?.isFile() || stat.nlink !== 1) continue
            const hash = createHash('sha256').update(relative(path, file)).digest('hex')
            const id = 'local:' + folder.id + ':' + hash
            paths.set(id, file)
            result.files.push({ id, name: entry.name, size: stat.size, created: stat.mtimeMs, directory,
              folder: sub ? name + '/' + sub : name })
            if (++count === 10000) {
              folder.warning = '仅列出前 10,000 个文件，可单独关联子文件夹'
              break walk
            }
          }
        } catch {
          folder.warning = dir === path ? '文件夹不可用，请检查位置和权限' : '部分子文件夹无法读取'
        }
      }
    }
    return result
  }

  async resolve(id: string) {
    const rootId = id.split(':')[1]
    if (!this.paths.has(id)) await this.list()
    const root = this.catalog.prepare('SELECT path FROM folders WHERE workspace=? AND id=?').get(this.workspace, rootId)
    if (!root) throw Error('本机文件夹已取消关联，请重新选择或移除引用')
    const path = this.paths.get(id)
    if (!path || !inside(String(root.path), path) || !externalPath(this.device, path))
      throw Error('本机文件不可用，请刷新文件中心并重新选择')
    return { name: basename(path), ...fileReader(path) }
  }
}
