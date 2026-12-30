import { Node } from '@tiptap/core'
import type { InjectionKey } from 'vue'
import { isNoteImage } from '../../packages/shared/creative'
import { imageTypes } from '../../packages/sdk/images'
import type { CustomEmoji } from './book'

export type EmojiLibrary = {
  readonly items: CustomEmoji[]
  update: (items: CustomEmoji[]) => Promise<void>
}
export const emojiLibrary: InjectionKey<EmojiLibrary> = Symbol('notebook emojis')

export const emojis = [
  '🐭 🐱 🐶 🐰 🦊 🐼 🐻 🐳',
  '😊 😂 🥰 😎 🤔 🥹 😴 🤩',
  '😀 😄 😆 😅 😇 😉 😍 😘',
  '😋 🤪 🥳 🤗 🫡 🫠 😏 🤭',
  '🥺 😭 😱 😳 😤 😡 🤯 🫣',
  '👍 👏 🙌 💪 👀 ❤️ 💛 💜',
  '👋 🤝 ✌️ 👌 🙏 🤞 🫶 👎',
  '🌱 🌿 🍀 🌻 🌸 🍁 🍄 🦋',
  '☀️ 🌙 ✨ 🌈 ☁️ ❄️ 🔥 🌊',
  '🍎 🍓 🍋 🍰 🍞 ☕ 🍵 🍻',
  '📝 📚 📌 💡 🎯 ✅ 🔖 📅',
  '🎨 🎵 📷 💻 🚀 ✈️ 🏕️ 🏠',
  '🎉 🎁 🏆 🥇 ⭐ 💯 💬 ⏰',
  '⚠️ ❗ ❓ ❌ ⏳ 🔔 🔍 🧠',
].join(' ').split(' ')

export function emojiSource(src: unknown) {
  return isNoteImage(src) || (typeof src === 'string' && /^data:image\/webp;base64,[a-z0-9+/]+=*$/i.test(src))
}

// Keep a copy of the media reference in the document, independent of library membership.
export const InlineEmoji = Node.create({
  name: 'inlineEmoji', inline: true, group: 'inline', atom: true, draggable: false,
  addAttributes: () => ({
    src: { default: '', rendered: false },
    name: { default: '表情', rendered: false },
  }),
  parseHTML: () => [{
    tag: 'img[data-note-emoji]',
    getAttrs: el => {
      const src = el.getAttribute('src')
      return emojiSource(src) ? { src, name: el.getAttribute('alt') || '表情' } : false
    },
  }],
  renderHTML({ node, HTMLAttributes }) {
    const { src, name } = node.attrs
    return ['img', { ...HTMLAttributes, 'data-note-emoji': '', src: emojiSource(src) ? src : undefined, alt: name, title: name, draggable: 'false' }]
  },
  renderText: ({ node }) => '[' + node.attrs.name + ']',
})

// Downsample locally before storing. Retain the alpha channel and the original aspect ratio.
export async function emojiPreview(file: File) {
  if (!imageTypes.split(',').includes(file.type) || file.size > 25 * 1024 ** 2)
    throw Error('请选择 25 MB 以内的 PNG、JPEG、WebP、GIF 或 AVIF 图片。')
  const image = await createImageBitmap(file).catch(() => { throw Error('无法读取这张表情图片。') })
  try {
    const scale = Math.min(1, 192 / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/webp', .92)
  } finally {
    image.close()
  }
}
