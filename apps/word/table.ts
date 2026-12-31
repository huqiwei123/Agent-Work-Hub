import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'

export function rowEdge(editor:Editor,event:MouseEvent,zoom:number) {
  const cell = (event.target as Element)?.closest('td,th')
  if (!cell || !editor.view.dom.contains(cell) || cell.closest('.word-page-space')) return
  const box = cell.getBoundingClientRect()
  if (Math.abs(box.right-event.clientX)<=5) return // Keep column resizing accessible at intersections.
  let row = cell.closest('tr')
  if (!row) return
  const bounds = row.getBoundingClientRect()
  if (Math.abs(bounds.top-event.clientY)<=4) row = row.previousElementSibling as HTMLTableRowElement | null
  else if (Math.abs(bounds.bottom-event.clientY)>4) return
  if (!row || row.classList.contains('word-page-space')) return
  const {height,bottom} = row.getBoundingClientRect()
  const pos = editor.view.posAtDOM(row,0)-1
  if (pos<0 || editor.state.doc.nodeAt(pos)?.type.name!=='tableRow') return
  return {pos,height:height*100/zoom,bottom}
}

export function changeRowHeight(editor:Editor,pos:number,height:number|null) {
  const {view,state} = editor
  if (state.doc.nodeAt(pos)?.type.name!=='tableRow') return
  view.dispatch(closeHistory(state.tr).setNodeAttribute(pos,'rowHeight',height))
  editor.commands.focus()
}

export function currentRow(editor:Editor) {
  const { $from } = editor.state.selection
  for (let depth=$from.depth;depth>0;depth--) {
    if ($from.node(depth).type.name === 'tableRow') return $from.before(depth)
  }
  return -1
}

export function equalColumns(editor:Editor) {
  const {state,view} = editor
  const { $from } = state.selection
  let depth = $from.depth
  while (depth && $from.node(depth).type.name!=='table') depth--
  if (!depth) return
  const table = $from.node(depth)
  const pos = $from.before(depth)
  const tr = closeHistory(state.tr)
  table.descendants((node,index) => {
    if (!['tableHeader','tableCell'].includes(node.type.name)) return
    if (node.attrs.colwidth) tr.setNodeAttribute(pos+1+index,'colwidth',null)
    return false
  })
  if (tr.docChanged) view.dispatch(tr)
  editor.commands.focus()
}
