import { dialog, type BaseWindow } from 'electron'
import { writeFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { isCreativeApp, usesImages, type BuiltinActions } from '../packages/shared/creative.ts'
import type { AppInfo } from '../packages/shared/model.ts'
import { readSource } from './publicSource.ts'
import { noteCanvas } from './notebookAI.ts'

export function saveAs(win: BaseWindow, info: AppInfo, signal: AbortSignal, { name, content }: BuiltinActions['export']['request']) {
  const formats = info.builtin && info.id === 'word' ? /^\.(docx|txt|pdf)$/i
    : info.builtin && info.id === 'image-editor' ? /^\.(png|jpe?g|webp)$/i
    : info.builtin && info.id === 'excel' ? /^\.(xlsx|csv|pdf)$/i
    : info.builtin && info.id === 'pdf' ? /^\.pdf$/i : info.builtin && info.id === 'notebook' ? /^\.(md|pdf)$/i : isCreativeApp(info)
    ? /^\.(csv|json|excalidraw|opml|md|txt|xml|sql|yaml|toml|png|webp|jpe?g|gif|avif|svg)$/i
    : /^\.(md|png|svg|xmind)$/i
  if (typeof name !== 'string' || !/^[^./\\:*?"<>|\x00-\x1f][^/\\:*?"<>|\x00-\x1f]{0,108}\.[a-z]+$/i.test(name) ||
      !formats.test(extname(name)) || (/\.xmind$/i.test(name) && !(content instanceof Uint8Array)))
    throw Error('不支持此文件名或格式')
  if (!(typeof content === 'string' || content instanceof Uint8Array) || content.length > 96 * 1024 * 1024)
    throw Error('导出内容过大，请分批导出')
  return saveFile(win, name, content, signal)
}

export function saveNotebookCanvas(win: BaseWindow, text: string) {
  return saveFile(win, '笔记.canvas', noteCanvas(text))
}

async function saveFile(win: BaseWindow, name: string, content: string | Uint8Array, signal?: AbortSignal) {
  const ext = extname(name).toLowerCase()
  const result = await dialog.showSaveDialog(win, {
    defaultPath: name, filters: [{ name: ext.slice(1).toUpperCase(), extensions: [ext.slice(1)] }],
  })
  if (signal?.aborted || result.canceled || !result.filePath) return false
  if (extname(result.filePath).toLowerCase() !== ext) throw Error('请保留原文件扩展名 ' + ext)
  await writeFile(result.filePath, content)
  return true
}

const approvals = new WeakMap<AbortSignal, Map<string, Promise<boolean>>>()
function approveProxy(win: BaseWindow, signal: AbortSignal, hostname: string) {
  if (signal.aborted) return Promise.resolve(false)
  const hosts = approvals.get(signal) ?? new Map<string, Promise<boolean>>()
  approvals.set(signal, hosts)
  if (!hosts.has(hostname)) {
    hosts.set(hostname, dialog.showMessageBox(win, {
      type: 'question', buttons: ['取消', '允许此站点'], defaultId: 0, cancelId: 0,
      message: '通过 DNS 代理访问 ' + hostname + '？',
      detail: '此域名解析到了代理保留地址。仅在你已启用 Fake-IP 代理时允许。关闭此应用标签后授权失效。',
    }).then(({ response }) => {
      if (response !== 1) hosts.delete(hostname)
      return response === 1
    }))
  }
  return hosts.get(hostname)!
}

export function creativeAction(win: BaseWindow, info: AppInfo, signal: AbortSignal,
  request: (method: string, ...args: any[]) => Promise<any>, action: keyof BuiltinActions, data: any) {
  if (!isCreativeApp(info) || signal.aborted) throw Error('此应用无权使用该功能')
  if (action === 'export') return saveAs(win, info, signal, data)
  if ((action === 'source' || action === 'picture') && (info.id === 'reader' || info.id === 'ideas') && info.permissions.includes('source.read')) {
    const picture = action === 'picture' && info.id
    if (picture === 'reader' && typeof data?.url === 'string')
      return readSource(data.url, signal, async () => true, picture, data.article)
    return readSource(data, signal, async host => info.id === 'reader' || approveProxy(win, signal, host), picture)
  }
  if (action === 'image' && usesImages(info)) return request('addImage', info.id, data)
  throw Error('此应用无权使用该功能')
}
