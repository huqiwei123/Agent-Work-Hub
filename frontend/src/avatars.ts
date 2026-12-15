// Each row in the local sprite sheet is one family. Keep IDs stable in saved profiles.
export const avatarGroups = [
  { id: 'ink', name: '黑白素描', labels: ['圆框眼镜', '波浪短发', '卷发胡须', '高发髻'] },
  { id: 'oil', name: '油画肖像', labels: ['青绿微风', '海蓝银发', '暖橙卷发', '金色午后'] },
  { id: 'anime', name: '清新动漫', labels: ['蓝调耳机', '栗色马尾', '银发眼镜', '青色短发'] },
  { id: 'cute', name: '可爱动物', labels: ['眼镜橘猫', '围巾白兔', '耳机小熊', '毛衣小熊猫'] },
].map((group, row) => ({
  name: group.name,
  items: group.labels.map((label, column) => ({
    id: `preset:${group.id}-${column + 1}`,
    label,
    position: `translate(${-column * 25}%, ${-row * 25}%)`,
  })),
}))

export const presets = new Map(
  avatarGroups.flatMap((g) => g.items.map((item) => [item.id, item] as const))
)

export function validAvatar(value: string) {
  return presets.has(value) || value.startsWith('data:image/png;base64,')
}

const pinyin = new Intl.Collator('zh-CN-u-co-pinyin')
const letters = Array.from('ABCDEFGHJKLMNOPQRSTWXYZ')
const surnames = new Map(
  Object.entries({
    曾: 'Z',
    单: 'S',
    解: 'X',
    区: 'O',
    仇: 'Q',
    查: 'Z',
    翟: 'Z',
    朴: 'P',
    尉迟: 'Y',
    万俟: 'M',
  })
)

export function avatarInitial(name: string) {
  const text = name.trim()
  const first = Array.from(text)[0]
  if (!first) return '?'
  if (/\p{Script=Han}/u.test(first)) {
    const surname = surnames.get(text.slice(0, 2)) ?? surnames.get(first)
    if (surname) return surname
    // ICU pinyin collation provides an index boundary for each letter.
    const initial = letters.findLast((letter) => pinyin.compare(first, '\uFDD0' + letter) >= 0)
    if (initial) return initial
  }
  return Array.from(first.toUpperCase())[0]
}
