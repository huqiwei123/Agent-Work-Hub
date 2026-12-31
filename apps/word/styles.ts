import type { JSONContent } from '@tiptap/core'

export const child = (el: Element | undefined, name:string) => el && [...el.children].find(c=>c.localName===name)
export const attr = (el?: Element,key='val') => el?.getAttribute('w:'+key) ?? ''
export const val = (el: Element|undefined,key:string) => attr(child(el,key))
export const elements = (el:Element|Document,tag:string) => [...el.getElementsByTagNameNS('*',tag)]
export const hex = (color:string) => /^[0-9a-f]{6}$/i.test(color) ? '#'+color : null
export const enabled = (el?:Element) => !!el && !['0','none','false','off'].includes(attr(el))
export function amount(el:Element|undefined,key:string,factor:number,max:number) {
  const value = attr(el,key)
  if (!value) return null
  const n = Number(value)/factor
  return Number.isFinite(n) && n>=0 && n<=max ? n : null
}

const highlights = new Map(Object.entries({
  yellow:'#ffff00',green:'#00ff00',cyan:'#00ffff',magenta:'#ff00ff',blue:'#0000ff',red:'#ff0000',
  darkBlue:'#000080',darkCyan:'#008080',darkGreen:'#008000',darkMagenta:'#800080',darkRed:'#800000',
  darkYellow:'#808000',darkGray:'#808080',lightGray:'#c0c0c0',black:'#000000',white:'#ffffff',
}))

// DOCX formatting can live in document defaults, a chain of styles, or on a run.
// Read child properties independently so e.g. a local spacing.after does not
// clear inherited spacing.line.
function properties(layers:(Element|undefined)[]) {
  const nodes = layers.filter((n):n is Element=>!!n)
  function element(name:string) {
    for (const layer of nodes) {
      const el = child(layer,name)
      if (el) return el
    }
  }
  function get(name:string,key='val') {
    for (const layer of nodes) {
      const value = attr(child(layer,name),key)
      if (value) return value
    }
    return ''
  }
  function number(name:string,key:string,factor:number,max:number) {
    for (const layer of nodes) {
      const value = amount(child(layer,name),key,factor,max)
      if (value!=null) return value
    }
    return null
  }
  return {element,get,number}
}

export function wordStyles(doc?:Document,theme?:Document) {
  const definitions = new Map<string,Element>()
  const chains = new Map<string,Element[]>()
  let normal = ''
  if (doc) for (const node of elements(doc,'style')) {
    const id = attr(node,'styleId')
    if (id) definitions.set(id,node)
    if (attr(node,'type')==='paragraph' && ['1','true'].includes(attr(node,'default'))) normal=id
  }
  const pDefault = doc && child(elements(doc,'pPrDefault')[0],'pPr')
  const rDefault = doc && child(elements(doc,'rPrDefault')[0],'rPr')
  const themed = new Map<string,string>()
  if (theme) for (const group of ['major','minor']) {
    const font = elements(theme,group+'Font')[0]
    if (!font) continue
    const latin = child(font,'latin')?.getAttribute('typeface')
    const han = child(font,'ea')?.getAttribute('typeface') ||
      elements(font,'font').find(n=>n.getAttribute('script')==='Hans')?.getAttribute('typeface')
    if (latin) themed.set(group,latin)
    if (han) themed.set(group+'EastAsia',han)
  }
  function chain(id:string) {
    const cached = chains.get(id)
    if (cached) return cached
    const layers:Element[]=[]
    let current = definitions.get(id)
    while (current && !layers.includes(current) && layers.length<32) {
      layers.push(current)
      current=definitions.get(val(current,'basedOn'))
    }
    chains.set(id,layers)
    return layers
  }
  function paragraph(p:Element) {
    const direct = child(p,'pPr')
    const layers = chain(val(direct,'pStyle') || normal)
    const props = properties([direct,...layers.map(n=>child(n,'pPr')),pDefault])
    const names = [val(direct,'pStyle'),...layers.flatMap(n=>[val(n,'name'),attr(n,'styleId')])]
    const heading = names.map(name=>/^(?:heading|标题)\s*([1-6])$/i.exec(name)?.[1]).find(Boolean)
    const outline = props.number('outlineLvl','val',1,5)
    const level = heading ? Number(heading) : outline!==null ? outline+1 : undefined
    const align = props.get('jc')
    const line = Number(props.get('spacing','line'))
    const rule = props.get('spacing','lineRule')
    const fixed = ['exact','exactly','atLeast'].includes(rule) && line>=20 && line<=14400
    const multiple = !fixed && line>=120 && line<=2400 ? line/240 : null
    const ind = props.element('ind')
    const first = amount(ind,'firstLineChars',100,40) ?? amount(ind,'firstLine',240,40)
    const hanging = amount(ind,'hangingChars',100,40) ?? amount(ind,'hanging',240,40)
    const attrs = {
      level, lineSpacing:multiple, linePoints:fixed ? line/20 : null, atLeast:fixed && rule==='atLeast',
      before:props.number('spacing','before',20,720), after:props.number('spacing','after',20,720),
      indent:props.number('ind','left',20,720) ?? props.number('ind','start',20,720),
      rightIndent:props.number('ind','right',20,720) ?? props.number('ind','end',20,720),
      firstLine:hanging ? -hanging : first,
      textAlign:['both','distribute'].includes(align) ? 'justify' : align==='start' ? 'left' : align==='end' ? 'right' :
        ['left','center','right'].includes(align) ? align : null,
      keepNext:enabled(props.element('keepNext')), keepLines:enabled(props.element('keepLines')),
    }
    return {attrs,props,run:layers.map(n=>child(n,'rPr'))}
  }
  function run(r:Element,base:(Element|undefined)[]) {
    const direct = child(r,'rPr')
    const styles = chain(val(direct,'rStyle'))
    const props = properties([direct,...styles.map(n=>child(n,'rPr')),...base,rDefault])
    const marks:NonNullable<JSONContent['marks']>=[]
    for (const [name,type] of [['b','bold'],['i','italic'],['u','underline'],['strike','strike']]) {
      if (enabled(props.element(name))) marks.push({type})
    }
    const script = props.get('vertAlign')
    if (script==='superscript' || script==='subscript') marks.push({type:script})
    const size = props.number('sz','val',2,200)
    const color = hex(props.get('color'))
    const han = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(r.textContent ?? '')
    const fonts = props.element('rFonts')
    const latin = attr(fonts,'ascii') || attr(fonts,'hAnsi')
    const east = attr(fonts,'eastAsia')
    const key = (han && attr(fonts,'eastAsiaTheme')) || attr(fonts,'asciiTheme') || attr(fonts,'hAnsiTheme')
    const family = (han ? east || latin : latin || east) || themed.get(key) || themed.get(key.slice(0,5)) || ''
    if (size || color || family) marks.push({type:'textStyle',attrs:{
      fontSize:size ? size+'pt' : null, color,
      fontFamily:/^[\p{L}\d _-]{1,80}$/u.test(family) ? family : null,
    }})
    const background = highlights.get(props.get('highlight')) || hex(props.get('shd','fill'))
    if (background) marks.push({type:'highlight',attrs:{color:background}})
    return marks
  }
  return {paragraph,run}
}
