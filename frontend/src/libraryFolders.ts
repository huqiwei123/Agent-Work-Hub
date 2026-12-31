import type { LibraryFolder } from '../../packages/shared/agent'

export function folderTrail(folders: Map<string, LibraryFolder>, id: string) {
  const trail: LibraryFolder[] = []
  const seen = new Set<string>()
  let item = folders.get(id)
  while (item && !seen.has(item.id)) {
    trail.push(item)
    seen.add(item.id)
    item = folders.get(item.parent)
  }
  return trail.reverse()
}

export function folderPaths(folders: Map<string, LibraryFolder>) {
  const paths = new Map<string, string>()
  for (const id of folders.keys())
    paths.set(id, folderTrail(folders, id).map(folder => folder.name).join('/'))
  return paths
}
