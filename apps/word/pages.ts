import { Extension, type Editor } from '@tiptap/core'
import { Plugin, PluginKey, Selection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch, type Ref } from 'vue'
import { pageSize, type Page } from './layout'

type Gap = { pos:number; height:number; type:'block'|'line'|'row'; columns?:number }
const pageGaps = new PluginKey<DecorationSet>('wordPages')
export const Pages = Extension.create({
  name:'wordPages',
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key:pageGaps,
      state:{
        init:()=>DecorationSet.empty,
        apply(tr,prior) {
          const gaps:Gap[]|undefined = tr.getMeta(pageGaps)
          if (!gaps) return tr.docChanged ? prior.map(tr.mapping,tr.doc) : prior
          return DecorationSet.create(tr.doc,gaps.map(({pos,height,type,columns})=>Decoration.widget(pos,()=>{
            const el = document.createElement(type==='row' ? 'tr' : type==='line' ? 'span' : 'div')
            el.className = 'word-page-space'
            el.setAttribute('aria-hidden','true')
            el.contentEditable = 'false'
            el.style.height = height+'px'
            if (type==='row') {
              const cell = document.createElement('td')
              cell.colSpan = columns ?? 1
              el.append(cell)
            }
            return el
          },{side:-1,ignoreSelection:true,key:[type,pos,height,columns].join('-')})))
        },
      },
      props:{ decorations:state=>pageGaps.getState(state) },
    })]
  },
})
const px = 96/25.4
const gap = 18

export function usePageNavigation(editor:Ref<Editor|undefined>,pane:Ref<HTMLElement|undefined>,breaks:Ref<Gap[]>,revision:Ref<number>) {
  const scrolled=ref<number>()
  const caret=computed(()=>{ void revision.value; return editor.value?.state.selection.head ?? 0 })
  const currentPage = computed(()=>{
    if (scrolled.value) return Math.min(scrolled.value,breaks.value.length+1)
    return 1+breaks.value.filter(item=>item.pos<=caret.value).length
  })
  watch(caret,()=>scrolled.value=undefined)
  function scrollPage() {
    const el=pane.value, ed=editor.value
    const first=el?.querySelector('.page-furniture')
    if (!el || !ed || !first || !breaks.value.length) return
    const viewport=el.getBoundingClientRect()
    const cursor=ed.view.coordsAtPos(caret.value)
    if (cursor.top>=viewport.top && cursor.bottom<=viewport.bottom) {
      scrolled.value=undefined
      return
    }
    const paper=first.getBoundingClientRect()
    const stride=paper.height*(1+gap/first.clientHeight)
    if (!stride) return
    scrolled.value=Math.max(1,1+Math.floor((viewport.top+Math.min(viewport.height/2,paper.height/2)-paper.top)/stride))
  }
  async function goToPage(n:number) {
    await nextTick()
    const ed=editor.value,el=pane.value
    if (!ed || !el || !Number.isInteger(n) || n<1 || n>breaks.value.length+1) return
    const pos=n===1 ? 0 : breaks.value[n-2].pos
    const selection=Selection.near(ed.state.doc.resolve(Math.min(pos,ed.state.doc.content.size)),1)
    ed.view.dispatch(ed.state.tr.setSelection(selection).setMeta('addToHistory',false))
    ed.view.focus()
    const paper=el.querySelectorAll('.page-furniture')[n-1]
    if (!paper) return
    const ruler=el.querySelector('.word-ruler')?.getBoundingClientRect().height ?? 0
    el.scrollTop+=paper.getBoundingClientRect().top-el.getBoundingClientRect().top-ruler-10
    scrolled.value=n
  }
  return {currentPage,scrollPage,goToPage}
}

function measure(editor:Editor,page:Page,scale:number) {
  const {view,state} = editor
  const {height,bodyHeight} = pageSize(page)
  const stride = height*px+gap
  const base = view.dom.getBoundingClientRect().top
  const gaps:Gap[] = []
  let shift = 0
  let end = (height-page.bottom)*px
  const y = (top:number) => (top-base)/scale
  function place(pos:number,top:number,type:Gap['type'],columns?:number) {
    const space = Math.max(0,Math.round((end + (page.top+page.bottom)*px + gap - top - shift)*10)/10)
    gaps.push({pos,height:space,type,columns})
    shift += space
    end += stride
  }
  state.doc.forEach((node,pos,index)=>{
    const el = view.nodeDOM(pos)
    if (!(el instanceof HTMLElement)) return
    const box = el.getBoundingClientRect()
    const top = y(box.top)
    if (node.type.name==='pageBreak') {
      place(pos+node.nodeSize,y(box.bottom),'block')
      return
    }
    if ((node.attrs.keepNext || node.type.name==='heading') && index+1<state.doc.childCount) {
      const next = state.doc.child(index+1)
      const nextPos = pos+node.nodeSize
      const following = view.nodeDOM(nextPos)
      if (following instanceof HTMLElement && next.type.name!=='pageBreak') {
        const bounds = following.getBoundingClientRect()
        let bottom = y(bounds.bottom)
        if (next.isTextblock && !next.attrs.keepLines && bounds.height/scale>Math.min(145,bodyHeight/3))
          bottom = y(view.coordsAtPos(nextPos+1).bottom)
        if (bottom+shift>end+1 && bottom-top<=bodyHeight && top+shift>end-bodyHeight+1)
          place(pos,top,'block')
      }
    }
    if (y(box.bottom)+shift<=end+1) return
    if (node.type.name==='table') {
      let span = 0
      node.forEach((row,index)=>{
        const element = view.nodeDOM(pos+1+index)
        if (!(element instanceof HTMLElement)) return
        const bounds = element.getBoundingClientRect()
        if (y(bounds.bottom)+shift>end+1 && span<=0 && bounds.height/scale<bodyHeight) {
          let columns = 0
          row.forEach(cell=>{ columns += cell.attrs.colspan || 1 })
          place(pos+1+index,y(bounds.top),'row',columns)
        }
        row.forEach(cell=>{ span = Math.max(span,cell.attrs.rowspan ?? 1) })
        span--
      })
      return
    }
    // Keep short paragraphs together. For long paragraphs find the first
    // overflowing line by document position, without splitting stored text.
    if (node.isTextblock && node.content.size && (!node.attrs.keepLines || box.height/scale>bodyHeight)
        && box.height/scale>Math.min(145,bodyHeight/3)) {
      const last = pos+node.nodeSize-1
      let first = pos+1
      while (first<last && y(view.coordsAtPos(last).bottom)+shift>end+1) {
        let low = first, high = last
        while (low<high) {
          const mid = (low+high)>>>1
          if (y(view.coordsAtPos(mid).bottom)+shift>end+1) high = mid
          else low = mid+1
        }
        const line = view.coordsAtPos(low)
        if ((line.bottom-line.top)/scale>=bodyHeight) break
        place(low,y(line.top),'line')
        first = low+1
      }
    } else if (node.type.name==='orderedList' || node.type.name==='bulletList') {
      node.forEach((item,index)=>{
        const child = view.nodeDOM(pos+1+index)
        if (!(child instanceof HTMLElement)) return
        const bounds = child.getBoundingClientRect()
        if (y(bounds.bottom)+shift>end+1 && bounds.height/scale<bodyHeight)
          place(pos+1+index,y(bounds.top),'block')
      })
    } else if (box.height/scale < bodyHeight && top+shift > end-bodyHeight+1) place(pos,top,'block')
  })
  return gaps
}

function cssText(text:string) {
  // Print margin boxes accept CSS strings. Only emit escaped code points.
  return '"' + Array.from(text,c=>'\\'+c.codePointAt(0)!.toString(16)+' ').join('') + '"'
}
export function usePages(editor:Ref<Editor|undefined>,page:Ref<Page>,zoom:Ref<number>,revision:Ref<number>,printing:Ref<boolean>) {
  const breaks = shallowRef<Gap[]>([])
  const count = computed(()=>breaks.value.length+1)
  const size = computed(()=>pageSize(page.value))
  const root = ref<HTMLElement>()
  const style = computed(()=>{
    const p = page.value
    return {
      '--paper-width':size.value.width*px+'px','--paper-height':size.value.height*px+'px',
      '--page-gap':gap+'px','--page-count':String(count.value),
      '--margin-top':p.top+'mm','--margin-bottom':p.bottom+'mm','--margin-left':p.left+'mm','--margin-right':p.right+'mm',
      zoom:printing.value ? 1 : zoom.value/100,
    }
  })
  const print = document.createElement('style')
  let frame = 0
  let lastDoc:unknown
  function update() {
    const ed = editor.value
    if (!ed || ed.isDestroyed || printing.value || !root.value || !root.value.offsetWidth) return
    if (ed.view.composing) return
    root.value.classList.add('measuring')
    let gaps:Gap[]
    try { gaps = measure(ed,page.value,zoom.value/100) }
    finally { root.value.classList.remove('measuring') }
    if (lastDoc===ed.state.doc && JSON.stringify(gaps)===JSON.stringify(breaks.value)) return
    const changed = breaks.value.length || gaps.length
    lastDoc = ed.state.doc
    breaks.value = gaps
    if (changed) ed.view.dispatch(ed.state.tr.setMeta(pageGaps,gaps).setMeta('addToHistory',false))
  }
  function schedule() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(update)
  }
  function setPrintPage(p:Page) {
    const header = cssText(p.header)
    const footer = cssText(p.footer+(p.footer && p.pageNumbers ? '    ' : ''))+(p.pageNumbers ? ' counter(page)' : '')
    const {width,height} = pageSize(p)
    print.textContent = '@page { size:'+width+'mm '+height+'mm; margin:'+
      [p.top,p.right,p.bottom,p.left].map(n=>n+'mm').join(' ')+';'+
      ' @top-center { content:'+header+'; font:10pt sans-serif; color:#555 }'+
      ' @bottom-center { content:'+footer+'; font:10pt sans-serif; color:#555 } }'
  }
  const observer = new ResizeObserver(schedule)
  watch([page,revision,zoom,printing],schedule,{flush:'post'})
  watch(page,setPrintPage,{immediate:true})
  onMounted(()=>{
    document.head.append(print)
    observer.observe(root.value!)
    root.value!.addEventListener('load',schedule,true)
    root.value!.addEventListener('compositionend',schedule)
    schedule()
  })
  onUnmounted(()=>{
    observer.disconnect()
    cancelAnimationFrame(frame)
    print.remove()
  })
  return {root,style,breaks,count,size,schedule}
}
