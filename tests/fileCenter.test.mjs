import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, unlinkSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { appendAttachments, FileCenter } from '../backend/fileCenter.ts'
import { ledgerSample } from './ledger-sample.mjs'

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'awh-files-'))
  const device = join(root, 'device')
  mkdirSync(device)
  const libraries = []
  const open = (workspace = root) => {
    mkdirSync(join(workspace, '.awh'), { recursive: true })
    const library = new FileCenter(workspace, device)
    libraries.push(library)
    return library
  }
  const write = (name, data) => {
    const path = join(root, name)
    writeFileSync(path, data)
    return path
  }
  t.after(() => {
    for (const library of libraries) library.close()
    rmSync(root, { recursive: true, force: true })
  })
  return { root, write, open, library: open() }
}

test('笔记媒体按文件 ID 分块读取，拒绝非媒体、越界和已删除文件', async t => {
  const { library, write } = setup(t)
  const size = 1024 ** 2
  const { added: [video, audio, file] } = await library.upload([
    write('clip.mp4', Buffer.alloc(size + 11, 7)), write('sound.wav', 'wave'), write('private.txt', 'text'),
  ])
  assert.equal(library.mediaChunk(video.id, 0).bytes.length, size)
  assert.equal(library.mediaChunk(video.id, 1).bytes.length, 11)
  assert.equal(library.mediaChunk(video.id, 2), undefined)
  assert.equal(library.mediaChunk(audio.id, 0).mime, 'audio/wav')
  assert.equal(library.mediaChunk(audio.id, -1), undefined)
  assert.equal(library.mediaChunk(file.id, 0), undefined)
  await library.delete(audio.id)
  assert.equal(library.mediaChunk(audio.id, 0), undefined)
})

test('only uploaded copies are available and names never resolve old references', async t => {
  const { library, root, open, write } = setup(t)
  mkdirSync(join(root, '组一'))
  const source = write('组一/same.md', '开始内容结束')
  const other = write('same.md', 'other')
  write('unselected.txt', 'private')
  assert.deepEqual(library.list(), [])
  const { added: [a, b] } = await library.upload([source, other])
  assert.equal(a.name, 'same.md')
  assert.equal(b.name, 'same (2).md')
  assert.equal(library.list().length, 2)
  writeFileSync(source, '替换原件')
  unlinkSync(other)
  const { version } = await library.preview(a.id)
  const ref = { id: a.id, path: a.name, version, start: 2, end: 4 }
  const prompt = await library.attach('问题', [ref], false)
  assert.match(prompt.text, /内容/)
  assert.doesNotMatch(prompt.text, /组一|替换原件|开始|结束|other|private/)
  assert.equal((await open().preview(b.id)).text, 'other')
  await assert.rejects(library.attach('问题', [{ ...ref, start: -1 }], false), /片段/)
  await assert.rejects(library.attach('问题', [{ ...ref, end: 100 }], false), /片段/)
  await assert.rejects(library.attach('问题', [{ ...ref, id: undefined }], false), /旧版/)
  assert.throws(() => library.rename(a.id, b.name), /同名/)
  assert.throws(() => library.rename(a.id, '../outside.md'))
  assert.throws(() => library.rename(a.id, 'outside.js'))
  ref.path = library.rename(a.id, '重新命名.md')
  assert.match((await library.attach('问题', [ref], false)).text, /重新命名.md/)
  const isolated = open(join(root, 'other-workspace'))
  assert.deepEqual(isolated.list(), [])
  await assert.rejects(isolated.preview(a.id))
  writeFileSync(join(root, '.awh', 'files', a.id), '已替换')
  await assert.rejects(library.attach('问题', [ref], false), /已更新/)
  library.delete(a.id)
  assert.equal(readFileSync(source, 'utf8'), '替换原件')
  await library.upload([write('重新命名.md', '开始内容结束')])
  await assert.rejects(library.attach('问题', [ref], false), /已删除/)
})

test('chat drops use a snapshot without importing files or sending paths', async t => {
  const { library, root, write } = setup(t)
  const path = write('资料.md', '临时内容')
  const note = await library.readChatFile(path)
  writeFileSync(path, '后来修改')
  const image = await library.readChatFile({ name: '附件.png', bytes: Buffer.from('89504e470d0a1a0a', 'hex') })
  const prompt = { text: '问题', images: ['data:image/jpeg;base64,YQ=='] }
  appendAttachments(prompt, [note, image])
  assert.match(prompt.text, /临时内容/)
  assert.ok(!prompt.text.includes(root) && !prompt.text.includes('后来修改'))
  assert.match(prompt.text, /"image":2/)
  assert.match(prompt.images[1], /^data:image\/png;base64,/)
  assert.deepEqual(library.list(), [])
  await assert.rejects(library.readChatFile(write('空白.txt', '   ')), /正文/)
  await assert.rejects(library.readChatFile(write('长文.md', 'a'.repeat(24001))), /过长/)
  assert.throws(() => appendAttachments(prompt, [{ ...image, image: 'https://example.org/a.png' }]), /图片/)
  assert.throws(() => appendAttachments(prompt, [note], 24000), /过长/)
})

test('mixed uploads round-trip binary files and reject internal data and links', async t => {
  const { library, root, write } = setup(t)
  const bytes = Buffer.from([0, 1, 255, 0, 4])
  const invalid = [write('.awh/data.txt', 'private'), write('device/data.txt', 'private'), root]
  if (process.platform !== 'win32') {
    symlinkSync(write('original.txt', 'private'), join(root, 'link.txt'))
    invalid.push(join(root, 'link.txt'))
  }
  for (const file of invalid) await assert.rejects(library.readChatFile(file))
  const { added, failed } = await library.upload([...invalid, write('archive.bin', bytes), write('bad.txt', bytes)])
  assert.equal(failed.length, invalid.length)
  assert.equal(added.length, 2)
  await assert.rejects(library.preview(added[0].id), /暂不支持/)
  await assert.rejects(library.preview(added[1].id), /UTF-8/)
  await assert.rejects(library.preview('../outside.txt'))
  await assert.rejects(library.saveAs(added[0].id, join(root, '.awh', 'copy.bin')))
  const destination = join(root, 'saved.bin')
  await library.saveAs(added[0].id, destination)
  assert.deepEqual(readFileSync(destination), bytes)
  if (process.platform !== 'win32') {
    const path = join(root, '.awh', 'files', added[1].id)
    unlinkSync(path)
    symlinkSync(join(root, 'original.txt'), path)
    await assert.rejects(library.preview(added[1].id), /链接/)
    await assert.rejects(library.saveAs(added[1].id, join(root, 'copy.txt')), /链接/)
  }
})

test('upload limits are separate from preview and conversation limits', async t => {
  const { library, write } = setup(t)
  const { added: [large, long] } = await library.upload([
    write('large.txt', Buffer.alloc(4 * 1024 ** 2 + 1, 97)),
    write('long.md', 'a'.repeat(24000)),
  ])
  await assert.rejects(library.preview(large.id), /4 MiB/)
  const { version } = await library.preview(long.id)
  const ref = { id: long.id, path: long.name, version, start: 0, end: 24000 }
  await assert.rejects(library.attach('问题', [ref], false), /过长/)
  assert.match((await library.attach('问题', [{ ...ref, end: 3 }], false)).text, /"aaa"/)
})

test('layout previews use only library copies and keep view-only media out of context', async t => {
  const { library, write, open, root } = setup(t)
  const source = write('扫描.PDF', '%PDF-1.7')
  const { added: [pdf, gif, bad, large] } = await library.upload([
    source, write('动画.gif', 'GIF89a'), write('损坏.docx', 'bad'),
    write('大表格.xlsx', zipSync({ 'xl/data': new Uint8Array(64 * 1024 ** 2 + 1) })),
  ])
  unlinkSync(source)
  const layout = await library.view(pdf.id)
  assert.equal(layout.format, 'pdf')
  assert.equal(Buffer.from(layout.bytes).toString(), '%PDF-1.7')
  assert.match((await library.view(gif.id)).image, /^data:image\/gif;/)
  await assert.rejects(library.preview(gif.id), /仅支持查看/)
  await assert.rejects(library.view(bad.id), /无法打开/)
  await assert.rejects(library.view(large.id), /解压大小/)
  await assert.rejects(library.view('../扫描.PDF'), /标识/)
  await assert.rejects(open(join(root, 'other')).view(pdf.id), /已删除/)
})

test('Office layout bytes stay separate from the extracted text used for context', async t => {
  const { library, write, root } = setup(t)
  const { added } = await library.upload([
    write('文档.docx', zipSync({
      'word/document.xml': strToU8('<w:document xmlns:w="word"><w:p><w:r><w:t>研发 &amp; 计划</w:t></w:r></w:p></w:document>'),
      'word/comments.xml': strToU8('不能发送'),
    })),
    write('演示.pptx', zipSync({
      'ppt/slides/slide1.xml': strToU8('<a:p xmlns:a="drawing"><a:r><a:t>第一张</a:t></a:r></a:p>'),
    })),
    write('表格.xlsx', ledgerSample('2026-05-18')),
  ])
  const refs = []
  for (const { name, id } of added) {
    const view = await library.view(id)
    assert.equal(view.format, name.split('.').pop())
    assert.deepEqual(view.bytes, readFileSync(join(root, name)))
    const { text, version } = await library.preview(id)
    refs.push({ id, version, path: name, start: 0, end: text.length })
  }
  const { text } = await library.attach('对照', refs, false)
  assert.match(text, /研发 & 计划.*第一张.*交易明细.*文具店/s)
  assert.doesNotMatch(text, /不能发送/)
})

test('images require an API connection and never become text prompts', async t => {
  const { library, write } = setup(t)
  const png = readFileSync('frontend/public/icon.png')
  const { added: [file] } = await library.upload([write('图片.png', png)])
  const { image, version } = await library.preview(file.id)
  const refs = [{ id: file.id, path: file.name, version, start: 0, end: 0, image: true }]
  assert.equal(image, 'data:image/png;base64,' + png.toString('base64'))
  await assert.rejects(library.attach('看图', refs, false), /图片输入/)
  const { text, images } = await library.attach('看图', refs, true)
  assert.deepEqual(images, [image])
  assert.doesNotMatch(text, /base64/)
})
