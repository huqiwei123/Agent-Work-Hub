type Face = { family: string; fullName: string }

// Only pass family names and localized labels to the notebook's isolated view.
export async function systemFonts() {
  const host = window as Window & { queryLocalFonts?: () => Promise<Face[]> }
  const fonts = new Map<string, string>()
  for (const { family, fullName } of await host.queryLocalFonts?.().catch(() => []) ?? []) {
    if (!family || family.startsWith('@') || fonts.has(family)) continue
    const local = fullName.match(/^[\p{Script=Han}][^\s]*/u)?.[0]
    fonts.set(family, local && local !== family ? local + ' · ' + family : family)
  }
  return [...fonts].map(([family, label]) => ({ family, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'zh-CN'))
}
