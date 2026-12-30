import type { JSONContent } from '@tiptap/core'
import {
  AlignmentType, Document, ExternalHyperlink, HeadingLevel, ImageRun, LevelFormat, Packer, Paragraph,
  Table, TableCell, TableRow, TextRun, WidthType, type ParagraphChild,
} from 'docx'

function color(value?: string) {
  if (!value) return
  const hex = value.match(/^#([0-9a-f]{6})$/i)
  if (hex) return hex[1]
  const rgb = value.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/)
  if (rgb) return rgb.slice(1).map(v => Number(v).toString(16).padStart(2,'0')).join('')
}
async function run(item: JSONContent): Promise<ParagraphChild> {
  if (item.type === 'hardBreak') return new TextRun({ break:1 })
  if (item.type === 'image') {
    const src = item.attrs?.src
    const type = /^data:image\/(png|jpe?g|gif);base64,/i.exec(src)?.[1]?.toLowerCase()
    if (!type) return new TextRun(item.attrs?.alt || '[图片]')
    const image = new Image()
    image.src = src
    await image.decode()
    const width = Math.min(600, item.attrs?.width || image.naturalWidth)
    const height = Math.round(width * image.naturalHeight / image.naturalWidth)
    const data = Uint8Array.from(atob(src.split(',')[1]), char => char.charCodeAt(0))
    return new ImageRun({ data, type:type === 'png' || type === 'gif' ? type : 'jpg', transformation:{ width, height } })
  }
  const mark = (type: string) => item.marks?.find(m => m.type === type)
  const style = mark('textStyle')?.attrs
  const size = parseFloat(style?.fontSize)
  const bg = color(mark('highlight')?.attrs?.color) ?? color(style?.backgroundColor)
  const url = mark('link')?.attrs?.href
  const text = new TextRun({
    text:item.text, bold:!!mark('bold'), italics:!!mark('italic'), strike:!!mark('strike'),
    underline:mark('underline') || url ? {} : undefined, color:color(style?.color),
    font:style?.fontFamily?.replace(/['"]/g, ''), size:size ? Math.round(size * (style?.fontSize.endsWith('px') ? 1.5 : 2)) : undefined,
    shading:bg ? { fill:bg } : undefined,
  })
  return url && /^https?:\/\//i.test(url) ? new ExternalHyperlink({ link:url, children:[text] }) : text
}

export async function toDocx(model: JSONContent) {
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
        for (const row of node.content ?? []) {
          const cells: TableCell[] = []
          for (const cell of row.content ?? []) {
            cells.push(new TableCell({ children:await build(cell), columnSpan:cell.attrs?.colspan,
              rowSpan:cell.attrs?.rowspan, shading:cell.type === 'tableHeader' ? { fill:'EDF3FC' } : undefined }))
          }
          rows.push(new TableRow({ children:cells }))
        }
        parts.push(new Table({ rows, width:{ size:100, type:WidthType.PERCENTAGE } }))
      } else if (node.type === 'orderedList' || node.type === 'bulletList') {
        const id = ++listId
        for (const item of node.content ?? []) parts.push(...await build(item, node.type, list ? Math.min(8,depth + 1) : depth, id))
      } else if (node.type === 'blockquote') {
        parts.push(...await build(node))
      } else {
        const line = parseFloat(node.content?.find(c => c.marks?.some(m => m.type === 'textStyle'))?.marks?.find(m => m.type === 'textStyle')?.attrs?.lineHeight)
        parts.push(new Paragraph({
          children:await Promise.all((node.content ?? []).map(run)),
          heading:node.type === 'heading' ? headings[node.attrs?.level - 1] : undefined,
          alignment:alignments[node.attrs?.textAlign],
          bullet:list === 'bulletList' ? { level:depth } : undefined,
          numbering:list === 'orderedList' ? { reference:'numbers', level:depth, instance } : undefined,
          spacing:line ? { line:Math.round(line * 240) } : undefined,
        }))
      }
    }
    return parts
  }
  const doc = new Document({
    numbering:{ config:[{ reference:'numbers', levels:Array.from({ length:9 }, (_, level) => ({
      level, format:LevelFormat.DECIMAL, text:'%' + (level + 1) + '.', alignment:AlignmentType.LEFT,
      style:{ paragraph:{ indent:{ left:720 * (level + 1), hanging:360 } } },
    })) }] },
    sections:[{ children:await build(model) }],
  })
  return new Uint8Array(await (await Packer.toBlob(doc)).arrayBuffer())
}
