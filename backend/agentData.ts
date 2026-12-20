import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Conversation } from '../packages/shared/agent.ts'

const hash = (s: string) => createHash('sha256').update(s).digest('hex')

export class AgentData {
  private db: DatabaseSync
  private local: DatabaseSync
  constructor(history: string, device: string, root: string) {
    this.db = new DatabaseSync(history)
    this.db.exec('CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY, body TEXT NOT NULL)')
    this.local = new DatabaseSync(join(device, 'agent-' + hash(realpathSync(root)) + '.db'))
    this.local.exec('CREATE TABLE IF NOT EXISTS state(id TEXT PRIMARY KEY, value TEXT NOT NULL)')
  }
  close() {
    this.db.close()
    this.local.close()
  }
  get(id: string) {
    return this.local.prepare('SELECT value FROM state WHERE id=?').get(id)?.value as string | undefined
  }
  set(id: string, value: string) {
    this.local.prepare('INSERT OR REPLACE INTO state VALUES (?,?)').run(id, value)
  }
  history() {
    return this.db
      .prepare('SELECT body FROM chats')
      .all()
      .map((row) => JSON.parse(String(row.body)))
  }
  save(chat: Conversation) {
    this.db.prepare('INSERT OR REPLACE INTO chats VALUES (?,?)').run(chat.id, JSON.stringify(chat))
  }
  remove(id: string) {
    this.db.prepare('DELETE FROM chats WHERE id=?').run(id)
    this.local.prepare('DELETE FROM state WHERE id=?').run('thread:' + id)
  }
}
