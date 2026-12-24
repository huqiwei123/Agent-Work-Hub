import { boardFromArgs } from './draft.ts'

// One level per tab or pair of spaces. Keep sibling order from the outline.
export function outlineMap(title: string, text: string) {
  const parents: number[] = [1], nodes = [title], links: string[] = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    const indent = line.match(/^[ \t]*/)![0].replaceAll('\t', '  ').length
    const level = indent / 2
    if (!parents[level]) throw Error('每层用两个空格或一个 Tab 缩进，不能跳级。')
    nodes.push(line.trim())
    links.push(parents[level] + '>' + nodes.length)
    parents.length = level + 1
    parents.push(nodes.length)
  }
  return boardFromArgs({ title, kind: '思维导图', nodes: nodes.join('\n'), links: links.join('\n'), style: '简洁' })
}
