import type { Block, Link } from '../../packages/sdk/article.ts'

const prose = (b: Block) => b.kind !== 'image' && b.kind !== 'code' && b.kind !== 'video'
const englishWords = new Set((
  'the a an in of to for with by and or but from as at is am are was were be being been can will would should has have had ' +
  'it its they their we our you your this that these there on what how why when which who where about more new now not than ' +
  'through into using use build building introducing released release model models learning language agents hello world ' +
  'open source system data research performance faster improved update introduces launches developers training tools support'
).split(' '))
export function isEnglish(title: string, blocks: Block[]) {
  const body = blocks.filter(prose).map(b => b.text).join(' ').slice(0, 8000)
  const text = (body.trim() || title).replace(/https?:\/\/\S+|\S+@\S+/g, '')
  const latin = text.match(/[a-z]/gi)?.length ?? 0
  if (latin < 8 || latin < (text.match(/\p{L}/gu)?.length ?? 0) * .8) return false
  const words = text.toLowerCase().match(/[a-z]+/g) || []
  const common = words.filter(w => englishWords.has(w))
  return common.length >= Math.max(words.length < 8 ? 1 : 2, words.length * .07)
}

// Keep link targets local. Only numbered spans around the visible labels go to the model.
export function translationPlan(title: string, blocks: Block[]) {
  const texts: string[] = []
  function add(text: string, links: Link[] = []) {
    if (!/[a-z]/i.test(text)) return
    for (let i = links.length - 1; i >= 0; i--) {
      const { start, end } = links[i]
      text = text.slice(0, start) + '⟦' + i + '⟧' + text.slice(start, end) + '⟦/' + i + '⟧' + text.slice(end)
    }
    return texts.push(text.trim()) - 1
  }
  const heading = add(title)
  const spans = blocks.map(b => prose(b) ? add(b.text, b.links) : undefined)
  return { texts, heading, spans }
}

export function translatedArticle(title: string, blocks: Block[], plan: ReturnType<typeof translationPlan>, rows: string[]) {
  // Older caches stored multiple rows for paragraphs longer than 3,000 characters.
  let extra = 0
  function read(index: number | undefined, source: string) {
    if (index === undefined) return
    if (rows.length === plan.texts.length) return rows[index]
    const start = index + extra
    while (source.length > 3000) {
      const sentence = source.lastIndexOf('. ', 2900)
      const space = source.lastIndexOf(' ', 2900)
      source = source.slice(sentence > 1400 ? sentence + 1 : space > 0 ? space : 2900)
      extra++
    }
    return rows.slice(start, index + extra + 1).join('')
  }
  return {
    title: read(plan.heading, title) || title,
    blocks: blocks.map((block, i): Block => {
      const raw = read(plan.spans[i], block.text)
      if (!raw) return block
      const links: Link[] = []
      let text = '', at = 0
      for (const match of raw.matchAll(/⟦(\d+)⟧([\s\S]*?)⟦\/\1⟧/g)) {
        text += raw.slice(at, match.index)
        const href = block.links?.[Number(match[1])]?.href
        if (href) links.push({ start: text.length, end: text.length + match[2].length, href })
        text += match[2]
        at = match.index + match[0].length
      }
      return { kind: block.kind, text: text + raw.slice(at), links }
    }),
  }
}
