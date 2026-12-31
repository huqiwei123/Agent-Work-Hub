import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, linkSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, unlinkSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { appendAttachments, FileCenter } from '../backend/fileCenter.ts'
import { readingInput } from '../backend/readerContext.ts'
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

test('内部文件按工作空间分层，移动和重命名文件夹不影响旧引用', async t => {
  const { library, write, open, root } = setup(t)
  const { added: [old] } = await library.upload([write('资料.txt', '正文')])
  const ref = { id: old.id, path: old.name, version: (await library.preview(old.id)).version, start: 0, end: 2 }
  const projects = library.saveDirectory('', '项目', '')
  const draft = library.saveDirectory('', '草稿', projects.id)
  const other = library.saveDirectory('', '草稿', '')
  assert.throws(() => library.saveDirectory('', ' 草稿 ', projects.id), /同名/)
  assert.throws(() => library.saveDirectory('', '../外部', ''), /有效/)
  assert.throws(() => library.saveDirectory('', '资料', 'local:bad'), /有效/)
  assert.throws(() => library.saveDirectory(projects.id, '项目', draft.id), /子文件夹/)
  assert.throws(() => library.saveDirectory(other.id, '草稿', projects.id), /同名/)
  assert.throws(() => library.removeDirectory(projects.id), /不为空/)
  library.moveFile(old.id, draft.id)
  const { added: [file] } = await library.upload([write('新建.txt', '上传')], draft.id)
  assert.throws(() => library.removeDirectory(draft.id), /不为空/)
  library.saveDirectory(draft.id, '定稿', other.id)
  const again = open()
  assert.equal(again.directories().find(f => f.id === draft.id).parent, other.id)
  assert.equal(again.directories().find(f => f.id === draft.id).name, '定稿')
  assert.equal(again.list().filter(f => f.directory === draft.id).length, 2)
  assert.deepEqual(open(join(root, '独立')).directories(), [])
  const { text } = await again.attach('问题', [ref], false)
  assert.match(text, /正文/)
  assert.doesNotMatch(text, /草稿|定稿/)
  again.moveFile(old.id, '')
  again.delete(file.id)
  again.removeDirectory(draft.id)
  assert.equal(again.list()[0].directory, undefined)
  assert.throws(() => again.moveFile(old.id, draft.id), /有效/)
  assert.equal((await again.preview(old.id)).version, ref.version)
})

test('本机目录保留原有层级、空文件夹和同名子目录，不能成为整理或上传目标', async t => {
  const { library, root, write } = setup(t)
  const dir = join(root, '外部')
  mkdirSync(join(dir, '空文件夹'), { recursive: true })
  for (const group of ['产品', '运营']) {
    mkdirSync(join(dir, group, '计划'), { recursive: true })
    write('外部/' + group + '/计划/安排.md', group)
  }
  const rootId = 'local:' + library.folders.link(dir)
  const { directories, files } = await library.folders.list(true)
  assert.equal(directories.length, 6)
  assert.equal(directories.find(d => d.name === '空文件夹').parent, rootId)
  for (const file of files) {
    const parent = directories.find(d => d.id === file.directory)
    const group = directories.find(d => d.id === parent.parent)
    assert.equal(parent.name, '计划')
    assert.equal(group.parent, rootId)
    assert.equal(group.name, (await library.preview(file.id)).text)
    assert.throws(() => library.moveFile(file.id, ''), /标识/)
    assert.throws(() => library.saveDirectory(parent.id, '改名', ''), /有效/)
    assert.throws(() => library.removeDirectory(parent.id), /有效/)
    await assert.rejects(library.upload([write('文件.md', '上传')], parent.id), /有效/)
  }
  assert.deepEqual(library.list(), [])
})

test('办公应用仅能按 ID 读取对应格式的文件中心副本和有效的关联文件', async t => {
  const { library, root, write } = setup(t)
  const { added: [word, excel, text, legacy] } = await library.upload([
    write('文档.DOCX', 'word'), write('表格.xlsx', 'excel'), write('普通.txt', 'plain'), write('旧文档.DOC', 'legacy'),
  ])
  assert.equal(new TextDecoder().decode((await library.office(word.id, 'word')).bytes), 'word')
  assert.equal((await library.office(legacy.id, 'word')).name, '旧文档.DOC')
  await assert.rejects(library.office(legacy.id, 'excel'), /该格式/)
  assert.equal((await library.office(excel.id, 'excel')).name, '表格.xlsx')
  await assert.rejects(library.office(word.id, 'excel'), /该格式/)
  await assert.rejects(library.office(excel.id, 'word'), /该格式/)
  assert.equal((await library.office(text.id, 'word')).name, '普通.txt')
  await assert.rejects(library.office(text.id, 'devtools'), /该格式/)
  await assert.rejects(library.office(text.id, undefined), /该格式/)
  const folder = join(root, '导入数据')
  mkdirSync(folder)
  write('导入数据/预算.csv', '数量,名称')
  write('导入数据/说明.doc', 'doc')
  library.folders.link(folder)
  const { files } = await library.folders.list(true)
  const csv = files.find(f => f.name.endsWith('.csv'))
  const doc = files.find(f => f.name.endsWith('.doc'))
  assert.equal((await library.office(doc.id, 'word')).name, '说明.doc')
  assert.equal((await library.office(csv.id, 'excel')).name, '预算.csv')
  await assert.rejects(library.office(csv.id, 'word'), /该格式/)
})

test('文件分发复核目标应用，关联目录仅在文件中心列出不能引用的导图与白板', async t => {
  const { library, root, write } = setup(t)
  const dir = join(root, '图表')
  mkdirSync(dir)
  for (const name of ['图.XMind', '稿.excalidraw', '日志.md', '图.png', '无关.bin'])
    write('图表/' + name, name)
  const folder = library.folders.link(dir)
  const { files } = await library.folders.list(true)
  assert.equal(files.length, 4)
  assert.equal((await library.folders.list()).files.length, 2)
  for (const [name, app] of [['图.XMind','xmind'],['稿.excalidraw','whiteboard'],['日志.md','devtools'],['图.png','image-editor']]) {
    const { id } = files.find(f => f.name === name)
    assert.equal((await library.office(id, app)).name, name)
    await assert.rejects(library.office(id, 'excel'), /该格式/)
    await assert.rejects(library.office(id, 'notebook'), /该格式/)
  }
  library.folders.unlink(folder)
  await assert.rejects(library.office(files.find(f => f.name === '图.XMind').id, 'xmind'), /取消关联/)
})

test('关联目录按设备和工作空间保存，仅按需读取原件，复制、同步与修改接口不可用', async t => {
  const { library, root, write, open } = setup(t)
  const folder = join(root, '外部资料')
  mkdirSync(join(folder, '项目'), { recursive: true })
  const original = write('外部资料/项目/记录.md', '开始摘录结束')
  write('外部资料/记录.md', '同名文档')
  write('外部资料/忽略.bin', '二进制')
  const id = library.folders.link(folder)
  assert.equal(library.folders.link(folder), id)
  const { files, folders } = await library.folders.list()
  assert.equal(folders.length, 1)
  assert.equal(files.length, 2)
  assert.notEqual(files[0].id, files[1].id)
  const file = files.find(f => f.folder === '外部资料/项目')
  const preview = await library.view(file.id)
  assert.equal(preview.text, '开始摘录结束')
  assert.equal(existsSync(join(root, '.awh', 'files')), false)
  const ref = { id: file.id, path: file.name, start: 2, end: 4, version: preview.version }
  const { text } = await open().attach('问题', [ref], false)
  assert.match(text, /摘录/)
  assert.doesNotMatch(text, /开始|结束|项目|外部资料|同名文档/)
  assert.deepEqual((await open(join(root, '别处')).folders.list()).folders, [])
  assert.deepEqual(library.list(), [])
  assert.throws(() => library.syncFile(file.id))
  assert.throws(() => library.delete(file.id))
  assert.throws(() => library.rename(file.id, '新文件.md'))
  writeFileSync(original, '修改后的正文')
  await assert.rejects(library.attach('问题', [ref], false), /已更新/)
  assert.equal((await library.preview(file.id)).text, '修改后的正文')
  library.folders.unlink(id)
  await assert.rejects(library.preview(file.id), /取消关联/)
  assert.equal(readFileSync(original, 'utf8'), '修改后的正文')
  assert.notEqual(library.folders.link(folder), id)
  await assert.rejects(library.preview(file.id), /取消关联/)
})

test('关联目录拒绝内部文件、链接、越界标识和失效路径，刷新后可看到新增文件', async t => {
  const { library, root, write } = setup(t)
  const folder = join(root, '资料')
  const sub = join(folder, '子目录')
  mkdirSync(sub, { recursive: true })
  mkdirSync(join(folder, '.awh'))
  write('资料/.awh/内部.txt', '内部')
  const outside = write('外部.txt', '外部')
  linkSync(outside, join(folder, '硬链接.txt'))
  assert.throws(() => library.folders.link(join(root, 'device')))
  assert.throws(() => library.folders.link(join(root, '.awh')))
  const id = library.folders.link(folder)
  assert.equal((await library.folders.list()).files.length, 0)
  const path = write('资料/子目录/笔记.txt', '本机')
  const { files } = await library.folders.list()
  assert.equal(files.length, 1)
  await assert.rejects(library.preview('local:' + id + ':../外部.txt'))
  unlinkSync(path)
  await assert.rejects(library.preview(files[0].id), /不可用/)
  rmSync(sub, { recursive: true })
  mkdirSync(join(root, '其他目录'))
  write('其他目录/笔记.txt', '其他内容')
  symlinkSync(join(root, '其他目录'), sub, 'junction')
  await assert.rejects(library.preview(files[0].id), /不可用/)
  assert.equal((await library.folders.list()).files.length, 0)
  rmSync(folder, { recursive: true })
  assert.match((await library.folders.list()).folders[0].warning, /不可用/)
  library.folders.unlink(id)
  assert.deepEqual((await library.folders.list()).folders, [])
})

test('播放超过文档上限的视频只读所需分块，拒绝伪装、越界、删除和变更', async t => {
  const { library, write } = setup(t)
  const mib = 1024 ** 2
  const bytes = Buffer.alloc(33 * mib + 11, 7)
  bytes.write('ftypisom', 4)
  bytes.fill(81, 33 * mib)
  const { added: [movie, fake, empty, text] } = await library.upload([
    write('样片.MP4', bytes), write('损坏.webm', 'private'), write('空.mov', ''), write('内容.txt', bytes.subarray(0, 12)),
  ])
  const { version } = await library.videoInfo(movie.id)
  assert.equal(library.syncFile(movie.id), undefined)
  await assert.rejects(library.videoInfo(fake.id), /格式/)
  await assert.rejects(library.videoInfo(empty.id), /为空/)
  await assert.rejects(library.videoInfo(text.id), /支持的视频/)
  await assert.rejects(library.office(movie.id, 'video-player'), /格式/)
  for (const index of [-1, 1.5, 34, Infinity]) assert.equal(await library.videoChunk(movie.id, version, index), undefined)
  assert.equal(await library.videoChunk(movie.id, 'old', 1), undefined)
  assert.equal((await library.videoChunk(movie.id, version, 0)).bytes.length, mib)
  assert.deepEqual((await library.videoChunk(movie.id, version, 33)).bytes, Buffer.alloc(11, 81))
  library.rename(movie.id, '改名.MP4')
  assert.equal((await library.videoInfo(movie.id)).version, version)
  library.delete(movie.id)
  assert.equal(await library.videoChunk(movie.id, version, 0), undefined)
})

test('关联视频不复制、不可作为助手引用，替换文件或取消关联后不能继续读旧版本', async t => {
  const { library, root, write } = setup(t)
  const dir = join(root, '录像')
  mkdirSync(dir)
  const bytes = Buffer.from('1a45dfa300010203', 'hex')
  const path = write('录像/会议.mkv', bytes)
  const folder = library.folders.link(dir)
  const { files: [{ id }] } = await library.folders.list(true)
  assert.equal((await library.folders.list()).files.length, 0)
  const first = await library.videoInfo(id)
  assert.equal(first.name, '会议.mkv')
  assert.deepEqual((await library.videoChunk(id, first.version, 0)).bytes, bytes)
  writeFileSync(path, Buffer.concat([bytes, bytes]))
  assert.equal(await library.videoChunk(id, first.version, 0), undefined)
  const second = await library.videoInfo(id)
  assert.notEqual(second.version, first.version)
  library.folders.unlink(folder)
  assert.equal(await library.videoChunk(id, second.version, 0), undefined)
  await assert.rejects(library.videoInfo(id), /取消关联/)
  assert.equal(library.list().length, 0)
  assert.deepEqual(readFileSync(path), Buffer.concat([bytes, bytes]))
})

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

test('笔记、阅读和浏览器助手合并文件中心引用与当前内容，保留片段校验和图片编号', async t => {
  const { library, write } = setup(t)
  const { added: [doc, picture] } = await library.upload([
    write('资料.md', '开头选中部分末尾'), write('图片.png', Buffer.from('89504e470d0a1a0a', 'hex')),
  ])
  const files = [
    { id: doc.id, path: doc.name, version: (await library.preview(doc.id)).version, start: 2, end: 6 },
    { id: picture.id, path: picture.name, version: (await library.preview(picture.id)).version, image: true },
  ]
  const reading = { title: '当前内容', body: '文'.repeat(26000), selection: '选文', images: ['data:image/jpeg;base64,YQ=='] }
  for (const active of ['notebook', 'reader', 'browser']) {
    const article = readingInput({ active, input: '问题', files, reading })
    const prompt = await library.attach('问题', files, true, article)
    assert.match(prompt.text, /当前内容.*选文[\s\S]*问题[\s\S]*选中部分[\s\S]*"image":2/)
    assert.doesNotMatch(prompt.text, /开头|末尾/)
    assert.equal(prompt.images.length, 2)
    assert.equal(reading.images.length, 1)
    await assert.rejects(library.attach('问题', files, false, article), /第三方 API/)
    await assert.rejects(library.attach('问题', [{ ...files[0], version: '旧版本' }], true, article), /已更新/)
  }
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

test('PDF 阅读只按 ID 提供工作空间副本或仍有关联的 PDF', async t => {
  const { library, write, root } = setup(t)
  const folder = join(root, 'PDFs')
  mkdirSync(folder)
  const source = write('PDFs/目录.PDF', '%PDF-1.7')
  const link = library.folders.link(folder)
  const { files: [linked] } = await library.folders.list()
  const { added: [copy, wrong, fake] } = await library.upload([
    source, write('文档.txt', '%PDF-1.5'), write('伪装.pdf', 'not a PDF'),
  ])
  assert.deepEqual(await library.pdf(linked.id), await library.pdf(copy.id))
  library.folders.unlink(link)
  await assert.rejects(library.pdf(linked.id), /取消关联/)
  await assert.rejects(library.pdf(wrong.id), /只支持 PDF/)
  await assert.rejects(library.pdf(fake.id), /有效的 PDF/)
  await assert.rejects(library.pdf(source), /标识/)
  library.delete(copy.id)
  await assert.rejects(library.pdf(copy.id), /已删除/)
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
