export type SyncOptions = {
  automatic: boolean
  apps: boolean
  settings: boolean
  appearance: boolean
  chats: boolean
  files: boolean
  lazy: boolean
  sealed: boolean
  local: string[]
  packages: boolean
}
export const syncDefaults: SyncOptions = {
  automatic: true, apps: true, settings: true, appearance: false, chats: true, files: true,
  lazy: false, sealed: false, local: [], packages: false,
}
export type SyncConflict = {
  id: string; label: string; local: string; remote: string; duplicate: boolean
}
export type SyncChoice = 'local' | 'remote' | 'both'
export type SyncStatus = {
  repo: string; device: string; saved: boolean; busy: boolean; paused: boolean
  last: number; error: string; dirty: boolean; pending: string[]; delayed: number
  conflicts: SyncConflict[]; options: SyncOptions; log: string[]; history: number[]
  uploads: number; downloads: number; packages: { id: string; name: string }[]
  local: { id: string; name: string }[]
}
