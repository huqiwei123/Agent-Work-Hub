import type { NoteChoice, NoteReference } from '../../packages/shared/agent'

export function referenceToken(prefix: string, skill?: string) {
  // A selected Codex skill also starts with a dollar sign.
  if (skill && prefix.startsWith(skill)) prefix = prefix.slice(skill.length)
  return prefix.match(/\$[^$@/「」\n]*$/u)?.[0]
}

// A title is data, even if it contains a slash command or the name of another assistant.
export function noteReference(note: NoteChoice, picked: NoteReference[]): NoteReference {
  const { id, title } = note
  const name = title.replaceAll('@', '＠').replaceAll('/', '／').replaceAll('$', '＄')
    .replaceAll('「', '『').replaceAll('」', '』').replace(/[\r\n]+/g, ' ')
  let token = '$「' + name + '」'
  for (let i = 2; picked.some(row => row.token === token); i++) token = '$「' + name + ' · ' + i + '」'
  return { id, title, token }
}

export function activeReferences(text: string, picked: NoteReference[]) {
  return picked.filter(row => text.includes(row.token)).sort((a, b) => text.indexOf(a.token) - text.indexOf(b.token))
}
