import type { Node } from '@tiptap/pm/model'
import type { Selection } from '@tiptap/pm/state'

export function countCharacters(text: string) {
  let total = 0
  for (const char of text) if (!/\s/u.test(char)) total++
  return total
}

// ProseMirror shares unchanged nodes between edits, including when slicing a selection.
const counts = new WeakMap<Node, number>()
export function documentCount(node: Node): number {
  const cached = counts.get(node)
  if (cached !== undefined) return cached
  let total = node.text ? countCharacters(node.text) : 0
  node.forEach(child => { total += documentCount(child) })
  counts.set(node, total)
  return total
}

export function selectionCount(selection: Selection) {
  if (selection.empty) return 0
  // A rectangular table selection can omit cells between its first and last position.
  let total = 0
  for (const { $from, $to } of selection.ranges)
    total += documentCount($from.doc.cut($from.pos, $to.pos))
  return total
}
