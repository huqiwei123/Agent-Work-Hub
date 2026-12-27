import {
  Bug, Check, CircleHelp, ClipboardList, Flame, Info, Lightbulb, List, Pencil, Quote,
  SquareCheck, TriangleAlert, X, type LucideIcon,
} from 'lucide-vue-next'
import { illustration } from './calloutArt'

const scenes = import.meta.glob<string>('./callouts/*.webp', { eager: true, query: '?no-inline', import: 'default' })
export const sceneImage = (name: string) => scenes['./callouts/' + name.toLowerCase() + '.webp']

export type CalloutStyle = { name: string; color: string; image?: string }
export type Callout = CalloutStyle & { icon: LucideIcon; label: string }
export const customCallout: Callout = { name: '', icon: Pencil, label: '自定义', color: '#329bab' }

export const presets: Callout[] = [
  { name: 'Abstract', label: '摘要', icon: ClipboardList, color: '#329bab', image: 'Abstract' },
  { name: 'Note', label: '笔记', icon: Pencil, color: '#4d83d2', image: 'Note' },
  { name: 'Info', label: '信息', icon: Info, color: '#478bd4', image: 'Info' },
  { name: 'Todo', label: '待办', icon: SquareCheck, color: '#517ddd', image: 'Todo' },
  { name: 'Tip', label: '提示', icon: Lightbulb, color: '#199d8f', image: 'Tip' },
  { name: 'Success', label: '成功', icon: Check, color: '#29965e', image: 'Success' },
  { name: 'Question', label: '问题', icon: CircleHelp, color: '#c88a1e', image: 'Question' },
  { name: 'Warning', label: '警告', icon: TriangleAlert, color: '#db7922', image: 'Warning' },
  { name: 'Failure', label: '失败', icon: X, color: '#cf596b', image: 'Failure' },
  { name: 'Danger', label: '危险', icon: Flame, color: '#dc4c49', image: 'Danger' },
  { name: 'Bug', label: '缺陷', icon: Bug, color: '#ce5086', image: 'Bug' },
  { name: 'Example', label: '示例', icon: List, color: '#8662d3', image: 'Example' },
  { name: 'Quote', label: '引言', icon: Quote, color: '#798396', image: 'Quote' },
]

export const validName = (name: string) => /^[^/()（）\r\n]{1,32}$/u.test(name) && name.trim() === name
export function calloutList(styles: CalloutStyle[]) {
  const items = new Map(presets.map(p => [p.name.toLowerCase(), p]))
  for (const style of styles) {
    if (typeof style?.name !== 'string' || !validName(style.name) || !/^#[0-9a-f]{6}$/i.test(style.color)) continue
    const key = style.name.toLowerCase()
    const base = items.get(key) ?? { ...customCallout, name: style.name }
    items.set(key, { ...base, color: style.color, image: style.image })
  }
  return [...items.values()]
}

export function calloutStyle({ color, image }: CalloutStyle) {
  const photo = typeof image === 'string' && (image.startsWith('scene:')
    ? sceneImage(image.slice(6))
    : /^data:image\/webp;base64,[a-z0-9+/]+=*$/i.test(image) && image)
  return {
    '--callout-color': color,
    '--callout-image': image && !photo ? illustration(image, color) : 'none',
    '--callout-photo': photo ? 'url("' + photo + '")' : 'none',
  }
}
