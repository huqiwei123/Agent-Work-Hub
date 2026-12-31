import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { codexPrograms, detect } from './agentCli.ts'

export type Packet = { id?: number | string; method: string; params: Record<string, any> }
type Pending = { resolve: (value: any) => void; reject: (error: Error) => void; timeout: NodeJS.Timeout }

export async function codexBinary() {
  // The Store application ships a newer protocol than some standalone CLIs.
  if (process.platform === 'win32' && process.env.SystemRoot) {
    try {
      const shell = join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe')
      const { stdout } = await promisify(execFile)(shell,
        ['-NoProfile', '-NonInteractive', '-Command', '(Get-AppxPackage -Name OpenAI.Codex).InstallLocation'],
        { windowsHide: true, timeout: 5000 })
      if (stdout.trim()) return (await detect('codex', join(stdout.trim(), 'app/resources/codex.exe'))).path
    } catch { /* An independent CLI can still be used. */ }
  }
  const programs = await codexPrograms()
  const program = programs.find(p => /桌面端|ChatGPT/.test(p.source)) ?? programs[0]
  if (!program) throw Error('未检测到 Codex，请安装并登录后重试。')
  return program.path
}

export class CodexRpc {
  private process: ChildProcessWithoutNullStreams
  private serial = 0
  private requests = new Map<number, Pending>()
  private ended = false
  private receive: (packet: Packet) => void
  private disconnected: (message: string) => void

  constructor(path: string, receive: (packet: Packet) => void, disconnected: (message: string) => void) {
    this.receive = receive
    this.disconnected = disconnected
    const env = { ...process.env }
    for (const key of ['CODEX_THREAD_ID', 'CODEX_SESSION_ID', 'CODEX_INTERNAL_ORIGINATOR_OVERRIDE',
      'CODEX_APP_TOOLS_PIPE_PATH', 'CODEX_MCP_PARENT_BINDING', 'CODEX_MCP_PARENT_PID', 'CODEX_PERMISSION_PROFILE'])
      delete env[key]
    const child = this.process = spawn(path, ['app-server', '--stdio'], {
      cwd: homedir(), env, windowsHide: true, shell: false, stdio: 'pipe',
    })
    child.stderr.resume()
    child.stdin.on('error', () => this.close('Codex 连接已中断。'))
    child.on('error', () => this.close('无法启动 Codex。'))
    child.on('exit', () => this.close('Codex 服务已退出。'))
    createInterface({ input: child.stdout, crlfDelay: Infinity }).on('line', line => {
      if (this.ended || !line) return
      let message
      try { message = JSON.parse(line) } catch { return this.close('无法解析 Codex 的响应。') }
      if (message.method) return this.receive(message)
      const req = this.requests.get(message.id)
      if (!req) return
      clearTimeout(req.timeout)
      this.requests.delete(message.id)
      if (message.error) req.reject(Object.assign(Error(message.error.message), { code: message.error.code }))
      else req.resolve(message.result)
    })
  }

  async initialize() {
    await this.call('initialize', {
      clientInfo: { name: 'awh_codex', title: 'AWH Codex', version: '1.0.0' },
      capabilities: { experimentalApi: true },
    })
    this.write({ method: 'initialized', params: {} })
    return this
  }

  private write(packet: object) {
    if (this.ended) throw Error('Codex 连接已关闭。')
    this.process.stdin.write(JSON.stringify(packet) + '\n')
  }

  call(method: string, params: object = {}): Promise<any> {
    return new Promise((resolve, reject) => {
      const id = ++this.serial
      this.write({ id, method, params })
      const timeout = setTimeout(() => {
        this.requests.delete(id)
        reject(Error('Codex 响应超时，请刷新后检查当前对话。'))
      }, 45000)
      this.requests.set(id, { resolve, reject, timeout })
    })
  }

  respond(id: number | string, result?: object) {
    if (result) this.write({ id, result })
    else this.write({ id, error: { code: -32601, message: 'Request not supported by AWH' } })
  }

  close(message?: string) {
    if (this.ended) return
    this.ended = true
    for (const req of this.requests.values()) {
      clearTimeout(req.timeout)
      req.reject(Error(message ?? 'Codex 连接已关闭。'))
    }
    this.requests.clear()
    this.process.stdin.end()
    const child = this.process
    const timer = setTimeout(() => { if (child.exitCode == null) child.kill() }, 3000)
    timer.unref()
    child.once('close', () => clearTimeout(timer))
    if (message) this.disconnected(message)
  }
}
