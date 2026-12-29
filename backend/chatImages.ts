import { attachmentImageLimit } from '../packages/shared/agent.ts'
import { inlineImage } from './coverImage.ts'
import { sourceUrl } from './publicSource.ts'

// Parse only image fields and explicit Markdown images. Never treat prose as a local path.
export class ChatImages {
  readonly images: string[] = []
  private size = 0

  add(value: unknown) {
    if (typeof value !== 'string' || !value) return
    const src = /^https:\/\//i.test(value) ? sourceUrl(value).href : inlineImage(value)
    if (this.images.includes(src)) return
    this.size += src.length
    if (this.images.length >= 12 || this.size > attachmentImageLimit) throw Error('模型返回的图片过多或过大，请减少图片。')
    this.images.push(src)
  }

  read(message: any): string {
    let text = typeof message?.content === 'string' ? message.content : ''
    const parts = Array.isArray(message?.content) ? message.content : []
    for (const part of parts) {
      if (typeof part?.text === 'string') text += part.text
      else this.part(part)
    }
    if (Array.isArray(message?.images)) for (const image of message.images) this.part(image)
    return text
  }

  private part(part: any) {
    this.add(typeof part === 'string' ? part : part?.image_url?.url ?? part?.image_url ?? part?.b64_json
      ?? part?.inline_data?.data ?? part?.inlineData?.data ?? part?.source?.data ?? part?.url
      ?? (part?.type === 'image' ? part.data : undefined))
  }

  reply(content: string) {
    const text = content.replace(/!\[[^\]\n]*\]\(((?:data:image\/(?:png|jpeg|webp);base64,|https:\/\/)[^\s)]+)\)/gi,
      (_, src) => { this.add(src); return '' })
    if (/^data:image\/(?:png|jpeg|webp);base64,/i.test(text.trim())) {
      this.add(text.trim())
      return { text: '', images: this.images }
    }
    if (!text.trim() && !this.images.length) throw Error('模型返回的内容格式不正确')
    return this.images.length ? { text: text.trim(), images: this.images } : { text }
  }
}
