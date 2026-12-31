export type Project = { id: string; name: string; roots: string[] }
export type Thread = {
  id: string
  project: string
  cwd: string
  title: string
  updated: number
  model?: string
  effort?: string
  active: boolean
  fork: boolean
  pinned: boolean
}
export type Item = {
  id: string
  kind: 'user' | 'reply' | 'command' | 'file' | 'tool'
  text: string
  images?: string[]
  detail?: string
  changes?: { path: string; added: number; removed: number; diff: string }[]
  status?: string
}
export type HistoryTurn = { id: string; status: string; items: Item[]; error?: string; completed?: number }
export type Model = { id: string; name: string; efforts: string[]; defaultEffort: string; primary: boolean; fast?: boolean }
export type Access = 'read-only' | 'workspace-write' | 'danger-full-access'
export type Approval = { id: string; title: string; detail: string }
export type CodexEvent =
  | { type: 'usage'; thread: string; used: number; limit: number }
  | { type: 'started'; thread: Thread; readOnly: boolean }
  | { type: 'item'; thread: string; item: Item; delta?: boolean }
  | { type: 'approval'; thread: string; approval?: Approval }
  | { type: 'done'; thread: string; error?: string }
export type Send = {
  thread?: string
  temporary?: boolean
  project: string
  root?: string
  latest?: string
  text: string
  images: string[]
  fast?: boolean
  access?: Access
  model?: string
  effort?: string
}
export type CodexCalls = {
  index: { input: { archived: boolean }; output: { projects: Project[]; threads: Thread[]; nativeProjects: boolean } }
  models: { input: null; output: Model[] }
  folder: { input: null; output: Project | null }
  history: { input: { id: string; cursor?: string }; output: { turns: HistoryTurn[]; cursor?: string } }
  send: { input: Send; output: string }
  closeBranch: { input: { id: string }; output: void }
  interrupt: { input: { id: string }; output: void }
  approve: { input: { id: string; accept: boolean }; output: void }
  rename: { input: { id: string; name: string }; output: void }
  pin: { input: { id: string; pinned: boolean }; output: void }
  archive: { input: { id: string; archived: boolean }; output: void }
}
export type CodexRequest = { [K in keyof CodexCalls]: { action: K; data: CodexCalls[K]['input'] } }[keyof CodexCalls]
