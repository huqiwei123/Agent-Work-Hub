import type { AppCall } from '../shared/model.ts'

export const structures = ['思维导图', '逻辑图', '左向逻辑图', '组织结构图', '树形图', '括号图', '时间轴', '鱼骨图'] as const
export const palettes = {
  缤纷: ['#28324b', '#f16a61', '#f29b36', '#3ab385', '#528aed', '#9172df', '#dd6ca1'],
  海洋: ['#193f72', '#2a82d4', '#27b7bc', '#657be9', '#258fba', '#5487da', '#589bc4'],
  森林: ['#174f43', '#28a887', '#82b653', '#38a8b1', '#519c78', '#9db842', '#2c9283'],
  日落: ['#803f4f', '#e5694f', '#ed9558', '#cf5979', '#e5ad48', '#e6786a', '#d86439'],
  紫藤: ['#49367a', '#8464de', '#c365bb', '#6f85e2', '#9a6ac4', '#cb76ab', '#8067d3'],
  墨色: ['#252831', '#596476', '#828996', '#566071', '#707b8a', '#535b69', '#757778'],
}
export type Structure = typeof structures[number]
export type Theme = keyof typeof palettes
export type Topic = {
  id: string
  text: string
  children: Topic[]
  folded?: boolean
  boundary?: boolean
  summary?: string
  note?: string
  marker?: string
  color?: string
  bold?: boolean
  shape?: '圆角' | '胶囊' | '直角' | '下划线'
}
export type Relation = { from: string; to: string; label: string }
export type Sheet = {
  source?: string
  id: string
  name: string
  root: Topic
  structure: Structure
  theme: Theme
  relations: Relation[]
}
export const topic = (text: string): Topic => ({ id: crypto.randomUUID(), text, children: [] })

export function newSheet(name: string, structure: Structure = '思维导图', theme: Theme = '缤纷'): Sheet {
  return { id: crypto.randomUUID(), name, root: topic(name), structure, theme, relations: [] }
}

export function mapFromArgs({ title, outline, structure = '思维导图', theme = '缤纷' }: AppCall['args']) {
  if (typeof title !== 'string' || !title.trim() || title.trim().length > 80 || /[\r\n]/.test(title))
    throw Error('中心主题需要 1 到 80 个字。')
  if (typeof structure !== 'string' || !structures.includes(structure as Structure) ||
      typeof theme !== 'string' || !Object.hasOwn(palettes, theme))
    throw Error('无法识别导图结构或配色，请重新生成。')
  if (typeof outline !== 'string' || !outline.trim()) throw Error('请至少提供一个分支。')
  const sheet = newSheet(title.trim(), structure as Structure, theme as Theme)
  const parents = [sheet.root]
  const rows = outline.split('\n').filter(line => line.trim())
  if (rows.length > 150) throw Error('导图草稿最多支持 150 个分支。')
  for (const line of rows) {
    const level = line.match(/^[ \t]*/)![0].replaceAll('\t', '  ').length / 2
    if (!parents[level] || level >= 8) throw Error('请用两个空格或一个 Tab 缩进一级，最多八级，不能跳级。')
    const text = line.trim().replace(/^[-*+]\s+/, '').trim()
    if (!text || text.length > 80) throw Error('每个分支需要 1 到 80 个字。')
    const item = topic(text)
    parents[level].children.push(item)
    parents.length = level + 1
    parents.push(item)
  }
  return sheet
}

