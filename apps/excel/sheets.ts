import { parse, valid, type Book, type Point } from './grid.ts'

export function moveSheet(book:Book,from:number,to:number) {
  if (!book.sheets[from] || !book.sheets[to] || from===to) return
  const active=book.sheets[book.active]
  const [sheet]=book.sheets.splice(from,1)
  book.sheets.splice(to,0,sheet)
  book.active=book.sheets.indexOf(active)
}

type Target = { index:number; first:Point; last:Point; axis?:'row'|'col' }
export function referenceTarget(book:Book, text:string):Target {
  const trimmed=text.trim()
  const split=trimmed.lastIndexOf('!')
  let index=book.active
  if (split>=0) {
    let name=trimmed.slice(0,split).trim()
    if (name.startsWith("'") && name.endsWith("'")) name=name.slice(1,-1).replaceAll("''","'")
    index=book.sheets.findIndex(s=>s.name.toLowerCase()===name.toLowerCase())
    if (index<0) throw Error('找不到工作表「'+name+'」。')
  }
  const raw=trimmed.slice(split+1).trim().toUpperCase().replaceAll('$','').replace(/\s*:\s*/g,':')
  const row=/^[1-9]\d{0,4}:[1-9]\d{0,4}$/.test(raw)
  const col=/^[A-Z]{1,3}:[A-Z]{1,3}$/.test(raw)
  const values=raw.split(':')
  if (values.length>2) throw Error('请输入一个单元格或连续区域。')
  const [first,last=first]=values.map(n=>parse(row ? 'A'+n : col ? n+'1' : n))
  if (!valid(first) || !valid(last)) throw Error('地址超出表格范围。')
  const sheet=book.sheets[index]
  if ([first,last].some(p=>!col && sheet.hiddenRows?.includes(p.row) || !row && sheet.hiddenCols?.includes(p.col)))
    throw Error('该地址已隐藏，请先取消隐藏。')
  return {index,first,last,axis:row ? 'row' : col ? 'col' : undefined}
}
