import type { JSONContent } from '@tiptap/core'
import { strFromU8 } from 'fflate'
import { archive } from '../../packages/office/archive'
import { millimeters, pageLayout, paperFor } from './layout'
import { amount,attr,child,elements,enabled,hex,val,wordStyles } from './styles'
import type { CommentInfo } from './comments'

export const blank = (): JSONContent => ({ type: 'doc', content: [{ type: 'paragraph' }] })
const rels = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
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
  const legacy = /\.doc$/i.test(name)
  // Some exports use a .doc suffix for an actual DOCX archive.
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4
  if (/\.txt$/i.test(name) || (legacy && !zip)) {
    const body = legacy ? (await import('./legacy')).legacyText(bytes) : new TextDecoder().decode(bytes)
    return { type:'doc', content:body.split(/\r\n?|\n/).flatMap(line => line.split('\f').flatMap((text,i) =>
      [...(i ? [{type:'pageBreak'}] : []),{ type:'paragraph',content:text ? [{type:'text',text}] : [] }])) }
  }
  const files = archive(bytes, 'word/document.xml', p => /^word\/(document\.xml|numbering\.xml|styles\.xml|theme\/theme1\.xml|comments\.xml|(?:header|footer)\d+\.xml|_rels\/document\.xml\.rels|media\/[^/]+)$/.test(p))
  const body = elements(xml(files['word/document.xml']), 'body')[0]
  if (!body) throw Error('文档缺少正文。')
  const links = new Map<string,string>()
  const relationships = files['word/_rels/document.xml.rels']
  if (relationships) for (const rel of elements(xml(relationships), 'Relationship'))
    links.set(rel.getAttribute('Id')!, rel.getAttribute('Target') ?? '')
  const section = child(body,'sectPr')
  const size = child(section,'pgSz')
  const margin = child(section,'pgMar')
  function runningText(kind:'header'|'footer') {
    const references = [...(section?.children ?? [])].filter(c=>c.localName===kind+'Reference')
    const id = (references.find(n=>attr(n,'type')==='default') ?? references[0])?.getAttributeNS(rels,'id')
    const target = id && links.get(id)
    const source = target && /^(?:header|footer)\d+\.xml$/.test(target) && files['word/'+target]
    if (!source) return { text:'',numbers:false }
    const doc = xml(source)
    let inPage = false,numbers = false
    const parts:string[] = []
    for (const el of doc.getElementsByTagName('*')) {
      if (el.localName==='instrText' && /\bPAGE\b/i.test(el.textContent ?? '')) inPage=numbers=true
      if (el.localName==='fldSimple' && /\bPAGE\b/i.test(attr(el,'instr'))) numbers=true
      if (el.localName==='fldChar' && attr(el,'fldCharType')==='end') inPage=false
      if (el.localName==='t' && !inPage) {
        const field = el.parentElement?.parentElement
        if (field?.localName!=='fldSimple' || !/\bPAGE\b/i.test(attr(field,'instr'))) parts.push(el.textContent ?? '')
      }
    }
    return {text:parts.join('').trim(),numbers}
  }
  const footer = runningText('footer')
  const side = (key:string)=>attr(margin,key) ? millimeters(Number(attr(margin,key))) : undefined
  const page = pageLayout({
    landscape:attr(size,'orient')==='landscape' || Number(attr(size,'w'))>Number(attr(size,'h')),
    paper:paperFor(Number(attr(size,'w')),Number(attr(size,'h'))),
    top:side('top'),bottom:side('bottom'),left:side('left'),right:side('right'),
    header:runningText('header').text,footer:footer.text,pageNumbers:footer.numbers,
  })
  const styles = wordStyles(files['word/styles.xml'] && xml(files['word/styles.xml']),
    files['word/theme/theme1.xml'] && xml(files['word/theme/theme1.xml']))
  const annotations = new Map<string,CommentInfo>()
  const openComments = new Set<string>()
  if (files['word/comments.xml']) for (const el of elements(xml(files['word/comments.xml']),'comment')) {
    const id = attr(el,'id')
    const text = elements(el,'p').map(p=>elements(p,'t').map(t=>t.textContent).join('')).join('\n').trim()
    if (id && text) annotations.set(id,{id,text,author:attr(el,'author'),date:attr(el,'date')})
  }
  const ordered = new Set<string>()
  if (files['word/numbering.xml']) {
    const numbering = xml(files['word/numbering.xml'])
    const ids = new Set(elements(numbering, 'abstractNum').filter(n => val(child(n,'lvl'),'numFmt') !== 'bullet')
      .map(n => attr(n,'abstractNumId')))
    for (const n of elements(numbering, 'num')) if (ids.has(val(n,'abstractNumId'))) ordered.add(attr(n,'numId'))
  }
  function paragraph(p: Element,format:ReturnType<typeof styles.paragraph>): JSONContent {
    const content: JSONContent[] = []
    for (const r of p.getElementsByTagName('*')) {
      if (r.localName==='commentRangeStart') {
        const id = attr(r,'id')
        if (annotations.has(id)) openComments.add(id)
      } else if (r.localName==='commentRangeEnd') openComments.delete(attr(r,'id'))
      if (r.localName!=='r') continue
      const marks = styles.run(r,format.run)
      for (const id of openComments) marks.push({type:'wordComment',attrs:{...annotations.get(id)}})
      const href = links.get(r.parentElement?.getAttributeNS(rels, 'id') ?? '')
      if (href && /^https?:\/\//i.test(href)) marks.push({ type:'link', attrs:{ href } })
      for (const item of r.children) {
        if (item.localName === 't' && item.textContent) content.push({ type:'text', text:item.textContent, marks })
        if (item.localName === 'tab') content.push({ type:'text', text:'\t' })
        if (item.localName === 'noBreakHyphen') content.push({type:'text',text:'\u2011',marks})
        if (item.localName === 'softHyphen') content.push({type:'text',text:'\u00ad',marks})
        if (item.localName === 'br' || item.localName==='cr') content.push({ type:attr(item,'type')==='page' ? 'pageBreak' : 'hardBreak' })
        if (item.localName === 'drawing') {
          const target = links.get(elements(item,'blip')[0]?.getAttributeNS(rels,'embed') ?? '')
          const type = target?.match(/^media\/[^/]+\.(png|jpe?g|gif)$/i)?.[1]
          const image = files['word/' + target]
          if (image && type) {
            const size = elements(item, 'extent')[0]
            const alt = elements(item,'docPr')[0]?.getAttribute('descr') ?? ''
            content.push({ type:'image', attrs:{ src:dataUrl(image, type),alt,width:Math.round(Number(size?.getAttribute('cx')) / 9525) || null } })
          }
        }
      }
    }
    return {type:format.attrs.level ? 'heading' : 'paragraph', attrs:format.attrs,content}
  }
  function blocks(parent: Element): JSONContent[] {
    const content: JSONContent[] = []
    const lists: {node:JSONContent; id:string}[] = []
    for (const el of parent.children) {
      if (el.localName === 'p') {
        const format = styles.paragraph(el)
        const p = paragraph(el,format)
        const numPr = format.props.element('numPr')
        const num = val(numPr,'numId')
        if (enabled(format.props.element('pageBreakBefore')) && parent===body && content.length) content.push({type:'pageBreak'})
        if (num && num !== '0') {
          const type = ordered.has(num) ? 'orderedList' : 'bulletList'
          const depth = Math.min(lists.length,8,Math.max(0,parseInt(val(numPr,'ilvl')) || 0))
          lists.length = Math.min(lists.length,depth+1)
          if (lists[depth]?.id !== num || lists[depth].node.type!==type) {
            const list = {type,content:[]}
            const target = depth ? lists[depth-1].node.content!.at(-1)!.content! : content
            target.push(list)
            lists[depth] = {node:list,id:num}
          }
          const items = p.content?.map(n=>n.type==='pageBreak' ? {type:'hardBreak'} : n)
          lists[depth].node.content!.push({type:'listItem',content:[{...p,type:'paragraph',content:items}]})
        } else {
          lists.length = 0
          if (!p.content?.some(n=>n.type==='pageBreak')) { content.push(p); continue }
          const part:JSONContent[] = []
          for (const node of p.content) {
            if (node.type!=='pageBreak') part.push(node)
            else if (parent!==body) part.push({type:'hardBreak'})
            else {
              if (part.length) content.push({...p,content:part.splice(0)})
              content.push(node)
            }
          }
          if (part.length) content.push({...p,content:part})
        }
      }
      if (el.localName === 'tbl') {
        lists.length = 0
        const rows:JSONContent[] = []
        const widths = [...(child(el,'tblGrid')?.children ?? [])].map(col=>Math.round(Number(attr(col,'w'))/15))
        let pending = new Map<number,JSONContent>()
        for (const row of [...el.children].filter(n=>n.localName==='tr')) {
          const props = child(row,'trPr')
          const isHeader = enabled(child(props,'tblHeader'))
          const rowHeight = amount(child(props,'trHeight'),'val',15,1400)
          const cells:JSONContent[] = []
          const next = new Map<number,JSONContent>()
          let col = 0
          for (const tc of [...row.children].filter(n=>n.localName==='tc')) {
            const style = child(tc,'tcPr')
            const span = Math.max(1,Math.min(100,parseInt(val(style,'gridSpan')) || 1))
            const merge = child(style,'vMerge')
            const previous = pending.get(col)
            if (merge && attr(merge)!=='restart' && previous && previous.attrs?.colspan===span) {
              previous.attrs.rowspan++
              next.set(col,previous)
            } else {
              const sizes = widths.slice(col,col+span)
              const align = val(style,'vAlign')
              const cell:JSONContent = {
                type:isHeader ? 'tableHeader' : 'tableCell',
                attrs:{ colspan:span,rowspan:1,fill:hex(attr(child(style,'shd'),'fill')),
                  vertical:align==='center' ? 'middle' : align==='bottom' ? 'bottom' : null,
                  colwidth:sizes.length===span && sizes.every(w=>w>0 && w<4000) ? sizes : null },
                content:blocks(tc),
              }
              cells.push(cell)
              if (merge) next.set(col,cell)
            }
            col += span
          }
          if (cells.length || next.size) rows.push({type:'tableRow',attrs:{rowHeight},content:cells})
          pending = next
        }
        if (rows.length) content.push({ type:'table', content:rows })
      }
    }
    return content.length ? content : [{ type:'paragraph' }]
  }
  return { type:'doc',attrs:{page},content:blocks(body) }
}
