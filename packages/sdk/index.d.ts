import type { BuiltinActions as CreativeActions, Source } from '../shared/creative'
import type { BrowserCommand } from '../shared/browser'
import type { AutoCoverRequest, WritingRequest } from '../shared/notebookAI'
import type { VideoSelection, VideoSource } from '../shared/video'
type BuiltinActions = CreativeActions & {
  codex: { request: import('../shared/codex').CodexRequest; result: unknown }
  videoSource: { request: VideoSelection; result: VideoSource }
  copyPicture: { request: Uint8Array; result: void }
  copyNoteImage: { request: { png: string; html: string }; result: void }
  officeFile: { request: string; result: { name: string; bytes: Uint8Array } }
  officeList: { request: null; result: import('../shared/agent').LibraryFile[] }
  print: { request: null; result: boolean }
  pdfPrint: { request: null; result: boolean }
  pdfFile: { request: string; result: { name: string; bytes: Uint8Array } }
  pdfReference: { request: { file: File; digest: string }; result: string }
  pdfList: { request: null; result: import('../shared/agent').LibraryFile[] }
  noteFiles: { request: 'list' | 'upload'; result: import('../shared/agent').LibraryFile[] }
  notebookAI: { request: WritingRequest | { cancel: string }; result: string }
  notebookAutoCover: { request: AutoCoverRequest; result: { style: string; raw: string; notice?: string } }
  notebookCanvas: { request: string; result: boolean }
  browse: { request: BrowserCommand; result: void }
  bookmarkSite: { request: string; result: Source | null }
  bookmarkIcon: { request: string; result: string | null }
  bookmarkArt: { request: { site: string; theme: string }; result: string | null }
  copyLogin: { request: string; result: void }
}
type Listen = (fn: (data: { type: string; payload: any }) => void) => () => void
export interface SDK {
  builtin: <T extends keyof BuiltinActions>(action: T, data: BuiltinActions[T]['request']) => Promise<BuiltinActions[T]['result']>
  feed: (action: 'status' | 'lookup' | 'posts' | 'rss' | 'public' | 'public-videos' | 'open' | 'forget', data?: unknown) => Promise<any>
  // Only the built-in notebook and office editors can request a host-rendered PDF with null content.
  exportFile: (name: string, content: string | Uint8Array | null) => Promise<boolean>
  importVideo: () => Promise<{ url: string; name: string; size: number } | null>
  read: () => Promise<unknown>
  save: (data: unknown) => Promise<void>
  ready: () => void
  request: (action: string, data?: unknown) => void
  listen: Listen
}
export interface Desktop {
  call: (action: string, ...args: any[]) => Promise<any>
  listen: Listen
}
declare global {
  interface Window {
    desktop: Desktop
    awh: SDK
  }
}
