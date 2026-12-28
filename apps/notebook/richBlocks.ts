import { Node, nodeInputRule, type NodeViewRendererProps } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { AlignCenter, AlignLeft, AlignRight } from 'lucide-vue-next'
import { h, render } from 'vue'
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details'
import { Color, TextStyle } from '@tiptap/extension-text-style'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import { mediaKey } from '../../packages/shared/creative'

export const sources = { inlineMath: '行内公式', blockMath: '公式块', mermaid: 'Mermaid 图表' }
export type SourceType = keyof typeof sources

const alignments = [
  ['left', '靠左', AlignLeft], ['center', '居中', AlignCenter], ['right', '靠右', AlignRight],
] as const

export function mediaAlignAttribute(fallback: 'left' | 'center') {
  const valid = (value: unknown) => alignments.find(([key]) => key === value)?.[0] ?? fallback
  return {
    default: fallback,
    parseHTML: (el: HTMLElement) => valid(el.dataset.mediaAlign),
    renderHTML: (attrs: Record<string, unknown>) => ({ 'data-media-align': valid(attrs.mediaAlign) }),
  }
}

export function mediaControls(dom: HTMLElement, { editor, node, getPos, view }: NodeViewRendererProps) {
  const bar = document.createElement('div')
  bar.className = 'media-align'
  bar.contentEditable = 'false'
  bar.setAttribute('role', 'group')
  bar.setAttribute('aria-label', node.type.name === 'photo' ? '图片对齐' : '图表对齐')
  bar.onmousedown = event => { event.preventDefault(); event.stopPropagation() }
  bar.onclick = event => event.stopPropagation()
  const buttons = alignments.map(([key, label, icon]) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.title = label
    button.setAttribute('aria-label', label)
    render(h(icon, { size: 16 }), button)
    button.onclick = () => {
      const pos = getPos()
      if (!editor.isEditable || pos === undefined || dom.dataset.mediaAlign === key ||
          view.state.doc.nodeAt(pos)?.type !== node.type) return
      view.dispatch(closeHistory(view.state.tr).setNodeAttribute(pos, 'mediaAlign', key))
    }
    bar.append(button)
    return button
  })
  dom.append(bar)
  function update(value: string) {
    dom.dataset.mediaAlign = value
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(alignments[i][0] === value)))
  }
  update(node.attrs.mediaAlign)
  return update
}

export function diagramWidth(value: unknown) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.min(100, Math.max(20, Math.round(n))) : 100
}

function diagramView(dom: HTMLElement, props: NodeViewRendererProps) {
  const { node, editor, getPos, view } = props
  const art = document.createElement('div')
  const grip = document.createElement('span')
  grip.className = 'diagram-grip'
  grip.title = '拖动调整图表宽度'
  dom.replaceChildren(art, grip)
  const updateAlignment = mediaControls(dom, props)
  art.textContent = node.attrs.source
  renderSource(art, 'mermaid', node.attrs.source).catch(() => {
    art.classList.add('source-error')
    art.textContent = '无法渲染 · ' + node.attrs.source
  })
  let width = diagramWidth(node.attrs.width)
  dom.style.width = width + '%'
  let drag: { x: number; pixels: number; pointer: number } | undefined
  grip.onpointerdown = event => {
    if (!editor.isEditable || event.button !== 0 || drag) return
    event.preventDefault()
    grip.setPointerCapture(event.pointerId)
    drag = { x: event.clientX, pixels: dom.getBoundingClientRect().width, pointer: event.pointerId }
  }
  grip.onpointermove = event => {
    if (drag?.pointer !== event.pointerId) return
    // Centered diagrams grow on both sides. Aligned diagrams keep one edge fixed.
    const factor = dom.dataset.mediaAlign === 'right' ? -1 : dom.dataset.mediaAlign === 'left' ? 1 : 2
    const next = width + factor * (event.clientX - drag.x) * width / drag.pixels
    dom.style.width = diagramWidth(Math.max(20, next)) + '%'
  }
  grip.onlostpointercapture = () => {
    drag = undefined
    dom.style.width = width + '%'
  }
  grip.onpointerup = event => {
    if (drag?.pointer !== event.pointerId || !editor.isEditable) return
    const pos = getPos()
    const next = parseInt(dom.style.width, 10)
    if (pos !== undefined && next !== width && view.state.doc.nodeAt(pos)?.type === node.type)
      view.dispatch(closeHistory(view.state.tr).setNodeAttribute(pos, 'width', next))
  }
  return {
    dom, ignoreMutation: () => true,
    stopEvent: (event: Event) => event.target === grip,
    update(next: typeof node) {
      if (next.type !== node.type || next.attrs.source !== node.attrs.source) return false
      updateAlignment(next.attrs.mediaAlign)
      width = diagramWidth(next.attrs.width)
      dom.style.width = width + '%'
      return true
    },
  }
}

export async function renderSource(el: HTMLElement, type: SourceType, source: string) {
  if (type !== 'mermaid') {
    katex.render(source, el, { displayMode: type === 'blockMath', trust: false, maxSize: 30, maxExpand: 1000 })
    return
  }
  if (source.length > 50000) throw Error('图表源码过长，请拆分图表')
  const { default: mermaid } = await import('mermaid')
  const { svg } = await mermaid.render('diagram' + crypto.randomUUID().replaceAll('-', ''), source)
  // Keep diagram markup and styles outside the editing document.
  const image = document.createElement('img')
  image.alt = 'Mermaid 图表'
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  await image.decode()
  el.replaceChildren(image)
}

function sourceNode(name: SourceType) {
  const inline = name === 'inlineMath'
  const tag = inline ? 'span' : 'div'
  return Node.create({
    name, group: inline ? 'inline' : 'block', inline, atom: true,
    addAttributes: () => ({ source: {
      default: '', parseHTML: el => el.getAttribute('data-source'), rendered: false,
    }, ...(name === 'mermaid' ? { mediaAlign: mediaAlignAttribute('center'), width: {
      default: 100,
      parseHTML: el => diagramWidth(el.dataset.diagramWidth),
      renderHTML: attrs => ({ 'data-diagram-width': diagramWidth(attrs.width), style: 'width:' + diagramWidth(attrs.width) + '%' }),
    } } : {}) }),
    parseHTML: () => [{ tag: tag + '[data-formula="' + name + '"]' }],
    renderText: ({ node }) => node.attrs.source,
    renderHTML: ({ node, HTMLAttributes }) => [tag, {
      ...HTMLAttributes, 'data-formula': name, 'data-source': node.attrs.source,
    }, node.attrs.source],
    addNodeView: () => props => {
      const { node } = props
      const dom = document.createElement(tag)
      dom.dataset.formula = name
      dom.title = sources[name] + ' · 点击编辑'
      if (name === 'mermaid') return diagramView(dom, props)
      dom.textContent = node.attrs.source
      renderSource(dom, name, node.attrs.source).catch(() => {
        dom.classList.add('source-error')
        dom.textContent = '无法渲染 · ' + node.attrs.source
      })
      return { dom, ignoreMutation: () => true }
    },
    addInputRules() {
      if (name === 'mermaid') return []
      return [nodeInputRule({
        find: inline ? /(?<![\\$])\$[^\s$](?:[^$\n]*[^\s$])?\$$/ : /^\$\$[^$\n]+\$\$$/,
        type: this.type, getAttributes: match => ({ source: match[0].slice(inline ? 1 : 2, inline ? -1 : -2).trim() }),
      })]
    },
  })
}

const Attachment = Node.create({
  name: 'attachment', group: 'block', atom: true,
  addAttributes: () => ({
    fileId: { default: '', rendered: false, parseHTML: el => el.dataset.fileId },
    name: { default: '', rendered: false, parseHTML: el => el.textContent },
  }),
  parseHTML: () => [{ tag: 'div[data-file-id]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', { ...HTMLAttributes, 'data-file-id': node.attrs.fileId }, node.attrs.name],
  renderText: ({ node }) => node.attrs.name,
  addNodeView: () => ({ node }) => {
    const dom = document.createElement('div')
    dom.className = 'note-attachment'
    const { fileId, name } = node.attrs
    const button = document.createElement('button')
    button.type = 'button'
    button.title = '在文件中心打开'
    button.textContent = name
    button.onclick = () => window.awh.request('open-note-file', fileId)
    dom.append(button)
    const video = /\.(mp4|mov|m4v|webm)$/i.test(name)
    if (mediaKey.test(fileId) && (video || /\.(mp3|wav|flac|m4a|aac|ogg|opus)$/i.test(name))) {
      const player = document.createElement(video ? 'video' : 'audio')
      player.controls = true
      player.preload = 'metadata'
      player.src = 'awh://app/attachment/' + fileId
      player.onerror = () => { button.title = '无法播放，请在文件中心检查附件' }
      dom.append(player)
    }
    return { dom, stopEvent: event => event.target !== dom, destroy: () => dom.querySelector('video,audio')?.removeAttribute('src') }
  },
})

export const richBlocks = [
  sourceNode('inlineMath'), sourceNode('blockMath'), sourceNode('mermaid'), Attachment,
  TextStyle, Color, DetailsContent, DetailsSummary,
  Details.configure({
    persist: true, openWithoutDelay: true,
    renderToggleButton({ element, isOpen }) {
      element.title = isOpen ? '收起内容' : '展开内容'
      element.setAttribute('aria-expanded', String(isOpen))
    },
  }),
]
