import { forTurn, type Connection } from './agent.ts'

export const featureApps = {
  notebook: '笔记本',
  reader: '信息订阅',
  'x-feed': 'X 订阅',
  bookmarks: '网页收藏',
  workspace: '工作台',
}

export const features = {
  cover: { app: 'notebook', label: 'AI 封面与背景', hint: '模型生图' },
  coverText: { app: 'notebook', label: '封面分析与代码生图', hint: '自动选风格、识别专有名词和编写 SVG' },
  sticker: { app: 'notebook', label: 'AI 静态贴图' },
  gifSticker: { app: 'notebook', label: 'AI 动态贴图', hint: '模型绘制连续动作，本机合成 GIF' },
  emoji: { app: 'notebook', label: 'AI 表情' },
  writing: { app: 'notebook', label: 'AI 写作与改写' },
  complete: { app: 'notebook', label: 'AI 行内补全' },
  layout: { app: 'notebook', label: '智能排版' },
  tags: { app: 'notebook', label: '自动生成标签' },
  links: { app: 'notebook', label: '知识图谱关联建议' },
  translate: { app: 'notebook', label: '选文翻译' },
  readerTranslate: { app: 'reader', label: '文章翻译' },
  feedTranslate: { app: 'x-feed', label: '推文翻译' },
  bookmarkArt: { app: 'bookmarks', label: '生成网站图标', hint: '无法获取原图标时使用' },
  checklist: { app: 'workspace', label: '生成清单', hint: '根据描述生成清单名称和初始事项' },
} as const satisfies Record<string, { app: keyof typeof featureApps; label: string; hint?: string }>

export type Feature = keyof typeof features
export const featureKeys = Object.keys(features) as Feature[]
export type FeatureChoice = { connection: string; model: string }
export type FeatureModels = Partial<Record<Feature, FeatureChoice>>

export function needsImage(feature: Feature) {
  return feature === 'cover' || feature === 'sticker' || feature === 'gifSticker' || feature === 'emoji'
}

// Never send content to another provider when an explicit choice has become unavailable.
export function featureConnection(rows: Connection[], choices: FeatureModels, feature: Feature) {
  const choice = choices[feature]
  if (!choice) return rows.find(row => row.primary)
  const row = rows.find(item => item.id === choice.connection)
  if (!row || (needsImage(feature) && row.kind === 'claude')) return
  try {
    return forTurn(row, choice.model)
  } catch {
    return undefined
  }
}

export function updateFeature(rows: Connection[], choices: FeatureModels, feature: Feature, choice: FeatureChoice | null) {
  if (typeof feature !== 'string' || !Object.hasOwn(features, feature)) throw Error('未知的模型功能。')
  const next = { ...choices }
  if (choice === null) {
    delete next[feature]
  } else {
    if (typeof choice?.connection !== 'string' || typeof choice.model !== 'string' || choice.model.trim() !== choice.model)
      throw Error('请选择提供商和模型。')
    next[feature] = { connection: choice.connection, model: choice.model }
    if (!featureConnection(rows, next, feature)) throw Error('此连接或模型不可用，请重新选择。')
  }
  return next
}
