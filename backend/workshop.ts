import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Script } from 'node:vm'
import { builtinError, localAppFileMiB, type Artwork, type Draft, type Project, type Target, type WorkshopHistory } from '../packages/shared/workshop.ts'
import { directory, json, save, verifyManifest, type Workspace } from './workspace.ts'

// Windows can briefly hold a handle on newly copied backup files. Keep the
// replacement and its rollback synchronous in the workspace service.
function moveFolder(from: string, to: string) {
  for (let delay = 20; ; delay *= 2) {
    try {
      return renameSync(from, to)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (process.platform !== 'win32' || (code !== 'EPERM' && code !== 'EBUSY') ||
          delay > 320 || existsSync(to)) throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delay)
    }
  }
}

function copy(from: string, to: string) {
  cpSync(from, to, {
    recursive: true, filter(path) {
      const s = lstatSync(path)
      if (s.isSymbolicLink() || !(s.isDirectory() || s.isFile())) throw Error('应用中含链接或特殊文件，无法安全备份')
      return true
    },
  })
}
function image(url: string, kind: 'png' | 'webp') {
  const prefix = 'data:image/' + kind + ';base64,'
  if (!url?.startsWith(prefix) || url.length > 720000) throw Error('请重新生成应用图标和背景')
  const data = Buffer.from(url.slice(prefix.length), 'base64')
  const valid = kind === 'png' ? data.toString('hex', 0, 8) === '89504e470d0a1a0a' :
    data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP'
  if (!valid || data.length > 512 * 1024) throw Error('图标或背景格式错误，单张最多 512 KiB')
  return data
}
export function checkProject(project: Project, id: string) {
  const { js, css } = project
  verifyManifest(project.manifest, id)
  for (const text of [js, css]) {
    if (typeof text !== 'string' || text.includes('\0') || Buffer.byteLength(text) > localAppFileMiB * 1024 ** 2)
      throw Error('脚本和样式必须为文本，每份最多 ' + localAppFileMiB + ' MiB')
  }
  if (!js.trim() || !/\bready\s*\(/.test(js)) throw Error('初始化完成后须调用 window.awh.ready()')
  if (/\bimport\s*\(|\b(?:require|eval)\s*\(|\bawh\.(?:builtin|feed)\s*\(/.test(js) || /@import\b/i.test(css))
    throw Error('本地应用不可使用外部依赖或内置专用接口')
  for (const [method, permission] of [['read', 'storage.read'], ['save', 'storage.write'], ['importVideo', 'video.import'], ['exportFile', 'file.export']]) {
    if (js.includes('awh.' + method + '(') && !project.manifest.permissions.includes(permission))
      throw Error('缺少应用权限 ' + permission)
  }
  new Script('(async()=>{ "use strict";\n' + js + '\n})')
}

export class Workshop {
  ws: Workspace
  constructor(ws: Workspace) {
    this.ws = ws
  }
  private folder(name: string) {
    return directory(directory(directory(this.ws.root, '.awh'), 'workshop'), name)
  }
  history(row?: WorkshopHistory) {
    const dir = this.folder('history')
    if (row) {
      if (!/^[0-9a-f-]{36}$/.test(row.id) || !Array.isArray(row.messages) || JSON.stringify(row).length > 900000)
        throw Error('工坊记录过长，请新建对话')
      save(join(dir, row.id + '.json'), row)
      return
    }
    return readdirSync(dir).filter(n => /^[0-9a-f-]{36}\.json$/.test(n)).flatMap(n => {
      try {
        const item = json(join(dir, n), null)
        return Array.isArray(item?.messages) && item.messages.length ? [item] : []
      } catch { return [] }
    }).sort((a, b) => b.updated - a.updated)
  }
  private local(target: Target) {
    this.ws.scan()
    const { id, hash } = target
    const bundle = this.ws.bundles.get(id)
    if (bundle?.info.builtin || (/^[a-z][a-z0-9.-]+$/.test(id) && existsSync(join(this.ws.builtin, id))))
      throw Error(builtinError)
    if (!bundle || bundle.info.hash !== hash) throw Error('应用已变化，请重新选择应用')
    return bundle
  }
  guard(input: string, target?: Target) {
    if (target) this.local(target)
    else this.ws.scan()
    const compact = input.replace(/[\s「」“”《》"'‘’]/g, '').replace(/一下|帮我|帮忙|这个/g, '')
    for (const { info } of this.ws.bundles.values()) {
      if (!info.builtin) continue
      for (const name of [info.name, info.id]) {
        if (['修改', '改造', '更新', '编辑', '重写', '更改', '美化', '优化', '更换', '调整', '改进', '给', '把', '将'].some(verb =>
          [name, '内置' + name, '内置应用' + name, '官方应用' + name, '官方内置应用' + name].some(title =>
            compact.includes(verb + title)))) throw Error(builtinError)
      }
    }
  }
  source(target: Target): Project {
    const { info, js, css } = this.local(target)
    const manifest = verifyManifest(json(join(this.ws.appsDir, info.id, 'manifest.json'), null), info.id)
    return { manifest, js: js.toString(), css: css.toString() }
  }
  previous(target: Target) {
    this.local(target)
    const path = join(this.folder('backup'), target.id)
    if (!existsSync(path)) return
    const dir = directory(this.folder('backup'), target.id)
    const stamp = json(join(dir, 'stamp.json'), null)
    if (stamp?.hash === target.hash) return stamp.version as string
  }
  publish(target: Target | undefined, draft: Draft, art: Artwork) {
    const { manifest, js, css } = draft
    const id = manifest.id
    if (target) {
      const current = this.local(target)
      if (id !== target.id || !draft.compatible) throw Error('更新必须保留应用 ID 并兼容原有数据')
      if (current.info.version === manifest.version) throw Error('请更新版本号')
    } else {
      this.ws.scan()
      if (this.ws.bundles.get(id)?.info.builtin) throw Error(builtinError)
      if (!/^studio-[a-f0-9]{16}$/.test(id) || existsSync(join(this.ws.data, 'local-' + id)))
        throw Error('新应用标识无效或已被占用')
    }
    checkProject(draft, id)
    const dir = mkdtempSync(join(this.folder('staging'), 'draft-'))
    try {
      const path = join(dir, 'program')
      if (target) copy(join(this.ws.appsDir, id), path)
      else mkdirSync(path)
      const write = (name: string, data: string | Buffer) => writeFileSync(join(path, name), data)
      write('main.js', js)
      write('styles.css', css)
      if (art.icon) write('icon.png', image(art.icon, 'png'))
      if (art.light) {
        write('card.webp', image(art.light, 'webp'))
        write('card-night.webp', image(art.dark, 'webp'))
      }
      if (!target && (!art.icon || !art.light)) throw Error('新应用必须提供图标与卡片背景')
      const cover = art.light ? { light: 'card.webp', dark: 'card-night.webp' } :
        target ? this.source(target).manifest.cardBackground : undefined
      write('manifest.json', JSON.stringify({ ...manifest, cardBackground: cover }, null, 2))
      if (!target) return this.ws.importApp(join(path, 'manifest.json'))
      return this.replace(target, path)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
  restore(target: Target, withData: boolean) {
    if (!this.previous(target)) throw Error('没有匹配的旧版本')
    const dir = join(this.folder('backup'), target.id)
    if (!existsSync(join(dir, 'program')) || (withData && !existsSync(join(dir, 'data'))))
      throw Error('备份不完整，无法恢复')
    const src = directory(dir, 'program')
    verifyManifest(json(join(src, 'manifest.json'), null), target.id)
    return this.replace(target, src, withData ? directory(dir, 'data') : undefined)
  }
  private replace(target: Target, src: string, restoreData?: string) {
    const ws = this.ws
    const { id } = target
    const { info } = this.local(target)
    const program = join(ws.appsDir, id)
    const data = join(directory(dirname(ws.data), 'data'), 'local-' + id)
    const backups = this.folder('backup')
    const backup = join(backups, id)
    const stage = mkdtempSync(join(this.folder('staging'), 'update-'))
    const next = directory(stage, 'next')
    let canClean = true
    const undo: Array<() => void> = []
    const move = (from: string, to: string) => {
      moveFolder(from, to)
      undo.push(() => moveFolder(to, from))
    }
    try {
      copy(src, join(stage, 'program'))
      if (restoreData) copy(restoreData, join(stage, 'restore'))
      if (existsSync(data)) copy(data, join(next, 'data'))
      else mkdirSync(join(next, 'data'))
      this.local(target)
      move(program, join(next, 'program'))
      move(join(stage, 'program'), program)
      if (restoreData) {
        if (existsSync(data)) move(data, join(stage, 'old-data'))
        move(join(stage, 'restore'), data)
      }
      const updated = ws.scan().apps.find(app => app.id === id)
      if (!updated || updated.builtin || updated.hash === info.hash) throw Error('应用更新校验失败，已取消')
      save(join(next, 'stamp.json'), { version: info.version, hash: updated.hash })
      if (existsSync(backup)) move(backup, join(stage, 'older'))
      move(next, backup)
      // A previous approval must never authorize the replacement, even on rollback.
      const trust = json(ws.trusted, {})
      delete trust[id]
      save(ws.trusted, trust)
      return { id, catalog: ws.scan() }
    } catch (err) {
      canClean = false
      for (const revert of undo.reverse()) revert()
      canClean = true
      ws.scan()
      throw err
    } finally {
      if (canClean) rmSync(stage, { recursive: true, force: true })
    }
  }
}
