import type { JSONContent } from '@tiptap/core'
import {
  AlignmentType, CommentRangeEnd, CommentRangeStart, CommentReference, Document, ExternalHyperlink, HeadingLevel,
  ImageRun, LevelFormat, Packer, Paragraph,
  Footer, Header, HeightRule, LineRuleType, PageBreak, PageNumber, PageOrientation, Table, TableCell,
  TableLayoutType, TableRow, TextRun, VerticalAlign, WidthType, type ParagraphChild,
} from 'docx'
import { pageLayout, pageSize, paragraphLine, twips } from './layout.ts'
import type { CommentInfo } from './comments'

function color(value?: string) {
  if (!value) return
  const hex = value.match(/^#([0-9a-f]{6})$/i)
  if (hex) return hex[1]
  const rgb = value.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/)
  if (rgb) return rgb.slice(1).map(v => Number(v).toString(16).padStart(2,'0')).join('')
}
async function run(item: JSONContent, available:number): Promise<ParagraphChild> {
  if (item.type === 'hardBreak') return new TextRun({ break:1 })
  if (item.type === 'image') {
    const src = item.attrs?.src
    const type = /^data:image\/(png|jpe?g|gif);base64,/i.exec(src)?.[1]?.toLowerCase()
    if (!type) return new TextRun(item.attrs?.alt || '[图片]')
    const image = new Image()
    image.src = src
    await image.decode()
    const width = Math.min(Math.round(available), item.attrs?.width || image.naturalWidth)
    const height = Math.round(width * image.naturalHeight / image.naturalWidth)
    const data = Uint8Array.from(atob(src.split(',')[1]), char => char.charCodeAt(0))
    const alt = String(item.attrs?.alt || '')
    return new ImageRun({ data, type:type === 'png' || type === 'gif' ? type : 'jpg', transformation:{ width, height },
      altText:{ name:alt,description:alt,title:alt } })
  }
  const mark = (type: string) => item.marks?.find(m => m.type === type)
  const style = mark('textStyle')?.attrs
  const size = parseFloat(style?.fontSize)
  const bg = color(mark('highlight')?.attrs?.color) ?? color(style?.backgroundColor)
  const url = mark('link')?.attrs?.href
  const text = new TextRun({
    text:item.text, bold:mark('bold') ? true : undefined, italics:!!mark('italic'), strike:!!mark('strike'),
    superScript:!!mark('superscript'),subScript:!!mark('subscript'),
    underline:mark('underline') || url ? {} : undefined, color:color(style?.color),
    font:style?.fontFamily?.replace(/['"]/g, ''), size:size ? Math.round(size * (style?.fontSize.endsWith('px') ? 1.5 : 2)) : undefined,
    shading:bg ? { fill:bg } : undefined,
  })
  return url && /^https?:\/\//i.test(url) ? new ExternalHyperlink({ link:url, children:[text] }) : text
}

export async function toDocx(model: JSONContent) {
  const page = pageLayout(model.attrs?.page)
  const { bodyWidth } = pageSize(page)
  const annotations = new Map<string,{id:number;first:JSONContent;last:JSONContent;info:CommentInfo}>()
  function collect(node:JSONContent) {
    for (const mark of node.marks ?? []) {
      if (mark.type!=='wordComment' || !mark.attrs?.text || node.type!=='text') continue
      const info = mark.attrs as CommentInfo
      const existing = annotations.get(info.id)
      if (existing) existing.last = node
      else annotations.set(info.id,{id:annotations.size,first:node,last:node,info})
    }
    node.content?.forEach(collect)
  }
  collect(model)
  async function annotatedRun(item:JSONContent) {
    const marks = (item.marks ?? []).filter(m=>m.type==='wordComment')
    const children:ParagraphChild[] = []
    for (const mark of marks) {
      const note = annotations.get(mark.attrs?.id)
      if (note?.first===item) children.push(new CommentRangeStart(note.id))
    }
    children.push(await run(item,bodyWidth))
    for (const mark of marks.toReversed()) {
      const note = annotations.get(mark.attrs?.id)
      if (note?.last===item) children.push(new CommentRangeEnd(note.id),new TextRun({children:[new CommentReference(note.id)]}))
    }
    return children
  }
  const headings = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3,
    HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6]
  const alignments: Record<string, typeof AlignmentType[keyof typeof AlignmentType]> = {
    left: AlignmentType.LEFT, right: AlignmentType.RIGHT, center: AlignmentType.CENTER, justify: AlignmentType.JUSTIFIED,
  }
  let listId = 0
  async function build(parent: JSONContent, list?: string, depth = 0, instance?: number) {
    const parts: (Paragraph | Table)[] = []
    for (const node of parent.content ?? []) {
      if (node.type === 'table') {
        const rows: TableRow[] = []
        const widths = tableColumns(node,bodyWidth)
        const occupiedUntil:number[] = []
        for (const row of node.content ?? []) {
          const cells: TableCell[] = []
          const header = row.content?.every(c=>c.type==='tableHeader')
          let start = 0
          for (const cell of row.content ?? []) {
            // Tiptap omits cells covered by a row span. The DOCX writer will
            // insert their continuation cells, so count those columns here.
            while (occupiedUntil[start]>rows.length) start++
            const span = cell.attrs?.colspan ?? 1
            const width = widths.slice(start,start+span).reduce((sum,w)=>sum+w,0)
            const rowSpan = cell.attrs?.rowspan ?? 1
            if (rowSpan>1)
              for (let col=start;col<start+span;col++) occupiedUntil[col]=rows.length+rowSpan
            start += span
            const fill = color(cell.attrs?.fill) || (cell.type==='tableHeader' ? 'EDF3FC' : undefined)
            cells.push(new TableCell({ children:await build(cell),columnSpan:span,rowSpan:cell.attrs?.rowspan,
              width:width ? {size:width,type:WidthType.DXA} : undefined,
              verticalAlign:cell.attrs?.vertical==='bottom' ? VerticalAlign.BOTTOM :
                cell.attrs?.vertical==='middle' ? VerticalAlign.CENTER : VerticalAlign.TOP,
              shading:fill ? {fill} : undefined }))
          }
          const height = row.attrs?.rowHeight
          rows.push(new TableRow({children:cells,tableHeader:header,
            height:height ? {value:Math.round(height*15),rule:HeightRule.ATLEAST} : undefined}))
        }
        parts.push(new Table({ rows,columnWidths:widths,layout:TableLayoutType.FIXED,
          width:{size:widths.reduce((sum,w)=>sum+w,0),type:WidthType.DXA} }))
      } else if (node.type === 'pageBreak') {
        parts.push(new Paragraph({children:[new PageBreak()],spacing:{before:0,after:0,line:1,lineRule:LineRuleType.EXACT}}))
      } else if (node.type === 'orderedList' || node.type === 'bulletList') {
        const id = ++listId
        for (const item of node.content ?? []) parts.push(...await build(item, node.type, list ? Math.min(8,depth + 1) : depth, id))
      } else if (node.type === 'blockquote') {
        parts.push(...await build(node))
      } else {
        const line = paragraphLine(node)
        const a = node.attrs ?? {}
        const first = Math.round((a.firstLine ?? 0)*240)
        parts.push(new Paragraph({
          children:(await Promise.all((node.content ?? []).map(annotatedRun))).flat(),
          heading:node.type === 'heading' ? headings[node.attrs?.level - 1] : undefined,
          keepNext:a.keepNext || undefined, keepLines:a.keepLines || undefined,
          alignment:alignments[node.attrs?.textAlign],
          bullet:list === 'bulletList' ? { level:depth } : undefined,
          numbering:list === 'orderedList' ? { reference:'numbers', level:depth, instance } : undefined,
          indent:{ left:a.indent!=null ? Math.round(a.indent*20) : undefined,
            right:a.rightIndent!=null ? Math.round(a.rightIndent*20) : undefined,
            firstLine:first>0 ? first : undefined, hanging:first<0 ? -first : undefined },
          spacing:{line:a.linePoints ? Math.round(a.linePoints*20) : line ? Math.round(line*240) : undefined,
            lineRule:a.linePoints ? (a.atLeast ? LineRuleType.AT_LEAST : LineRuleType.EXACT) : line ? LineRuleType.AUTO : undefined,
            before:a.before!=null ? Math.round(a.before*20) : undefined,
            after:a.after!=null ? Math.round(a.after*20) : undefined},
        }))
      }
    }
    return parts
  }
  const portrait = pageSize({...page,landscape:false})
  const doc = new Document({
    comments:annotations.size ? {children:[...annotations.values()].map(({id,info})=>({
      id,author:info.author || '作者',date:info.date && Number.isFinite(Date.parse(info.date)) ? new Date(info.date) : undefined,
      children:info.text.split('\n').map(text=>new Paragraph({text})),
    }))} : undefined,
    styles:{default:{document:{ run:{font:'Microsoft YaHei',size:24}, paragraph:{spacing:{line:360,after:120}} }}},
    numbering:{ config:[{ reference:'numbers', levels:Array.from({ length:9 }, (_, level) => ({
      level, format:LevelFormat.DECIMAL, text:'%' + (level + 1) + '.', alignment:AlignmentType.LEFT,
      style:{ paragraph:{ indent:{ left:720 * (level + 1), hanging:360 } } },
    })) }] },
    sections:[{
      properties:{page:{
        size:{width:twips(portrait.width),height:twips(portrait.height),orientation:page.landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT},
        margin:{top:twips(page.top),bottom:twips(page.bottom),left:twips(page.left),right:twips(page.right),
          header:twips(page.top/2),footer:twips(page.bottom/2)},
      }},
      headers:page.header ? {default:new Header({children:[new Paragraph({text:page.header,alignment:AlignmentType.CENTER})]})} : undefined,
      footers:page.footer || page.pageNumbers ? {default:new Footer({children:[new Paragraph({
        alignment:AlignmentType.CENTER,
        children:[new TextRun({text:page.footer}),...(page.pageNumbers ?
          [new TextRun({children:[...(page.footer ? ['    '] : []),PageNumber.CURRENT]})] : [])],
      })]})} : undefined,
      children:await build(model),
    }],
  })
  return new Uint8Array(await (await Packer.toBlob(doc)).arrayBuffer())
}

function tableColumns(table:JSONContent,available:number) {
  const widths = (table.content?.[0]?.content ?? []).flatMap(cell =>
    Array.from({length:cell.attrs?.colspan ?? 1},(_,i) => Number(cell.attrs?.colwidth?.[i]) || 0))
  if (!widths.length) return [Math.round(available*15)]
  const missing = widths.filter(w=>!w).length
  const remaining = available - widths.reduce((sum,w)=>sum+w,0)
  const even = missing ? Math.max(36,remaining/missing) : 0
  return widths.map(w=>Math.round((w || even)*15))
}
