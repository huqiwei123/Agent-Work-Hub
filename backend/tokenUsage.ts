import type { DatabaseSync } from 'node:sqlite'
import { dayKey } from '../packages/shared/model.ts'
import { ranges, type Counts, type ProviderInfo, type TokenSource, type UsageReport } from '../packages/shared/tokenUsage.ts'

export type Metered = { recordUsage?: (counts?: Counts) => void }

export class TokenLedger {
  private db: DatabaseSync
  private incomplete = false
  constructor(db: DatabaseSync) {
    this.db = db
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS token_providers(id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS token_hours(
          day TEXT, hour INTEGER, provider TEXT, source TEXT,
          input INTEGER, output INTEGER, total INTEGER, calls INTEGER, missing INTEGER,
          PRIMARY KEY(day,hour,provider,source)
        ) WITHOUT ROWID;
      `)
      db.prepare("INSERT OR IGNORE INTO state VALUES ('token-since', ?)").run(dayKey())
    } catch {
      this.incomplete = true
    }
  }

  track<T extends ProviderInfo>(connection: T, source: TokenSource): T & Metered {
    const { id, name, kind } = connection
    return { ...connection, recordUsage: (counts?: Counts) => {
      if (!id) return
      try {
        const now = new Date()
        this.db.prepare(`INSERT INTO token_providers VALUES (?,?,?)
          ON CONFLICT(id) DO UPDATE SET name=excluded.name WHERE name<>excluded.name`).run(id, name, kind)
        this.db.prepare(`INSERT INTO token_hours VALUES (?,?,?,?,?,?,?,1,?)
          ON CONFLICT(day,hour,provider,source) DO UPDATE SET
          input=input+excluded.input, output=output+excluded.output, total=total+excluded.total,
          calls=calls+1, missing=missing+excluded.missing`)
          .run(dayKey(now), now.getHours(), id, source,
            counts?.input ?? 0, counts?.output ?? 0, counts?.total ?? 0, counts ? 0 : 1)
      } catch {
        // A statistics failure must never interrupt a response or cause a retry.
        this.incomplete = true
      }
    } }
  }

  report(now = new Date()): UsageReport {
    const [today, week, month] = ranges(now)
    return {
      today,
      since: String(this.db.prepare("SELECT value FROM state WHERE id='token-since'").get()?.value ?? today),
      providers: this.db.prepare('SELECT * FROM token_providers').all() as UsageReport['providers'],
      buckets: this.db.prepare('SELECT * FROM token_hours WHERE day BETWEEN ? AND ?')
        .all(week < month ? week : month, today) as UsageReport['buckets'],
      incomplete: this.incomplete,
    }
  }
}

function valid(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0
}

function counts(input: unknown, output: unknown, total?: unknown): Counts | undefined {
  if (valid(input) && valid(output) && valid(input + output)) {
    if (total == null) return { input, output, total: input + output }
    if (valid(total) && total >= input + output) return { input, output, total }
  }
  if (valid(total)) return { input: 0, output: 0, total }
}

export function apiUsage(value: any) {
  return counts(value?.prompt_tokens ?? value?.input_tokens, value?.completion_tokens ?? value?.output_tokens, value?.total_tokens)
}

function claudeUsage(value: any) {
  const read = value?.cache_read_input_tokens ?? 0
  const write = value?.cache_creation_input_tokens ?? 0
  if (valid(value?.input_tokens) && valid(read) && valid(write))
    return counts(value.input_tokens + read + write, value.output_tokens)
}

function codexUsage(value: any) {
  return counts(value?.inputTokens, value?.outputTokens, value?.totalTokens)
}

// One entry per CLI turn, even when several collaboration turns share a process.
export class TurnUsage {
  private last?: Counts
  private cumulative?: Counts
  private messages = new Map<string, Counts>()
  private completed = 0
  private record?: Metered['recordUsage']

  constructor(record: Metered['recordUsage']) {
    this.record = record
  }
  codex(value: any) {
    const total = codexUsage(value?.total)
    const last = codexUsage(value?.last)
    if (total && this.cumulative) {
      const delta = total.total - this.cumulative.total
      if (delta <= 0) return
      const increment = counts(total.input - this.cumulative.input, total.output - this.cumulative.output, delta)
      if (increment && this.last) {
        this.last = {
          input: this.last.input + increment.input, output: this.last.output + increment.output,
          total: this.last.total + increment.total,
        }
      } else this.last = increment
    } else if (last) this.last = last
    this.cumulative = total
  }
  claude(message: any) {
    const usage = claudeUsage(message?.usage)
    if (usage && typeof message.id === 'string') this.messages.set(message.id, usage)
  }
  flushPartial() {
    if (this.last || this.messages.size) this.finish()
  }
  finish(result?: unknown) {
    // Claude result totals can cover the entire process. Prefer a single authoritative
    // first result, then count distinct message IDs for subsequent turns.
    let usage = this.last ?? (!this.completed ? claudeUsage(result) : undefined)
    if (!usage && this.messages.size) {
      let input = 0, output = 0
      for (const step of this.messages.values()) {
        input += step.input
        output += step.output
      }
      usage = counts(input, output)
    }
    this.record?.(usage)
    if (!usage) this.cumulative = undefined
    this.completed++
    this.last = undefined
    this.messages.clear()
  }
}
