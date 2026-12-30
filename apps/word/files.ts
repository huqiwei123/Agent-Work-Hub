import type { JSONContent } from '@tiptap/core'
import { strFromU8 } from 'fflate'
import { archive } from '../../packages/office/archive'

export const blank = (): JSONContent => ({ type: 'doc', content: [{ type: 'paragraph' }] })
const child = (el: Element | undefined, name: string) => el && [...el.children].find(c => c.localName === name)
const attr = (el?: Element, key = 'val') => el?.getAttribute('w:' + key) ?? ''
const val = (el: Element | undefined, key: string) => attr(child(el, key))
const hex = (color: string) => /^[0-9a-f]{6}$/i.test(color) ? '#' + color : null
const rels = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const elements = (el: Element | Document, tag: string) => [...el.getElementsByTagNameNS('*', tag)]
function xml(input: Uint8Array) {
  const doc = new DOMParser().parseFromString(strFromU8(input), 'application/xml')
  if (doc.doctype || doc.querySelector('parsererror')) throw Error('文档结构无效')
  return doc
}
function dataUrl(bytes: Uint8Array, type: string) {
  let value = ''
  for (let i = 0; i < bytes.length; i += 16384) value += String.fromCharCode(...bytes.subarray(i, i + 16384))
  return 'data:image/' + type + ';base64,' + btoa(value)
}
export async function openFile(name: string, bytes: Uint8Array): Promise<JSONContent> {
  if (/\.txt$/i.test(name)) {
    return { type: 'doc', content: new TextDecoder().decode(bytes).split(/\r?\n/).map(text =>
      ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] })) }
  }
  const files = archive(bytes, 'word/document.xml', p => /^word\/(document.xml|numbering.xml|styles.xml|_rels\/document.xml.rels|media\/[^/]+)$/.test(p))
  const body = elements(xml(files['word/document.xml']), 'body')[0]
  if (!body) throw Error('文档缺少正文。')
  const links = new Map<string,string>()
  const relationships = files['word/_rels/document.xml.rels']
  if (relationships) for (const rel of elements(xml(relationships), 'Relationship'))
    links.set(rel.getAttribute('Id')!, rel.getAttribute('Target') ?? '')
  const styles = new Map<string,string>()
  if (files['word/styles.xml']) for (const s of elements(xml(files['word/styles.xml']), 'style'))
    styles.set(attr(s, 'styleId'), val(s, 'name'))
  const ordered = new Set<string>()
  if (files['word/numbering.xml']) {
    const numbering = xml(files['word/numbering.xml'])
    const ids = new Set(elements(numbering, 'abstractNum').filter(n => val(child(n,'lvl'),'numFmt') !== 'bullet')
      .map(n => attr(n,'abstractNumId')))
    for (const n of elements(numbering, 'num')) if (ids.has(val(n,'abstractNumId'))) ordered.add(attr(n,'numId'))
  }
  function paragraph(p: Element): JSONContent {
    const props = child(p, 'pPr')
    const style = val(props,'pStyle')
    const heading = /^(?:heading|标题)\s*([1-6])/i.exec(styles.get(style) || style)
    const align = val(props,'jc')
    const spacing = child(props,'spacing')
    const line = Number(attr(spacing,'line')) / 240
    const lineHeight = line >= 0.5 && line <= 6 && ['','auto'].includes(attr(spacing,'lineRule')) ? String(line) : null
    const content: JSONContent[] = []
    for (const r of elements(p, 'r')) {
      const format = child(r,'rPr')
      const marks: NonNullable<JSONContent['marks']> = []
      for (const [key, type] of [['b','bold'], ['i','italic'], ['u','underline'], ['strike','strike']]) {
        if (child(format,key) && !['0','none','false'].includes(val(format,key))) marks.push({ type })
      }
      const size = Number(val(format,'sz')) / 2
      const fonts = child(format,'rFonts')
      const family = attr(fonts,'eastAsia') || attr(fonts,'ascii')
      const color = hex(val(format,'color'))
      if (size || color || family || lineHeight) marks.push({ type: 'textStyle', attrs: {
        fontSize: size && size <= 200 ? size + 'pt' : null, color, lineHeight,
        fontFamily: /^[\p{L}\d _-]{1,80}$/u.test(family) ? family : null,
      } })
      const bg = hex(attr(child(format,'shd'),'fill'))
      if (bg || val(format,'highlight')) marks.push({ type:'highlight', attrs:{ color:bg || '#fff09c' } })
      const href = links.get(r.parentElement?.getAttributeNS(rels, 'id') ?? '')
      if (href && /^https?:\/\//i.test(href)) marks.push({ type:'link', attrs:{ href } })
      for (const item of r.children) {
        if (item.localName === 't' && item.textContent) content.push({ type:'text', text:item.textContent, marks })
        if (item.localName === 'tab') content.push({ type:'text', text:'\t' })
        if (item.localName === 'br') content.push({ type:'hardBreak' })
        if (item.localName === 'drawing') {
          const target = links.get(elements(item,'blip')[0]?.getAttributeNS(rels,'embed') ?? '')
          const type = target?.match(/^media\/[^/]+\.(png|jpe?g|gif)$/i)?.[1]
          const image = files['word/' + target]
          if (image && type) {
            const size = elements(item, 'extent')[0]
            content.push({ type:'image', attrs:{ src:dataUrl(image, type), width:Math.round(Number(size?.getAttribute('cx')) / 9525) || null } })
          }
        }
      }
    }
    return { type:heading ? 'heading' : 'paragraph', attrs: {
      level: heading ? Number(heading[1]) : undefined,
      textAlign: align === 'both' ? 'justify' : ['left','center','right'].includes(align) ? align : null,
    }, content }
  }
  function blocks(parent: Element): JSONContent[] {
    const content: JSONContent[] = []
    for (const el of parent.children) {
      if (el.localName === 'p') {
        const p = paragraph(el)
        const num = val(child(child(el,'pPr'),'numPr'),'numId')
        if (num && num !== '0') {
          const type = ordered.has(num) ? 'orderedList' : 'bulletList'
          if (content.at(-1)?.type !== type) content.push({ type, content:[] })
          content.at(-1)!.content!.push({ type:'listItem', content:[{ ...p, type:'paragraph' }] })
        } else content.push(p)
      }
      if (el.localName === 'tbl') {
        const rows = [...el.children].filter(row => row.localName === 'tr').map(row => ({
          type:'tableRow', content:[...row.children].filter(cell => cell.localName === 'tc').map(tc => ({
            type:'tableCell', attrs:{ colspan: Math.min(100, Number(val(child(tc,'tcPr'),'gridSpan')) || 1) },
            content:blocks(tc),
          })),
        }))
        if (rows.length) content.push({ type:'table', content:rows })
      }
    }
    return content.length ? content : [{ type:'paragraph' }]
  }
  return { type:'doc', content:blocks(body) }
}
