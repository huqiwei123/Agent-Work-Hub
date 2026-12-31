type Running = {
  scope: string
  request: string
  cancelled: boolean
  steering: boolean
  result: Promise<unknown>
}

// A Codex turn can outlive several UI messages. Keep the process request ID
// separate from the current recipient of its stream and final result.
export class LiveChats {
  private readonly active = new Map<string, Running>()
  private readonly interrupt: (id: string) => Promise<unknown>
  private readonly steer: (id: string, next: string, input: string) => Promise<boolean>

  constructor(interrupt: LiveChats['interrupt'], steer: LiveChats['steer']) {
    this.interrupt = interrupt
    this.steer = steer
  }

  stop(id: string) {
    const job = this.active.get(id)
    if (job) {
      this.active.delete(id)
      job.cancelled = true
    }
    return this.interrupt(job?.request ?? id)
  }

  async run(id: string, previous: string | undefined, scope: string, correction: string | undefined,
    start: (check: () => void) => Promise<unknown>) {
    if (this.active.has(id)) throw Error('重复的对话请求')
    const old = previous ? this.active.get(previous) : undefined
    if (previous) this.active.delete(previous)
    if (old && old.scope === scope && correction && !old.steering) {
      this.active.set(id, old)
      old.steering = true
      try {
        const accepted = await this.steer(old.request, id, correction).catch(() => false)
        old.steering = false
        if (old.cancelled) throw Error('已停止')
        if (accepted) return await old.result
      } finally {
        if (this.active.get(id) === old) this.active.delete(id)
      }
    }
    if (old) old.cancelled = true
    const job: Running = { scope, request: id, cancelled: false, steering: false, result: Promise.resolve() }
    const check = () => { if (job.cancelled) throw Error('已停止') }
    this.active.set(id, job)
    try {
      if (old) await this.interrupt(old.request)
      check()
      job.result = start(check)
      return await job.result
    } finally {
      if (this.active.get(id) === job) this.active.delete(id)
    }
  }
}
