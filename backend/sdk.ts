import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { SDK } from '../packages/sdk'
import { imageZoom } from '../packages/ui/imageZoom'

// Only follow user-activated links. App scripts cannot navigate their own isolated view.
function followLink(event: MouseEvent) {
  if (!event.isTrusted || event.defaultPrevented || event.button > 1) return
  const link = event.composedPath().find(node => node instanceof HTMLAnchorElement)
  if (!(link instanceof HTMLAnchorElement) || link.hasAttribute('download') || !/^https?:$/.test(link.protocol)) return
  event.preventDefault()
  ipcRenderer.send('web-link', link.href)
}
window.addEventListener('click', followLink)
window.addEventListener('auxclick', followLink)

// Give installed apps with a simple media viewer the same gestures without repackaging them.
window.addEventListener('toggle', event => {
  const dialog = event.target
  if (!(dialog instanceof HTMLDialogElement) || !dialog.matches(':modal:not([closedby], [role=alertdialog])')) return
  if (dialog.querySelector('input, textarea, select, [contenteditable], .dialog-actions, form button:not([type=button])')) return
  const items = dialog.querySelectorAll(':is(img, video):not(button *, a *, label *, [hidden])')
  if (items.length !== 1) return
  const media = items[0]
  dialog.setAttribute('closedby', 'any')
  dialog.setAttribute('data-awh-preview', 'true')
  const viewer = media instanceof HTMLImageElement ? imageZoom(media) : undefined
  dialog.addEventListener('beforetoggle', () => {
    dialog.removeAttribute('closedby')
    dialog.removeAttribute('data-awh-preview')
    viewer?.dispose()
  }, { once: true })
}, true)

// A modal can be unmounted without a close event, including a preview over an editor.
const dialogs: HTMLDialogElement[] = []
const observer = new MutationObserver(() => {
  const previous = dialogs.at(-1)
  let top = previous
  while (top && (!top.isConnected || !top.matches(':modal'))) {
    dialogs.pop()
    top = dialogs.at(-1)
  }
  if (previous !== top) reportDialog()
})
function reportDialog() {
  const top = dialogs.at(-1)
  if (!top) observer.disconnect()
  const state = !top ? null : top.hasAttribute('data-awh-gallery') ? 'gallery'
    : top.hasAttribute('data-awh-preview') ? 'preview' : 'blocked'
  ipcRenderer.send('app-action', 'navigation-dialog', state)
}
window.addEventListener('toggle', event => {
  const dialog = event.target
  if (!(dialog instanceof HTMLDialogElement) || !dialog.matches(':modal')) return
  dialogs.push(dialog)
  observer.observe(document, { childList: true, subtree: true, attributeFilter: ['open'] })
  reportDialog()
}, true)
ipcRenderer.on('awh-close-preview', () => {
  const top = dialogs.at(-1)
  if (top?.matches(':modal[data-awh-preview]')) top.requestClose()
})

ipcRenderer.on('awh-assistant', (_, enabled) => {
  document.documentElement?.toggleAttribute('data-awh-assistant-off', !enabled)
})

// Keep theme updates independent of when an app registers its SDK listeners.
ipcRenderer.on('awh-theme', (_, theme, reduce) => {
  if (document.documentElement && (theme === 'dark' || theme === 'light')) {
    document.documentElement.dataset.awhTheme = theme
    document.documentElement.toggleAttribute('data-awh-reduce', reduce === true)
  }
})
const bridge: SDK = {
  builtin: (action, data) => {
    if (action === 'pdfReference') {
      const { file, digest } = data as { file: File; digest: string }
      return ipcRenderer.invoke('builtin', action, { path: webUtils.getPathForFile(file), digest })
    }
    return ipcRenderer.invoke('builtin', action, data)
  },
  feed: (action, data) => ipcRenderer.invoke('feed', action, data),
  exportFile: async (name, content) => {
    if (!navigator.userActivation.isActive) throw Error('请点击按钮导出文件')
    return ipcRenderer.invoke('export-file', name, content)
  },
  importVideo: async () => {
    if (!navigator.userActivation.isActive) throw Error('请点击按钮选择视频')
    return ipcRenderer.invoke('import-video')
  },
  read: () => ipcRenderer.invoke('storage', 'read'),
  save: (data) => ipcRenderer.invoke('storage', 'write', data),
  ready: () => ipcRenderer.send('app-action', 'ready'),
  request: (action, data) => {
    if (action === 'assistant' && !navigator.userActivation.isActive) return
    ipcRenderer.send('app-action', action, data)
  },
  listen: (callback) => {
    const handle = (_: unknown, message: any) => callback(message)
    ipcRenderer.on('app-message', handle)
    return () => ipcRenderer.removeListener('app-message', handle)
  },
}
contextBridge.exposeInMainWorld('awh', bridge)
