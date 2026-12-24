import { Menu, type BaseWindow, type MenuItemConstructorOptions } from 'electron'
import { marks, paragraphs } from '../apps/notebook/commands'
import { complete, custom, writingGroups } from '../packages/shared/notebookAI'

export function notebookMenu(win: BaseWindow, checked: string[], disabled: string[],
  choose: (group: string, key: string) => void) {
  const separator: MenuItemConstructorOptions = { type: 'separator' }
  const labels: Record<string, string> = { 总结: '总结内容', 解释: '解释这段内容' }
  const ai = (key: string) => ({ label: labels[key] ?? key, click: () => choose('ai', key) })
  Menu.buildFromTemplate([
    { label: '文本格式', submenu: [
      ...marks.map(([key, label]) => ({
        label, type: 'checkbox' as const, checked: checked.includes(key), enabled: !disabled.includes(key),
        click: () => choose('mark', key),
      })),
      separator,
      { label: '清除文本格式', click: () => choose('clear', '') },
    ] },
    { label: '段落设置', submenu: paragraphs.map(([key, label]) => ({
      label, click: () => choose('paragraph', key),
    })) },
    separator,
    { label: '剪切', role: 'cut' },
    { label: '复制', role: 'copy' },
    { label: '粘贴', role: 'paste' },
    { label: '以纯文本形式粘贴', role: 'pasteAndMatchStyle' },
    { label: '全选', role: 'selectAll' },
    separator,
    { label: 'AI 工具', submenu: [
      ai(complete), ai(custom), separator,
      ...writingGroups.编辑.map(ai),
      { label: '语气', submenu: writingGroups.语气.map(ai) },
      { label: '翻译', submenu: writingGroups.翻译.map(ai) },
      separator,
      ...writingGroups.生成.map(ai), separator,
      ...writingGroups['AI 百宝箱'].map(ai),
    ] },
  ]).popup({ window: win })
}
