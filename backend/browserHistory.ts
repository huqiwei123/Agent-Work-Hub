import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { webAddress, type BrowserVisit } from '../packages/shared/browser'

const limit = 1000

function recordable(url: string) {
  const address = webAddress(url)
  if (!address || url.length > 4096) return false
  // Do not persist common sign-in callbacks or signed links in the visit list.
  const sensitive = /^(code|access_token|id_token|refresh_token|token|password|api_key|signature|x-amz-signature)$/i
  return ![...address.searchParams.keys(), ...new URLSearchParams(address.hash.slice(1)).keys()]
    .some(key => sensitive.test(key))
}

export class BrowserHistory {
  private rows?: BrowserVisit[]
  private pending?: NodeJS.Timeout

  constructor(private file: string, private warn: (message: string) => void) {}

  get visits(): BrowserVisit[] {
    if (!this.rows) {
      this.rows = []
      try {
        if (existsSync(this.file)) {
          const data = JSON.parse(readFileSync(this.file, 'utf8'))
          if (Array.isArray(data)) this.rows = data.slice(0, limit).filter(row =>
            row && typeof row.id === 'string' && typeof row.title === 'string' && row.title.length <= 300 &&
            Number.isSafeInteger(row.time) && row.time > 0 && row.time <= 8.64e15 && recordable(row.url))
        }
      } catch { this.warn('无法读取浏览历史') }
    }
    return this.rows
  }

  add(url: string, title: string) {
    if (!recordable(url)) return
    const rows = this.visits
    const visit = { id: randomUUID(), url, title: title.slice(0, 300), time: Date.now() }
    if (rows[0]?.url === url) rows.shift()
    rows.unshift(visit)
    if (rows.length > limit) rows.length = limit
    this.schedule()
    return visit
  }

  rename(visit: BrowserVisit, title: string) {
    const name = title.slice(0, 300)
    if (!name || name === visit.title || !this.visits.includes(visit)) return
    visit.title = name
    this.schedule()
  }

  remove(id?: string) {
    const next = id === undefined ? [] : this.visits.filter(row => row.id !== id)
    this.write(next)
    this.rows = next
    clearTimeout(this.pending)
    this.pending = undefined
  }

  private schedule() {
    this.pending ??= setTimeout(() => this.flush(), 500)
  }

  flush() {
    if (!this.pending) return
    clearTimeout(this.pending)
    this.pending = undefined
    try { this.write(this.visits) } catch { this.warn('无法保存浏览历史') }
  }

  private write(rows: BrowserVisit[]) {
    const temp = this.file + '.tmp'
    if (!rows.length) {
      rmSync(temp, { force: true })
      rmSync(this.file, { force: true })
      return
    }
    writeFileSync(temp, JSON.stringify(rows), { mode: 0o600 })
    renameSync(temp, this.file)
  }
}
