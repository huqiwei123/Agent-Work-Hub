import { isUtf8 } from 'node:buffer'
import { extname } from 'node:path'
import { DOMParser } from '@xmldom/xmldom'
import { unzipSync } from 'fflate'
import readWorkbook from 'read-excel-file/universal-single-thread'
import { extractText } from 'unpdf'
import type { FileLayout } from '../packages/shared/agent.ts'

const MiB = 1024 ** 2
const textType =
  /^\.(md|markdown|txt|csv|tsv|json|jsonl|log|xml|html|css|scss|js|jsx|ts|tsx|vue|mjs|cjs|py|rb|go|rs|java|cs|c|cpp|h|swift|sql|sh|toml|ya?ml|ini|env|tex|rst|srt|vtt|diff|kt|php|bat|ps1)$/i

export function supportsReference(name: string) {
  const ext = extname(name)
  return textType.test(ext) || /^\.env(\..+)?$/i.test(name) || /^\.(pdf|docx|xlsx|pptx|png|jpe?g|webp)$/i.test(ext)
}

export function fileLayout(name: string, size: number, read: () => Buffer): FileLayout | undefined {
  const ext = extname(name).slice(1).toLowerCase()
  if (/^(png|jpe?g|webp|gif|bmp|avif)$/.test(ext)) {
    if (size > 32 * MiB) throw Error('图片超过 32 MiB，无法预览')
    return { format: 'image', image: imageURL(read(), true) }
  }
  if (ext !== 'pdf' && ext !== 'docx' && ext !== 'xlsx' && ext !== 'pptx') return
  if (!size) throw Error('文件为空')
  if (size > 32 * MiB) throw Error('文档超过 32 MiB，无法预览')
  const bytes = read()
  if (ext !== 'pdf') {
    let total = 0
    try {
      unzipSync(bytes, { filter(entry) {
        total += entry.originalSize
        if (total > 64 * MiB) throw Error()
        return false
      } })
    } catch {
      throw Error('无法打开文档，请检查文件格式、解压大小或加密状态')
    }
  }
  return { format: ext, bytes }
}

function imageURL(data: Buffer, viewing = false) {
  const header = data.toString('hex', 0, 12)
  const type = header.startsWith('89504e470d0a1a0a') ? 'png' : header.startsWith('ffd8ff') ? 'jpeg'
    : /^52494646.{8}57454250$/.test(header) ? 'webp'
    : /^47494638(37|39)61/.test(header) ? 'gif' : header.startsWith('424d') ? 'bmp'
    : /^.{8}66747970617669(66|73)$/.test(header) ? 'avif' : ''
  if (!type) throw Error('无法识别图片格式')
  if (!viewing && !['png', 'jpeg', 'webp'].includes(type)) throw Error('该图片格式仅支持查看')
  return 'data:image/' + type + ';base64,' + data.toString('base64')
}

async function officeText(data: Buffer, ext: string) {
  let total = 0
  const parts = unzipSync(data, {
    filter(entry) {
      const include = ext === '.docx' ? entry.name === 'word/document.xml'
        : ext === '.pptx' && /^ppt\/slides\/slide\d+\.xml$/.test(entry.name)
      if (include || ext === '.xlsx') total += entry.originalSize
      if (total > 32 * MiB) throw Error()
      return include
    },
  })
  if (ext === '.xlsx') {
    const sheets = await readWorkbook(data)
    return sheets.map(({ sheet, data }) =>
      [sheet, ...data.map(row => row.map(v => v instanceof Date ? v.toISOString() : v).join('\t'))].join('\n')
    ).join('\n\n')
  }
  const parser = new DOMParser({ errorHandler() { throw Error() } })
  const prefix = ext === '.docx' ? 'w:' : 'a:'
  return Object.keys(parts).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).map(key => {
    const doc = parser.parseFromString(Buffer.from(parts[key]).toString(), 'application/xml')
    return Array.from(doc.getElementsByTagName(prefix + 'p'), p =>
      Array.from(p.getElementsByTagName(prefix + 't'), t => t.textContent).join('')
    ).join('\n')
  }).join('\n\n')
}

export async function fileContent(name: string, size: number, read: () => Buffer) {
  const ext = extname(name).toLowerCase()
  if (!size) throw Error('文件为空')
  if (/^\.(png|jpe?g|webp)$/.test(ext)) {
    if (size > 8 * MiB) throw Error('图片超过 8 MiB，无法引用')
    return { text: '', image: imageURL(read()) }
  }
  if (/^\.(gif|bmp|avif)$/.test(ext)) throw Error('该图片格式仅支持查看')
  if (/^\.(doc|xls|ppt)$/.test(ext)) throw Error('请先将旧版文档转换为 ' + ext.slice(1).toUpperCase() + 'X 格式再上传')
  let text: string
  if (/^\.(pdf|docx|pptx|xlsx)$/.test(ext)) {
    if (size > 16 * MiB) throw Error('文档超过 16 MiB，请拆分后引用')
    try {
      const data = read()
      text = ext === '.pdf' ? (await extractText(new Uint8Array(data))).text.join('\n\n') : await officeText(data, ext)
    } catch {
      throw Error('无法提取正文，请检查文件格式、大小或加密状态')
    }
    if (!text.trim()) throw Error('没有可引用的文字，暂不支持扫描件识别')
    if (text.length > 4 * MiB) throw Error('提取的正文过长，请拆分文档后引用')
  } else {
    if (!supportsReference(name))
      throw Error('该格式可保存和另存，暂不支持预览或引用')
    if (size > 4 * MiB) throw Error('文本超过 4 MiB，请拆分后引用')
    const data = read()
    if (!isUtf8(data) || data.includes(0)) throw Error('请使用 UTF-8 文本文件')
    text = data.toString()
  }
  return { text: text.replace(/\r\n?/g, '\n'), image: '' }
}
