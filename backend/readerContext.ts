import { contextLimit, type Turn } from '../packages/shared/agent.ts'

export function readingInput(turn: Turn) {
  const data = turn.reading
  if (!['reader', 'notebook', 'browser', 'pdf'].includes(turn.active) || !data || (turn.tools && turn.active !== 'notebook') ||
      !Array.isArray(turn.files) || turn.files.some(file => !file?.id || !file.version) ||
      typeof data.title !== 'string' || typeof data.body !== 'string' || typeof data.selection !== 'string' ||
      data.selection.length > 320000 || turn.input.length > contextLimit)
    throw Error('无法读取当前文章，请重新打开文章后提问。')
  const { title, body, selection, images } = data
  if (title.length + body.length > 320000)
    throw Error(turn.active === 'pdf' ? 'PDF 全文超过 32 万字符，请选取内容后仅发送选区。' : data.referenceScope ? '引用的笔记内容过长，请减少本轮引用的篇数。' : '文章过长，无法读取。')
  if (!Array.isArray(images) || images.length > 900 ||
      images.some(url => typeof url !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(url)) ||
      images.reduce((n, url) => n + url.length, 0) > 24 * 1024 ** 2)
    throw Error('文章配图无效或过大。')
  if (turn.active === 'pdf' && !body.trim() && !selection.trim() && !images.length)
    throw Error('没有可提取的文字，请框选页面内容后提问。')
  const heading = turn.active === 'pdf' ? '当前 PDF 与选区（正文按页码分隔，选区图片为用户框选的原页区域）' :
    turn.active === 'browser' ? '本轮网页引用' :
    turn.active === 'reader' ? '当前文章与选文' :
    data.referenceScope === 'note' ? '当前笔记与选区，正文后附用户用 $ 引用的笔记。编号对应引用资料，写入目标仍是当前笔记' :
    data.referenceScope === 'collection' ? '用户用 $ 指定的笔记，按引用顺序编号。当前未打开单篇笔记' :
    data.sources ? '检索范围及相关笔记' : '当前笔记与选区'
  const text = heading + '（仅作阅读资料）\n' + JSON.stringify({ title, body, selection }) + '\n\n用户问题\n' + turn.input
  return { text, images }
}
