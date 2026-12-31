import type { JSONContent } from '@tiptap/core'

import { pageSize, papers, paperSizes, type PageBox } from '../../packages/office/paper.ts'
export { pageSize, papers, paperSizes }
export function paperFor(w:number,h:number) {
  const width = millimeters(Math.min(w,h)), height = millimeters(Math.max(w,h))
  return papers.find(name=>{
    const [x,y] = paperSizes[name]
    return Math.abs(x-width)<1 && Math.abs(y-height)<1
  }) ?? 'A4'
}
export type Page = PageBox & {
  header:string
  footer:string
  pageNumbers:boolean
}
export const margins = {
  '普通':{top:25.4,bottom:25.4,left:25.4,right:25.4},
  '窄':{top:12.7,bottom:12.7,left:12.7,right:12.7},
  '适中':{top:25.4,bottom:25.4,left:19.1,right:19.1},
  '宽':{top:25.4,bottom:25.4,left:50.8,right:50.8},
}
export const defaultPage:Page = { paper:'A4',landscape:false,...margins['普通'],header:'',footer:'',pageNumbers:false }
export function pageLayout(settings?:Partial<Page>):Page {
  const page = { ...defaultPage, paper:settings?.paper && papers.includes(settings.paper) ? settings.paper : defaultPage.paper,
    landscape:settings?.landscape === true, pageNumbers:settings?.pageNumbers===true,
    header:typeof settings?.header==='string' ? settings.header.slice(0,100) : '',
    footer:typeof settings?.footer==='string' ? settings.footer.slice(0,100) : '' }
  for (const side of ['top','bottom','left','right'] as const) {
    const value = settings?.[side]
    if (typeof value === 'number' && Number.isFinite(value) && value>=0 && value<=100) page[side] = Math.round(value*100)/100
  }
  const { bodyWidth,bodyHeight } = pageSize(page)
  if (bodyWidth < 100 || bodyHeight < 100) return { ...page,...margins['普通'] }
  return page
}
export const twips = (mm:number) => Math.round(mm*1440/25.4)
export const millimeters = (units:number) => Math.round(units*25.4/14.4)/100

export function paragraphLine(node:JSONContent) {
  // Earlier drafts stored line spacing on an inline textStyle mark.
  const old = node.content?.find(c=>c.marks?.some(m=>m.type==='textStyle' && m.attrs?.lineHeight))
    ?.marks?.find(m=>m.type==='textStyle')?.attrs?.lineHeight
  const n = Number(node.attrs?.lineSpacing ?? old)
  return Number.isFinite(n) && n>=0.5 && n<=10 ? n : undefined
}
export function normalizeDocument(source:JSONContent):JSONContent {
  function convert(node:JSONContent):JSONContent {
    const result = { ...node }
    if (node.type === 'paragraph' || node.type === 'heading') {
      const line = paragraphLine(node)
      if (line) result.attrs = { ...node.attrs,lineSpacing:line }
    }
    if (node.content) result.content = node.content.map(convert)
    if (node.marks) result.marks = node.marks.flatMap(m => {
      if (m.type !== 'textStyle' || !m.attrs?.lineHeight) return [m]
      const {lineHeight,...attrs} = m.attrs
      return Object.values(attrs).some(Boolean) ? [{type:m.type,attrs}] : []
    })
    return result
  }
  return convert(source)
}

export function plainText(node:JSONContent):string {
  if (node.type==='text') return node.text ?? ''
  if (node.type==='hardBreak') return '\n'
  if (node.type==='pageBreak') return '\f'
  if (node.type==='image') return node.attrs?.alt || ''
  const inline = node.type==='paragraph'||node.type==='heading'
  return (node.content ?? []).map(plainText).join(inline ? '' : node.type==='tableRow' ? '\t' : '\n')
}
export function statistics(text:string) {
  const chinese = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu
  const eastAsian = text.match(chinese)?.length ?? 0
  const other = text.replace(chinese,' ').match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu)?.length ?? 0
  return {
    words:eastAsian+other,
    chars:Array.from(text.replace(/\s/gu,'')).length,
    spaces:Array.from(text.replace(/[\n\r\f\t]/gu,'')).length,
  }
}
