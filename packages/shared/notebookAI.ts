export const writingGroups = {
  编辑: ['优化写作', '修复拼写与语法', '缩短内容', '扩展内容', '简化表达'],
  语气: ['专业', '口语化', '友好', '自信', '直截了当', '学术'],
  翻译: ['简体中文', '繁體中文', '英语', '日语', '韩语', '法语', '德语', '西班牙语', '意大利语', '葡萄牙语', '俄语', '阿拉伯语'],
  生成: ['继续写作', '总结', '解释', '生成标题', '提取关键词'],
  'AI 百宝箱': ['转为列表', '转为表格', '转为 Canvas', '生成 Frontmatter'],
}
export const complete = '触发 AI 行内补全'
export const custom = 'AI 自定义改写'
export const coverAction = 'AI 生成笔记封面'
export const emojiAction = 'AI 生成笔记表情'
export const stickerAction = 'AI 生成静态贴图'
export const gifStickerAction = 'AI 生成动态贴图'
export const noImageCapability = '模型没有生图能力'
export const smartLayout = '智能排版'
export const layoutModes = ['仅整理格式', '优化排版', '深度整理'] as const
export type LayoutMode = typeof layoutModes[number]
export type WritingRequest = {
  id: string
  action: string
  text: string
  instruction?: string
  suffix?: string
  purpose?: 'coverText' | 'tags' | 'links'
}
export function notebookFeature({ action, purpose }: Pick<WritingRequest, 'action' | 'purpose'>) {
  if (action === coverAction) return 'cover'
  if (action === stickerAction) return 'sticker'
  if (action === gifStickerAction) return 'gifSticker'
  if (action === emojiAction) return 'emoji'
  if (action === complete) return 'complete'
  if (layoutModes.some(mode => mode === action)) return 'layout'
  if (writingGroups.翻译.includes(action)) return 'translate'
  if (action === custom && (purpose === 'coverText' || purpose === 'tags' || purpose === 'links')) return purpose
  return 'writing'
}
export type AutoCoverRequest = {
  id: string
  text: string
  style?: string
  online?: boolean
  mode: 'model' | 'code'
  options: Record<'richness' | 'composition' | 'palette' | 'technique' | 'mood', string>
}
