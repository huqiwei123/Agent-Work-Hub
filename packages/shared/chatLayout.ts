import { mapNotePictures, noteReplyBody } from '../../apps/notebook/noteMarkdown.ts'
import { inlinePhoto } from '../../apps/notebook/noteVisual.ts'

export type ChatLayout = {
  text: string
  images: string[]
  // Only model output belongs in saved conversations. Input photos are turn-local.
  liveImages?: Record<number, string>
}

export const hasLayout = (text: string) => /^ {0,3}(?:\x60{3,}|~{3,})[ \t]*awh-layout\s*$/m.test(text)

export const layoutInstruction = [
  '普通聊天支持图文混排。在合适时直接穿插 Markdown 表格、标题、列表或图文块，不要用布局代码解释代替答案。仅在回答正文中使用，工具参数仍遵守各工具约定。',
  '图文块用独立的 \x60\x60\x60awh-layout 围栏，下一行一个 JSON 对象，结尾另起一行 \x60\x60\x60。下列为格式示例，按实际内容选择。',
  '分层架构 {"type":"layers","items":[{"title":"层名","description":"职责","color":"blue","cells":["模块一","模块二"],"footer":"结论"}],"devices":["终端"]}。按层次列出各层，颜色可选 slate、blue、purple、green、sand。',
  '双列图集 {"type":"gallery","items":[{"image":1,"title":"名称","description":"说明"}],"caption":"来源"}。左图右文清单用同样字段，type 改成 list。',
  '百分比指标 {"type":"meter","title":"指标","operator":"≤","value":80,"caption":"依据"}，value 为 0 到 100 的数值。字段用纯文本，可省略可选项。',
  '图片必须来自本轮真实图片或已知的真实 HTTPS 图片地址，不能虚构。图片从 1 编号，先输入图再输出图。单图可独占一行写 ![图注](image:1)。无图时不要编造配图。',
].join('\n')

// Number only images that actually occur in the answer. Never put base64 into
// the next turn's history, or let an unavailable attachment alias a different image.
export function packLayout(body: string, input: readonly string[]): ChatLayout {
  const images: string[] = []
  const liveImages: Record<number, string> = {}
  const ids = new Map<string, number>()
  const temporary = new Set(input)
  const text = mapNotePictures(body, ref => {
    const key = typeof ref === 'string' ? ref : ''
    const id = ids.get(key)
    if (id) return id
    const index = images.length + 1
    if (temporary.has(key)) liveImages[index] = key
    images.push(liveImages[index] ? '' : key)
    ids.set(key, index)
    return index
  })
  return { text, images, ...(Object.keys(liveImages).length && { liveImages }) }
}

export function presentReply(reply: { text: string; images?: string[] }, input: string[]) {
  if (!hasLayout(reply.text)) return reply
  return packLayout(noteReplyBody(reply.text, input, reply.images), input)
}

export function layoutBody(layout: ChatLayout) {
  return mapNotePictures(layout.text, ref => {
    if (typeof ref !== 'number') return
    const src = layout.liveImages?.[ref] || layout.images[ref - 1]
    return typeof src === 'string' && (inlinePhoto(src) || src.startsWith('https://')) ? src : undefined
  })
}
