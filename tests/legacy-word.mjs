import CFB from 'cfb'

// A Word 97 compound file with separate ANSI and Unicode pieces and a non-body story.
export function legacyDoc({ flags = 0x200, corrupt = false } = {}) {
  const word = Buffer.alloc(4096)
  word.writeUInt16LE(0xa5ec, 0)
  word.writeUInt16LE(0xc1, 2)
  word.writeUInt16LE(flags, 10)
  word.writeUInt16LE(14, 32)
  word.writeUInt16LE(22, 62)
  const first = 'AWH Legacy 97-2003\r'
  const body = '旧版文档中文测试\r第三段 Office 12345。\r'
  const other = '页眉\r'
  word.writeUInt32LE(first.length + body.length, 76)
  word.write(first, 2048, 'latin1')
  word.write(body + other, 2304, 'utf16le')
  const table = Buffer.alloc(40)
  word.writeUInt32LE(2, 418)
  word.writeUInt32LE(36, 422)
  table[2] = 1
  table[5] = 2
  table.writeUInt32LE(28, 6)
  table.writeUInt32LE(first.length, 14)
  table.writeUInt32LE(first.length + body.length + other.length, 18)
  table.writeUInt32LE(0x40000000 | 2048 * 2, 24)
  table.writeUInt32LE(corrupt ? 9999 : 2304, 32)
  const file = CFB.utils.cfb_new()
  CFB.utils.cfb_add(file, 'WordDocument', word)
  CFB.utils.cfb_add(file, flags & 0x200 ? '1Table' : '0Table', table)
  return Buffer.from(CFB.write(file, { type: 'buffer' }))
}
