import { chatEndpoint } from './chatEndpoint.ts'

export type Provider = 'api' | 'codex' | 'claude'
export type CliModel = { id: string; label: string; isDefault: boolean }
export type CodexProgram = { path: string; version: string; source: string }
export function newConnection() {
  return {
    id: '',
    name: '',
    kind: 'api' as Provider,
    url: '',
    full: false,
    model: '',
    path: '',
    key: '',
    hasKey: false,
    rememberKey: false,
    remember: true,
    primary: true,
  }
}
export type Connection = ReturnType<typeof newConnection>
export function endpoint(c: Connection) {
  if (c.full) return chatEndpoint(c.url)
  const url = new URL(chatEndpoint(c.url))
  const base = url.pathname.replace(/\/+$/, '')
  url.pathname = base.endsWith('/chat/completions') ? base : base + '/chat/completions'
  return url.href
}
export type Source = {
  path: string
  version: string
  start: number
  end: number
  pinned: boolean
}
// Disambiguate selected names without sending their parent directories.
export function sourceName(file: Source, files: Source[]) {
  const name = file.path.split('/').pop()!
  const matches = files.filter((f) => f.path.split('/').pop() === name)
  return matches.length === 1 ? name : name + ' (' + (matches.findIndex((f) => f.path === file.path) + 1) + ')'
}
export type HistoryPair = { ask: string; answer: string }
export type SavedMessage = HistoryPair & {
  time: number
  files: Source[]
  status: 'chat' | 'local' | 'pending' | 'stopped' | 'error'
  tool?: string
  date?: string
}
export type Conversation = {
  id: string
  title: string
  app: string
  connection: string
  updated: number
  messages: SavedMessage[]
}
export type Turn = {
  id: string
  thread: string
  input: string
  active: string
  instructions: string
  files: Source[]
  history: HistoryPair[]
  tools: boolean
}
export const contextLimit = 24000
export const providerName = { api: '第三方 API', codex: 'Codex', claude: 'Claude Code' }
