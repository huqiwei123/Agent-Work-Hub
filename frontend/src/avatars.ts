// All sheets have four columns of square portraits. Saved IDs are independent of the sheet.
function sprite(src: string, cell: number) {
  return {
    src,
    position: { left: -(cell % 4) * 100 + '%', top: -Math.floor(cell / 4) * 100 + '%' },
  }
}

export const avatarGroups = [
  {
    id: 'ink', name: '黑白素描', originalRow: 0,
    labels: [
      '圆框眼镜', '波浪短发', '卷发胡须', '高发髻',
      '长发齐刘海', '针织帽少年', '银卷发眼镜', '短发笑颜',
      '短发耳环', '翘胡绅士', '雀斑麻花辫', '中分大笑',
    ],
  },
  {
    id: 'oil', name: '油画肖像', originalRow: 1,
    labels: [
      '青绿微风', '海蓝银发', '暖橙卷发', '金色午后',
      '碧海红发', '金黄暖阳', '紫藤银发', '草绿微笑',
      '珊瑚圆镜', '晴空宽檐帽', '朱红白须', '柠黄马尾',
    ],
  },
  {
    id: 'cyber', name: '赛博科技', originalRow: null,
    labels: [
      '蓝光机器人', '霓虹眼镜', '机械黑豹', '琥珀宇航员',
      '幻彩机械狐', '全息耳机', '金瞳机械鸮', '荧光笑脸',
      '银发仿生人', '赤焰机甲', '星际耳机兔', '紫晶哨兵',
    ],
  },
  {
    id: 'cute', name: '可爱动物', originalRow: 3,
    labels: [
      '眼镜橘猫', '围巾白兔', '耳机小熊', '毛衣小熊猫',
      '卫衣熊猫', '方巾柯基', '蓝衣考拉', '水手小鸭',
      '橘子水豚', '围巾黑猫', '格纹小羊', '笑脸水獭',
    ],
  },
].map(({ id, name, originalRow, labels }) => ({
  name,
  items: labels.map((label, i) => ({
    id: `preset:${id}-${i + 1}`,
    label,
    ...(originalRow !== null && i < 4
      ? sprite('./avatars.png', originalRow * 4 + i)
      : sprite(`./avatars-${id}.webp`, originalRow === null ? i : i - 4)),
  })),
}))

export const presets = new Map(
  avatarGroups.flatMap((g) => g.items.map((item) => [item.id, item] as const))
)

export function avatarPreset(value: string) {
  // The retired anime row can still appear on previously saved profiles.
  const legacy = /^preset:anime-([1-4])$/.exec(value)
  return legacy ? sprite('./avatars.png', 8 + Number(legacy[1]) - 1) : presets.get(value)
}

export function validAvatar(value: string) {
  return !!avatarPreset(value) || value.startsWith('data:image/png;base64,')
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
