import { chatEndpoint } from './chatEndpoint.ts'
import type { ChatStep, ToolState } from './chatActivity.ts'

export type Provider = 'api' | 'codex' | 'claude'
export const effortLabels = { none: '关闭', minimal: '极低', low: '低', medium: '中', high: '高', xhigh: '超高', max: '最高' }
export type Effort = keyof typeof effortLabels
export const apiEfforts: Effort[] = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh']
export const claudeEfforts: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']
export type CliModel = { id: string; label: string; description?: string; isDefault: boolean; efforts?: Effort[]; defaultEffort?: Effort; fast?: boolean }
export type CliSkill = { name: string; description: string }
export type CodexProgram = { path: string; version: string; source: string }
export function newConnection() {
  return {
    id: '',
    name: '',
    kind: 'api' as Provider,
    url: '',
    full: false,
    model: '',
    additionalModels: '',
    path: '',
    key: '',
    hasKey: false,
    rememberKey: false,
    remember: true,
    primary: true,
  }
}
export type Connection = ReturnType<typeof newConnection> & { defaultFast?: boolean }
// API connections list model IDs manually, without a capabilities endpoint.
export function apiFastModel(model: string) {
  return /^(?:openai\/)?gpt-(?:4o|4\.1|[5-9]|[1-9]\d+)(?:[.-]|$)/i.test(model)
}
export function apiModels(c: Connection) {
  const names = [c.model, ...(c.additionalModels || '').split(/[,，\n]/)]
  return [...new Set(names.map((name) => name.trim()).filter(Boolean))]
}
export function forTurn(c: Connection, model: string, effort?: Effort, fast?: boolean) {
  if (typeof model !== 'string' || /[\r\n\0]/.test(model) || (c.kind !== 'api' && model.startsWith('-')))
    throw Error('模型选择无效，请重新选择。')
  if (c.kind === 'api' && !apiModels(c).includes(model))
    throw Error('此模型已从提供商配置中移除，请在当前对话中重新选择。')
  if (effort !== undefined && !(c.kind === 'claude' ? claudeEfforts : apiEfforts).includes(effort))
    throw Error('推理强度无效，请重新选择。')
  if (fast !== undefined && (typeof fast !== 'boolean' || c.kind === 'claude' || (c.kind === 'api' && !apiFastModel(model))))
    throw Error('当前模型不支持快速模式，请重新选择。')
  return { ...c, model, effort, fast }
}
export function endpoint(c: Connection) {
  if (c.full) return chatEndpoint(c.url)
  const url = new URL(chatEndpoint(c.url))
  const base = url.pathname.replace(/\/+$/, '')
  url.pathname = base.endsWith('/chat/completions') ? base : base + '/chat/completions'
  return url.href
}
export type LibraryFile = { id: string; name: string; size: number; created: number; folder?: string; directory?: string }
export type LibraryFolder = { id: string; name: string; parent: string }
export type LinkedFolder = { id: string; name: string; path: string; warning?: string }
export type LinkedFiles = { folders: LinkedFolder[]; files: LibraryFile[]; directories: LibraryFolder[] }
export type ChatAttachment = { name: string; text: string; image: string }
export function chatInput(text: string, attachments: ChatAttachment[]) {
  return text.trim() || (attachments.some(file => file.image) ? '请解读所附图片。' : '')
}
export const attachmentImageLimit = 24 * 1024 ** 2
export type FileLayout =
  | { format: 'image'; image: string }
  | { format: 'pdf' | 'docx' | 'xlsx' | 'pptx'; bytes: Uint8Array }
export type Source = {
  // Older messages only have a display path. Never resolve those by name.
  id?: string
  image?: boolean
  path: string
  version: string
  start: number
  end: number
  selectedLines?: number
  pinned: boolean
}
export function selectionLines(text: string) {
  return text.replace(/(?:\r\n?|\n)$/, '').split(/\r\n?|\n/).length
}
export function sourceSize(file: Source) {
  return file.image ? '图片' : (file.end - file.start) + ' 字符'
}
// Disambiguate selected names without sending their parent directories.
export function sourceName(file: Source, files: Source[]) {
  const name = file.path.split('/').pop()!
  const matches = files.filter((f) => f.path.split('/').pop() === name)
  return matches.length === 1 ? name : name + ' (' + (matches.findIndex(f => file.id ? f.id === file.id : f.path === file.path) + 1) + ')'
}
export type HistoryCall = { name: string; state: ToolState; offset: number }
export type HistoryPair = { ask: string; answer: string; calls?: HistoryCall[] }
export type ReadingPreview = { id: string; version: string; title: string; pictures: number; selection: string; selectionOnly?: boolean; count?: number; blankNote?: boolean }
export type NoteSource = { id: string; title: string }
export type NoteChoice = NoteSource & { folder: string }
export type NoteReference = NoteSource & { token: string }
export type ReadingContent = {
  title: string
  body: string
  selection: string
  images: string[]
  sources?: NoteSource[]
  referenceScope?: 'note' | 'collection'
}
export const titlePageSize = 64
export type NotebookQuery = { offset: number } | { picks: number[]; terms: string[]; query: string } | { references: NoteReference[] }
export type SavedMessage = Pick<HistoryPair, 'ask' | 'answer'> & {
  images?: string[]
  noteResult?: { title: string; status: string }
  skill?: string
  quote?: string
  sources?: NoteSource[]
  noteReferences?: NoteReference[]
  time: number
  model?: string
  effort?: Effort
  fast?: boolean
  files: Source[]
  status: 'chat' | 'local' | 'pending' | 'stopped' | 'error'
  redirected?: boolean
  tool?: string
  toolText?: string
  toolState?: ToolState
  steps?: ChatStep[]
  date?: string
}
export type Conversation = {
  id: string
  article?: string
  title: string
  pinned?: boolean
  archived?: boolean
  app: string
  connection: string
  model: string
  effort?: Effort
  fast?: boolean
  updated: number
  messages: SavedMessage[]
}
export type Turn = {
  id: string
  skill?: string
  requestedTool?: string
  reading?: ReadingContent
  noteReferences?: NoteReference[]
  thread: string
  temporary?: boolean
  replaces?: string
  model: string
  effort?: Effort
  fast?: boolean
  input: string
  active: string
  appHash?: string
  instructions: string
  files: Source[]
  attachments?: ChatAttachment[]
  /** Local-only source for a referenced picture. Never append this to model inputs or history. */
  previousNoteImage?: string
  history: HistoryPair[]
  tools: boolean
}
export const contextLimit = 24000
export const providerName = { api: '第三方 API', codex: 'Codex', claude: 'Claude Code' }
