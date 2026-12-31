import { open, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { endpoint, type Connection } from '../packages/shared/agent.ts'
import { noImageCapability } from '../packages/shared/notebookAI.ts'
import { codexImage } from './agentCli.ts'
import { apiUsage, type Metered } from './tokenUsage.ts'

const maxBytes = 16 * 1024 * 1024
const maxResponse = 24 * 1024 * 1024
const invalid = '模型返回的图片无效，请重新生成。'
const tooLarge = '模型返回的图片过大，请降低分辨率后重试。'

// Only accept binary image fields from the provider, never agent text, SVG, HTML or remote URLs.
function raster(bytes: Buffer) {
  if (bytes.length > maxBytes) throw Error(tooLarge)
  const mime = bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'png'
    : bytes.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'jpeg'
    : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' ? 'webp' : ''
  if (!mime) throw Error(invalid)
  return 'data:image/' + mime + ';base64,' + bytes.toString('base64')
}

export function inlineImage(value: unknown) {
  if (typeof value !== 'string' || !value) throw Error(noImageCapability)
  if (value.length > maxResponse) throw Error(tooLarge)
  const raw = value.replace(/^data:image\/(?:png|jpeg|webp);base64,/i, '')
  if (!/^[a-zA-Z0-9+/]+={0,2}$/.test(raw)) throw Error(invalid)
  return raster(Buffer.from(raw, 'base64'))
}

// Some Codex versions expose only a savedPath on the completed imageGeneration item.
// Resolve it inside this temporary thread's output directory, never from a message or file link.
export async function codexOutput({ thread, image }: Awaited<ReturnType<typeof codexImage>>) {
  if (image.result) return inlineImage(image.result)
  if (!image.savedPath || !/^[a-zA-Z0-9_-]+$/.test(thread)) throw Error('Codex 未返回可读取的图片数据。')
  const root = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'generated_images')
  if (dirname(resolve(image.savedPath)) !== resolve(root, thread)) throw Error(invalid)
  try {
    const base = await realpath(root)
    const file = await realpath(image.savedPath)
    if (dirname(file) !== join(base, thread) || !/\.(png|jpe?g|webp)$/i.test(file)) throw Error(invalid)
    const handle = await open(file, 'r')
    try {
      const info = await handle.stat()
      if (!info.isFile() || info.size > maxBytes) throw Error(invalid)
      return raster(await handle.readFile())
    } finally {
      await handle.close()
    }
  } catch {
    throw Error('无法读取本次 Codex 生成的图片，请重新生成。')
  }
}

export function imageRequest(c: Connection, prompt: string, instructions: string, square = false) {
  const url = new URL(endpoint(c))
  const model = c.model
  const combined = instructions + (square ? '\n画面描述：' : '\n笔记摘录：') + prompt
  const size = square ? '1024x1024' : '1536x1024'
  if ((/^gpt-image-/i.test(model) && !c.full) || url.origin === 'https://api.openai.com') {
    url.pathname = url.pathname.replace(/\/chat\/completions\/?$/, /^gpt-image-/i.test(model) ? '/images/generations' : '/responses')
  }
  if (/\/images\/generations\/?$/.test(url.pathname)) {
    const format = /^gpt-image-/i.test(model) ? { output_format: 'webp', size } : { response_format: 'b64_json' }
    return { url, body: { model, prompt: combined, n: 1, ...format } }
  }
  if (/\/responses\/?$/.test(url.pathname)) {
    return { url, body: {
      model, instructions, input: prompt, store: false, tool_choice: 'required', parallel_tool_calls: false,
      tools: [{ type: 'image_generation', output_format: 'webp', size }],
    } }
  }
  return { url, body: { model, modalities: ['image', 'text'], stream: false, messages: [
    { role: 'system', content: instructions }, { role: 'user', content: prompt },
  ] } }
}

async function apiImage(c: Connection & Metered, prompt: string, instructions: string, signal: AbortSignal, square: boolean) {
  const { url, body } = imageRequest(c, prompt, instructions, square)
  const response = await fetch(url, {
    method: 'POST', redirect: 'error', signal,
    headers: { 'Content-Type': 'application/json', ...(c.key && { Authorization: 'Bearer ' + c.key }) },
    body: JSON.stringify(body),
  })
  const chunks: Uint8Array[] = []
  let length = 0
  const reader = response.body?.getReader()
  while (reader) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.length
    if (length > maxResponse) {
      await reader.cancel()
      throw Error(tooLarge)
    }
    chunks.push(value)
  }
  let data
  try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { /* A provider may send a plain HTTP error. */ }
  if (!response.ok || data?.error) {
    if ([401, 403].includes(response.status)) throw Error('生图请求未获授权，请检查模型连接和权限。')
    if (response.status === 429) throw Error('生图请求受限，请检查额度或稍后重试。')
    const detail = [data?.error?.code, data?.error?.param, data?.error?.message].join(' ')
    if (/content_policy|safety|moderation/i.test(detail)) throw Error('模型拒绝了这次生图请求，请调整摘录。')
    if (response.status === 404 || /modalit|image_generation|unsupported.*(?:image|tool)|image.*not supported|不支持.*(?:图片|生图)/i.test(detail))
      throw Error(noImageCapability)
    throw Error('模型生图请求失败（HTTP ' + response.status + '），请检查连接或稍后重试。')
  }
  c.recordUsage?.(apiUsage(data?.usage))
  if (!data) throw Error('生图接口返回了无法解析的响应。')
  const image = Array.isArray(data.output) && data.output.find((item: any) => item?.type === 'image_generation_call')
  if (image?.status === 'failed') throw Error('模型生成图片失败，请调整摘录或稍后重试。')
  const message = data.choices?.[0]?.message
  if (message?.refusal) throw Error('模型拒绝了这次生图请求，请调整摘录。')
  const part = Array.isArray(message?.content) && message.content.find((item: any) => item?.type === 'image_url')
  const result = data.data?.[0]?.b64_json ?? image?.result ?? message?.images?.[0]?.image_url?.url ?? part?.image_url?.url
  if (data.data?.[0]?.url || (typeof result === 'string' && /^https?:/i.test(result)))
    throw Error('模型只返回了图片链接，请使用支持直接返回图片数据的接口。')
  return inlineImage(result)
}

export async function generateNotebookImage(c: Connection, prompt: string, instructions: string, cwd: string, signal: AbortSignal, square = false) {
  try {
    signal.throwIfAborted()
    if (c.kind === 'api') return await apiImage(c, prompt, instructions, signal, square)
    if (c.kind !== 'codex') throw Error(noImageCapability)
    const result = await codexImage(c, instructions + (square ? '\n画面描述：' : '\n笔记摘录：') + prompt, cwd, signal)
    signal.throwIfAborted()
    return await codexOutput(result)
  } catch (error) {
    if (signal.aborted) throw Error(signal.reason?.name === 'TimeoutError' ? '生成图片超时，请重试。' : '已停止')
    if (error instanceof TypeError) throw Error('生图请求失败，请检查网络和模型连接。')
    throw error
  }
}
