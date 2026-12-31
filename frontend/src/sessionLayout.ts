export type SplitLayout = {
  ids: [string, string]
  axis: 'x' | 'y'
  ratio: number
  pinnedAgent?: string
}

// The catalog and current permissions take precedence over a previous session.
export function restoreLayout(raw: string | null, enabled: (id: string) => boolean,
  assistant: (id: string) => boolean, pages: string[], pinned: string[]) {
  if (!raw) return
  let saved
  try { saved = JSON.parse(raw) } catch { return }
  if (!Array.isArray(saved?.tabs)) return
  const open = new Set<string>()
  for (const id of [...saved.tabs, ...pinned]) {
    if (typeof id === 'string' && enabled(id)) open.add(id)
  }
  const tabs = [...open]
  const group = saved.split
  let split: SplitLayout | undefined
  if (Array.isArray(group?.ids) && group.ids.length === 2 && group.ids[0] !== group.ids[1] &&
      group.ids.every((id: string) => open.has(id)) && (group.axis === 'x' || group.axis === 'y')) {
    const { ids, axis, ratio, pinnedAgent } = group
    split = { ids, axis, ratio: Number.isFinite(ratio) && ratio > 0 && ratio < 1 ? ratio : 0.5 }
    if (ids.includes(pinnedAgent) && ids.every(assistant)) split.pinnedAgent = pinnedAgent
  }
  const remainingPane = Array.isArray(group?.ids) && group.ids.includes(saved.active)
    ? tabs.find(id => group.ids.includes(id)) : undefined
  const active: string = pages.includes(saved.active) || open.has(saved.active)
    ? saved.active : remainingPane ?? tabs[0] ?? 'home'
  return {
    tabs, active, split,
    pdf: open.has('pdf') && typeof saved.pdf === 'string' ? saved.pdf : '',
    mini: typeof saved.mini === 'boolean' ? saved.mini : undefined,
    right: tabs.filter(id => typeof saved.right?.[id] === 'boolean')
      .map(id => [id, saved.right[id]] as [string, boolean]),
    sidebarTabs: Object.fromEntries(tabs.filter(id => typeof saved.sidebarTabs?.[id] === 'string')
      .map(id => [id, saved.sidebarTabs[id]])) as Record<string, string>,
  }
}
