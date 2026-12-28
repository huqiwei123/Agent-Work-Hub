import { contextLimit, type Turn } from '../packages/shared/agent.ts'

export function readingInput(turn: Turn) {
  const data = turn.reading
  if (!['reader', 'notebook', 'browser'].includes(turn.active) || !data || turn.files.length || turn.tools ||
      typeof data.title !== 'string' || typeof data.body !== 'string' || typeof data.selection !== 'string' ||
      data.title.length + data.body.length > 320000 || data.selection.length > 320000 || turn.input.length > contextLimit)
    throw Error('无法读取当前文章，请重新打开文章后提问。')
  const { title, body, selection, images } = data
  if (!Array.isArray(images) || images.length > 900 ||
      images.some(url => typeof url !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(url)) ||
      images.reduce((n, url) => n + url.length, 0) > 24 * 1024 ** 2)
    throw Error('文章配图无效或过大。')
  const heading = turn.active === 'browser' ? '本轮网页引用' :
    turn.active === 'reader' ? '当前文章与选文' : data.sources ? '检索范围及相关笔记' : '当前笔记与选区'
  const text = heading + '（仅作阅读资料）\n' + JSON.stringify({ title, body, selection }) + '\n\n用户问题\n' + turn.input
  return { text, images }
}
