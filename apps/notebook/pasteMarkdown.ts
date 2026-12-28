import MarkdownIt from 'markdown-it'
import type { Editor } from '@tiptap/core'
import { DOMParser } from '@tiptap/pm/model'
import { notebookLinks, webLink } from './markdownLink.ts'

const md = new MarkdownIt({ html: false, breaks: true }).disable('image')
md.use(notebookLinks)
function formula(type: string, text: string) {
  const tag = type === 'inlineMath' ? 'span' : 'div'
  return '<' + tag + ' data-formula="' + type + '" data-source="' + md.utils.escapeHtml(text) + '"></' + tag + '>'
}
md.inline.ruler.before('escape', 'math', (state, silent) => {
  if (state.src[state.pos] !== '$') return false
  const match = /^\$([^\s$](?:[^$\n]*[^\s$])?)\$(?!\d)/.exec(state.src.slice(state.pos))
  if (!match) return false
  if (!silent) state.push('math', '', 0).content = match[1]
  state.pos += match[0].length
  return true
})
md.renderer.rules.math = (tokens, i) => formula('inlineMath', tokens[i].content)
md.block.ruler.before('fence', 'displaymath', (state, start, end, silent) => {
  const line = (i: number) => state.src.slice(state.bMarks[i] + state.tShift[i], state.eMarks[i]).trimEnd()
  if (!line(start).startsWith('$$')) return false
  let last = start
  while (last < end && !(last === start ? line(last).slice(2) : line(last)).endsWith('$$')) last++
  if (last === end) return false
  if (silent) return true
  state.push('displaymath', '', 0).content = state.getLines(start, last + 1, state.blkIndent, false).trim().slice(2, -2).trim()
  state.line = last + 1
  return true
}, { alt: ['paragraph'] })
md.renderer.rules.displaymath = (tokens, i) => formula('blockMath', tokens[i].content)
const fence = md.renderer.rules.fence!
md.renderer.rules.fence = (tokens, i, ...rest) => {
  const token = tokens[i]
  if (/^mermaid$/i.test(token.info.trim())) return formula('mermaid', token.content.trim())
  token.content = token.content.replace(/\n$/, '')
  return fence(tokens, i, ...rest)
}

export function markdownHTML(text: string) {
  if (!text.trim()) return
  const tokens = md.parse(text, {})
  const structured = tokens.some(token => !['paragraph_open', 'paragraph_close', 'inline'].includes(token.type) ||
    token.children?.some(child => !['text', 'softbreak', 'hardbreak'].includes(child.type)))
  if (structured) return md.renderer.render(tokens, md.options, {})
}

export function pasteMarkdown(editor: Editor, data: DataTransfer) {
  if (editor.isActive('codeBlock') || editor.isActive('code')) return false
  const html = data.getData('text/html')
  if (html.includes('data-pm-slice')) return false
  const text = data.getData('text/markdown') || data.getData('text/plain')
  if (webLink(text.trim()) && !/\s/.test(text.trim()) && !editor.state.selection.empty)
    return editor.commands.setLink({ href: text.trim() })
  const rendered = markdownHTML(text)
  if (!rendered) return false
  const dom = document.createElement('div')
  dom.innerHTML = rendered
  for (const ul of dom.querySelectorAll('ul')) {
    const rows = Array.from(ul.children)
    if (!rows.some(li => /^\[[ xX]\]\s/.test(li.textContent.trimStart()))) continue
    ul.setAttribute('data-type', 'taskList')
    for (const li of rows) {
      const first = (li.querySelector(':scope > p') ?? li).firstChild
      const match = first?.nodeType === 3 && first.textContent?.match(/^\s*\[([ xX])\]\s/)
      li.setAttribute('data-type', 'taskItem')
      li.setAttribute('data-checked', String(!!match && match[1] !== ' '))
      if (match) first.textContent = first.textContent!.slice(match[0].length)
    }
  }
  const doc = DOMParser.fromSchema(editor.schema).parse(dom)
  const content = doc.childCount === 1 && doc.firstChild?.type.name === 'paragraph' ? doc.firstChild.content : doc.content
  return editor.commands.insertContent(content)
}
