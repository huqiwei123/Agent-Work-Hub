import { Highlight } from '@tiptap/extension-highlight'
import { closeHistory } from '@tiptap/pm/history'
import type { Node } from '@tiptap/pm/model'
import { NodeSelection, type Selection, type Transaction } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'

export const NotebookHighlight = Highlight.extend({
  addCommands() {
    return {
      ...this.parent?.(),
      toggleHighlight: attributes => ({ commands, tr, dispatch }) => {
        const cells = selectedCells(tr.selection)
        if (!cells) return commands.toggleMark(this.name, attributes)
        if (dispatch) toggleCellHighlight(tr, cells)
        return true
      },
    }
  },
  addGlobalAttributes: () => [{
    types: ['tableHeader', 'tableCell'],
    attributes: {
      cellHighlight: {
        default: null,
        parseHTML: element => element.getAttribute('data-cell-highlight') || element.hasAttribute('data-cell-highlight') || null,
        renderHTML: ({ cellHighlight }) => /^#[\da-f]{8}$/i.test(cellHighlight)
          ? { 'data-cell-highlight': cellHighlight, style: 'background-color:' + cellHighlight }
          : cellHighlight ? { 'data-cell-highlight': '' } : {},
      },
    },
  }],
})

type Cells = { positions: number[]; highlighted: boolean }

export function selectedCells(selection: Selection): Cells | undefined {
  const positions: number[] = []
  let highlighted = true
  function collect(cell: Node, pos: number) {
    positions.push(pos)
    if (!cell.attrs.cellHighlight) highlighted = false
  }
  if (selection instanceof CellSelection) {
    selection.forEachCell(collect)
  } else if (selection instanceof NodeSelection && selection.node.type.name === 'table') {
    // A block handle selects the table node. Stop at each cell to skip its contents.
    selection.node.descendants((node, offset) => {
      if (node.type.name === 'tableRow') return true
      collect(node, selection.from + 1 + offset)
      return false
    })
  }
  if (positions.length) return { positions, highlighted }
}

export function toggleCellHighlight(tr: Transaction, cells: Cells) {
  closeHistory(tr)
  const value = cells.highlighted ? null : true
  for (const pos of cells.positions) {
    if (tr.doc.nodeAt(pos)?.attrs.cellHighlight !== value)
      tr.setNodeAttribute(pos, 'cellHighlight', value)
  }
  return tr
}
