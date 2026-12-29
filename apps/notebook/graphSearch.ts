import { pinyin } from 'pinyin-pro'

export type GraphChoice = { value: string; name: string; color?: string; detail?: string }

export function searchText(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

// Index each folder segment so a child can be found without typing its parents.
export function graphSearchKeys(name: string) {
  const keys = new Set<string>()
  for (const part of name.split(' / ')) {
    const text = searchText(part)
    if (!text) continue
    keys.add(text)
    if (!/\p{Script=Han}/u.test(text)) continue
    const syllables = pinyin(text, { type: 'array', toneType: 'none' })
    keys.add(syllables.join(''))
    keys.add(syllables.map(s => s[0]).join(''))
  }
  return [...keys]
}
