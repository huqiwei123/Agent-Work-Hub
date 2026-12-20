import { createApp, h, reactive, ref, watch, type Component } from 'vue'
import '../ui/app.css'
import '../ui/dialog.css'
import '../ui/desk.css'
import DeskStatus from '../ui/DeskStatus.vue'

export const uid = () => crypto.randomUUID() as string
export const copyOf = <T>(data: T): T => JSON.parse(JSON.stringify(data))
export const status = reactive({ message: '', error: false, saving: false, saveError: '' })
export const confirmation = ref<{ title: string; detail: string; action: string; finish: (ok: boolean) => void }>()

export function confirmAction(title: string, detail = '', action = '删除') {
  return new Promise<boolean>(finish => {
    confirmation.value = { title, detail, action, finish }
  })
}
let timer = 0
export function notify(message: string, error = false) {
  status.message = message
  status.error = error
  clearTimeout(timer)
  timer = window.setTimeout(() => status.message = '', error ? 5500 : 2600)
}
export function messageOf(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}
export function fail(error: unknown) {
  notify(messageOf(error), true)
}

export async function mountDesk(screen: Component, name: string, initial: () => object) {
  try {
    document.documentElement.dataset.desk = name
    const value = await window.awh.read()
    const first = value == null || (Array.isArray(value) && !value.length)
    if (!first && (typeof value !== 'object' || !('version' in value) || value.version !== 1))
      throw Error('无法识别数据版本，已保留原文件')
    const data = reactive(first ? { version: 1, ...initial() } : value)
    // Keep one save in flight. Changes made during it are coalesced into the next snapshot.
    let dirty = false
    async function save() {
      dirty = true
      if (status.saving) return
      status.saving = true
      try {
        while (dirty) {
          dirty = false
          await window.awh.save(copyOf(data))
          status.saveError = ''
        }
      } catch (e) {
        status.saveError = messageOf(e)
      } finally {
        status.saving = false
      }
    }
    watch(data, save)
    const app = createApp({ render: () => [h(screen, { data }), h(DeskStatus, { onRetry: save })] })
    app.config.errorHandler = (e) => {
      console.error(e)
      fail(e)
    }
    app.mount('#app')
    window.awh.ready()
  } catch (e) {
    document.body.textContent = '无法读取本地数据 · ' + messageOf(e)
  }
}

export function editingText(target: EventTarget | null) {
  return target instanceof HTMLElement && !!target.closest('input, textarea, select, [contenteditable], dialog')
}
export function isWebLink(text: string) {
  if (!URL.canParse(text)) return false
  const u = new URL(text)
  return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password
}
export function openLink(url: string) {
  return window.awh.builtin('open', url).catch(fail)
}
export async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value)
    notify('已复制')
  } catch {
    const field = document.createElement('textarea')
    field.style.cssText = 'position:fixed;left:-9999px'
    field.value = value
    const focused = document.activeElement as HTMLElement
    ;(document.querySelector('dialog:modal') || document.body).append(field)
    field.select()
    const ok = document.execCommand('copy')
    field.remove()
    focused?.focus({ preventScroll: true })
    notify(ok ? '已复制' : '无法访问剪贴板，请手动复制', !ok)
  }
}
export async function exportAs(name: string, content: string | Uint8Array) {
  const filename = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').replace(/^[. ]+/, '')
  try {
    if (await window.awh.builtin('export', { name: filename.slice(-104), content })) notify('已导出')
  } catch (e) {
    fail(e)
  }
}
export function pickFiles(accept: string, multiple = false) {
  return new Promise<File[]>((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = multiple
    input.onchange = () => resolve(Array.from(input.files ?? []))
    input.oncancel = () => resolve([])
    input.click()
  })
}
export async function readText(file: File, mb = 10) {
  if (file.size > mb * 1024 * 1024) throw Error('文件超过 ' + mb + ' MB')
  return (await file.text()).replace(/^\uFEFF/, '')
}
export function tags(value: string) {
  return [...new Set(value.split(/[\s,，、#]+/).map(t => t.slice(0, 32)).filter(Boolean))].slice(0, 32)
}
export function shortDate(ts: number) {
  return new Date(ts).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })
}
