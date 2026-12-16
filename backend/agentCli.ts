import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, delimiter, dirname, isAbsolute, join } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import type { Connection } from '../packages/shared/agent.ts'

const run = promisify(execFile)
const win = process.platform === 'win32'
const paths = [
  ...[join(homedir(), '.local/bin'), join(homedir(), '.npm-global/bin')],
  ...(win ? [join(process.env.APPDATA || '', 'npm')] : ['/usr/local/bin', '/opt/homebrew/bin']),
  ...(process.env.PATH || '').split(delimiter).filter(isAbsolute),
]
function executable(kind: string, path: string) {
  if (!['codex', 'claude'].includes(kind)) throw Error('不支持的 CLI')
  const name = kind + (win ? '.exe' : '')
  const candidates = path ? [path] : paths.flatMap((dir) => [join(dir, name), join(dir, kind + '.cmd')])
  for (const file of candidates) {
    if (!isAbsolute(file) || !existsSync(file)) continue
    const resolved = realpathSync(file)
    if (kind === 'codex' && /codex\.(cmd|js)$/i.test(resolved)) {
      const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64'
      const triple =
        arch +
        (win ? '-pc-windows-msvc' : process.platform === 'darwin' ? '-apple-darwin' : '-unknown-linux-musl')
      const pkg = win ? join(dirname(file), 'node_modules/@openai/codex') : dirname(dirname(resolved))
      for (const base of [pkg, join(pkg, 'node_modules/@openai'), dirname(pkg)]) {
        for (const part of ['bin', 'codex']) {
          const platform = 'codex-' + process.platform + '-' + process.arch
          const native = join(base, platform, 'vendor', triple, part, name)
          if (existsSync(native)) return realpathSync(native)
        }
      }
      continue
    }
    if (basename(file).toLowerCase() === name) return file
  }
  throw Error('找不到受支持的 CLI，请选择已安装的原生程序。')
}

export async function detect(kind: string, path = '') {
  path = executable(kind, path)
  const opts = { timeout: 8000, windowsHide: true, cwd: homedir() }
  const { stdout } = await run(path, ['--version'], opts)
  const version = stdout.trim()
  if (!(kind === 'codex' ? /^codex-cli \d/ : /^\d[^\n]*Claude Code/).test(version))
    throw Error('程序类型不匹配')
  const help = await run(path, kind === 'codex' ? ['app-server', '--help'] : ['--help'], opts)
  const required =
    kind === 'codex'
      ? ['stdio']
      : [
          '--strict-mcp-config',
          '--tools',
          '--setting-sources',
          '--disable-slash-commands',
          '--include-partial-messages',
        ]
  if (!required.every((flag) => help.stdout.includes(flag))) throw Error('CLI 版本不支持受限对话，请升级')
  return { path, version }
}

const codexOptions = [
  'features.shell_tool=false',
  'features.unified_exec=false',
  'features.hooks=false',
  'features.plugins=false',
  'features.apps=false',
  'features.multi_agent=false',
  'features.in_app_browser=false',
  'features.shell_snapshot=false',
  'web_search="disabled"',
  'mcp_servers={}',
  'project_doc_max_bytes=0',
]
const claudeOptions = [
  '-p',
  '--output-format',
  'stream-json',
  '--verbose',
  '--include-partial-messages',
  '--tools',
  '',
  '--strict-mcp-config',
  '--disable-slash-commands',
  '--setting-sources',
  '',
  '--settings',
  '{"disableAllHooks":true}',
  '--permission-mode',
  'dontAsk',
]

export async function cliChat(
  c: Connection,
  prompt: string,
  cwd: string,
  session: string | undefined,
  signal: AbortSignal,
  delta: (chunk: string) => void
) {
  const codex = c.kind === 'codex'
  const { path } = await detect(c.kind, c.path)
  signal.throwIfAborted()
  mkdirSync(cwd, { recursive: true })
  if (c.model?.startsWith('-')) throw Error('请输入有效的模型名称')
  const args = codex
    ? ['app-server', ...codexOptions.flatMap((v) => ['-c', v])]
    : [...claudeOptions, ...(session ? ['--resume', session] : []), ...(c.model ? ['--model', c.model] : [])]
  return new Promise<{ text: string; session: string }>((resolve, reject) => {
    const child = spawn(path, args, { cwd, windowsHide: true, shell: false, detached: !win })
    let text = '',
      thread = session || '',
      turn = '',
      done = false,
      diagnostics = ''
    const send = (id: number, method: string, params: unknown) =>
      child.stdin.write(JSON.stringify({ id: id || undefined, method, params }) + '\n')
    function finish(error?: string) {
      if (done) return
      done = true
      signal.removeEventListener('abort', stop)
      child.stdin.end()
      if (error || !text.trim() || !thread) {
        const auth = /login|log in|not authenticated|unauthorized|401|sign in|api key/i.test(diagnostics)
        reject(
          Error(
            auth ? '请先在对应 CLI 登录，再重试。' : error || 'CLI 未返回有效回复，请检查模型或新建对话。'
          )
        )
      } else resolve({ text, session: thread })
      const kill = () => {
        if (!child.pid || child.exitCode !== null || child.signalCode) return
        if (win) execFile('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true })
        else {
          try {
            process.kill(-child.pid, 'SIGKILL')
          } catch {}
        }
      }
      setTimeout(kill, 400).unref()
    }
    function stop() {
      if (codex && turn) send(5, 'turn/interrupt', { threadId: thread, turnId: turn })
      finish(signal.reason?.name === 'TimeoutError' ? 'CLI 回复超时' : '已停止')
    }
    function append(chunk: string) {
      if (chunk) {
        text += chunk
        delta(chunk)
      }
    }
    function onCodex(event: any) {
      const { id, result, method, params, error } = event
      if (error) {
        diagnostics += error.message
        return finish(session ? '无法继续 CLI 会话，请新建对话。' : 'Codex 接口不可用，请检查版本和配置。')
      }
      if (method && id != null) return finish('已拒绝 CLI 额外权限请求。')
      if (id === 1) {
        send(0, 'initialized', {})
        send(2, 'mcpServerStatus/list', {})
      } else if (id === 2) {
        if (result.data.length || result.nextCursor) return finish('请停用 Codex 的外部 MCP 服务后重试。')
        send(3, session ? 'thread/resume' : 'thread/start', {
          cwd,
          threadId: session,
          model: c.model || undefined,
          approvalPolicy: 'never',
          sandbox: 'read-only',
          developerInstructions: '只回复文字，不调用工具、不访问本机文件、不执行命令。',
        })
      } else if (id === 3) {
        if (
          result.sandbox?.type !== 'readOnly' ||
          result.sandbox.networkAccess ||
          result.approvalPolicy !== 'never'
        )
          return finish('无法确认 Codex 受限模式。')
        thread = result.thread.id
        send(4, 'turn/start', { threadId: thread, input: [{ type: 'text', text: prompt }] })
      } else if (id === 4) turn = result.turn.id
      else if (method === 'item/agentMessage/delta') append(params.delta)
      else if (method === 'item/completed' && params.item.type === 'agentMessage' && !text)
        append(params.item.text)
      else if (method === 'turn/completed') {
        diagnostics += params.turn.error?.message || ''
        finish(params.turn.status === 'completed' ? undefined : 'Codex 回复失败，请检查模型和登录状态。')
      }
    }
    function onClaude(event: any) {
      if (event.type === 'system' && event.subtype === 'init') {
        if (event.tools?.length || event.mcp_servers?.length || event.plugins?.length)
          return finish('Claude Code 仍启用了外部工具，已停止。')
        thread = event.session_id
      }
      if (event.type === 'stream_event') append(event.event.delta?.text)
      if (event.type === 'result') {
        if (event.is_error) {
          diagnostics += event.result
          return finish('Claude Code 请求失败，请检查登录、模型或新建对话。')
        }
        thread = event.session_id || thread
        text = event.result || text
        finish()
      }
    }
    signal.addEventListener('abort', stop, { once: true })
    child.on('error', () => finish('启动 CLI 失败'))
    child.stdin.on('error', () => finish('CLI 通信已中断'))
    child.stderr.on('data', (data) => {
      diagnostics = (diagnostics + data).slice(-2048)
    })
    child.on('close', () => finish('CLI 已退出，请检查登录和程序版本。'))
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (done || !line.trim()) return
      try {
        const event = JSON.parse(line)
        if (codex) onCodex(event)
        else onClaude(event)
      } catch {
        finish('无法解析 CLI 回复，请检查程序版本。')
      }
    })
    if (codex) send(1, 'initialize', { clientInfo: { name: 'awh', version: '1.0.0' } })
    else child.stdin.end(prompt)
  })
}
