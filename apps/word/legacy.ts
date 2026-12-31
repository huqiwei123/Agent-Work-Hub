import CFB from 'cfb'

const signature = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
class DocumentError extends Error {}
const invalid = '无法读取旧版 DOC，请检查文件是否损坏，或将其另存为 DOCX 后打开。'

function stream(file: ReturnType<typeof CFB.read>, name: string) {
  const entry = CFB.find(file, '/' + name)
  if (!entry?.content) throw Error(invalid)
  return new DataView(Uint8Array.from(entry.content).buffer)
}

// MS-DOC, Retrieving Text. Read the main story only, excluding footnotes, headers and old edits.
function mainText(file: ReturnType<typeof CFB.read>) {
  const word = stream(file, 'WordDocument')
  if (word.getUint16(0, true) !== 0xa5ec || word.getUint16(2, true) < 0xc1) throw Error(invalid)
  const flags = word.getUint16(10, true)
  if (flags & 0x8100) throw new DocumentError('请先解除 DOC 的密码保护再打开。')
  const length = word.getUint32(76, true)
  if (length > 4 * 1024 ** 2) throw new DocumentError('DOC 正文过长，请拆分后打开。')
  const table = stream(file, flags & 0x200 ? '1Table' : '0Table')
  // FibRgFcLcb97.fcClx / lcbClx locate the formatting records and piece table.
  let pos = word.getUint32(418, true)
  const end = pos + word.getUint32(422, true)
  if (end > table.byteLength) throw Error(invalid)
  while (pos < end && table.getUint8(pos) === 1) pos += 3 + table.getUint16(pos + 1, true)
  if (pos + 5 > end || table.getUint8(pos) !== 2) throw Error(invalid)
  const size = table.getUint32(pos + 1, true)
  pos += 5
  // PlcPcd stores n+1 character positions followed by n eight-byte descriptors.
  const count = (size - 4) / 12
  if (!Number.isInteger(count) || count < 1 || pos + size > end || table.getUint32(pos, true) !== 0)
    throw Error(invalid)
  const descriptors = pos + 4 * (count + 1)
  const unicode = new TextDecoder('utf-16le', { ignoreBOM: true })
  const ansi = new TextDecoder('windows-1252')
  const parts: string[] = []
  let start = 0
  for (let i = 0; i < count && start < length; i++) {
    const next = Math.min(length, table.getUint32(pos + 4 * (i + 1), true))
    const fc = table.getUint32(descriptors + 8 * i + 2, true)
    const compressed = (fc & 0x40000000) !== 0
    const offset = (fc & 0x3fffffff) / (compressed ? 2 : 1)
    const bytes = (next - start) * (compressed ? 1 : 2)
    if (next <= start || !Number.isInteger(offset) || offset + bytes > word.byteLength) throw Error(invalid)
    parts.push((compressed ? ansi : unicode).decode(new Uint8Array(word.buffer, offset, bytes)))
    start = next
  }
  if (start !== length) throw Error(invalid)
  return parts.join('')
}

function cleanText(text: string) {
  // Keep displayed field values, never the instructions or linked targets.
  const fields: boolean[] = []
  let hidden = 0
  let start = 0
  const parts: string[] = []
  for (const match of text.matchAll(/[\x13-\x15]/g)) {
    if (!hidden) parts.push(text.slice(start, match.index))
    if (match[0] === '\x13') {
      fields.push(true)
      hidden++
    } else if (fields.length) {
      if (fields.pop()) hidden--
      if (match[0] === '\x14') fields.push(false)
    }
    start = match.index + 1
  }
  if (!hidden) parts.push(text.slice(start))
  return parts.join('').replace(/\x07\x07/g, '\n').replace(/\x07/g, '\t')
    .replace(/\r\n?|[\v\f]/g, '\n').replace(/[\x00-\x08\x0e-\x1f]/g, '').replace(/\n$/, '')
}

export function legacyText(bytes: Uint8Array) {
  if (!signature.every((value, i) => bytes[i] === value)) throw Error(invalid)
  try {
    return cleanText(mainText(CFB.read(bytes, { type: 'array' })))
  } catch (e) {
    if (e instanceof DocumentError) throw e
    throw Error(invalid)
  }
}
