import test from 'node:test'
import assert from 'node:assert/strict'
import { documentApp, isFileTool, supportsReference } from '../packages/shared/office.ts'
import { videoMime } from '../packages/shared/video.ts'
import { VideoPlayer } from '../backend/videoPlayer.ts'
import { clock, remember, resumable } from '../apps/video-player/playback.ts'
import { parseSubtitles, readSubtitles } from '../apps/video-player/subtitles.ts'

test('文件中心识别常用视频扩展名，不提供全文读取、助手引用或伪装扩展名', () => {
  for (const ext of ['MP4', 'WebM', 'mov', 'M4V', 'mkv', '3gp']) {
    const name = '样片.' + ext
    assert.equal(documentApp(name), 'video-player')
    assert.match(videoMime(name), /^video\//)
    assert.equal(supportsReference(name), false)
  }
  assert.equal(isFileTool('video-player'), false)
  for (const name of ['.mp4', 'mp4', 'x.mp4.js', 'a.mkv.exe', 'a.webm ', '字幕.srt', '轨道.mp3', '列表.m3u8']) {
    assert.equal(videoMime(name), undefined)
    assert.notEqual(documentApp(name), 'video-player')
  }
})

test('播放器只接收当前列表的元数据，换片、隐藏、切换列表和释放后旧地址失效', async () => {
  const files = [{ id: 'local:private-id:1', name: '一.mp4', size: 12 }, { id: 'other-id', name: '二.mp4', size: 12 }]
  let visible = true
  const player = new VideoPlayer(async (action, id, version, part) => {
    const file = files.find(f => f.id === id)
    assert.ok(file)
    if (action === 'libraryVideo') return { name: file.name, version: file.name + 'v' }
    assert.equal(action, 'libraryVideoChunk')
    assert.equal(version, file.name + 'v')
    assert.equal(part, 0)
    return { bytes: Buffer.from('0123456789ab'), size: 12, mime: 'video/mp4' }
  }, () => visible)
  const queue = player.queue({ files, index: 0 })
  assert.ok(!JSON.stringify(queue).includes('private-id'))
  for (const bad of [null, { index: 0 }, { ...queue, index: -1 }, { ...queue, index: '0' }, { ...queue, index: 2 }])
    await assert.rejects(player.select(bad), /选择视频/)
  const get = url => player.response(new Request(url, { headers: { Range: 'bytes=3-6' } }))
  const first = await player.select(queue)
  assert.ok(!first.url.includes('private-id'))
  const range = await get(first.url)
  assert.equal(range.status, 206)
  assert.equal(await range.text(), '3456')
  assert.equal((await get(first.url + '?id=other-id')).status, 404)
  const second = await player.select({ key: queue.key, index: 1 })
  assert.equal(second.name, files[1].name)
  assert.equal((await get(first.url)).status, 404)
  visible = false
  assert.equal((await get(second.url)).status, 404)
  await assert.rejects(player.select(queue))
  player.suspend()
  visible = true
  assert.equal((await get(second.url)).status, 404)
  const other = player.queue({ files, index: 1 })
  await assert.rejects(player.select(queue))
  const latest = await player.select(other)
  player.release(other.key)
  assert.equal((await get(latest.url)).status, 404)
  await assert.rejects(player.select(other))
})

test('快速切换时，较早完成的请求不能恢复旧视频的读取权限', async () => {
  const delayed = Promise.withResolvers()
  const player = new VideoPlayer(async (_, id) => id === 'a' ? delayed.promise : { name: 'b', version: '2' }, () => true)
  const next = player.queue({ files: [{ id: 'a' }, { id: 'b' }], index: 0 })
  const stale = player.select(next)
  const current = await player.select({ ...next, index: 1 })
  assert.equal(current.name, 'b')
  delayed.resolve({ name: 'a', version: '1' })
  await assert.rejects(stale, /取消/)
})

test('断点按文件版本去重，跳过片头、片尾和无效时长，限制历史条数', () => {
  assert.equal(clock(NaN), '00:00')
  assert.equal(clock(3611.5), '1:00:11')
  assert.equal(clock(3599.999), '59:59')
  assert.ok(!resumable(1, 10))
  assert.ok(!resumable(599, 600))
  assert.ok(resumable(5, 8))
  const data = { positions: [] }
  for (let i = 0; i <= 100; i++) remember(data, 'v' + i, 10, 120)
  assert.equal(data.positions.length, 100)
  remember(data, 'v12', 30, 120)
  assert.deepEqual(data.positions[0], { version: 'v12', time: 30 })
  assert.equal(data.positions.length, 100)
  remember(data, 'v12', 120, 120)
  assert.equal(data.positions.length, 99)
  assert.ok(!data.positions.some(p => p.version === 'v12' || p.version === 'v0'))
})

test('字幕兼容 SRT、VTT、中文编码和多行文本，跳过坏时间轴并限制读取大小', async () => {
  assert.deepEqual(parseSubtitles('\uFEFF1\r\n00:00:01,000 --> 00:00:03,120\r\n第一行\r\n第二行\r\n\r\n2\r\n00:60:04,000 --> 00:00:02,000\r\n异常'),
    [{ start: 1, end: 3.12, text: '第一行\n第二行' }])
  assert.deepEqual(parseSubtitles('WEBVTT\n\n00:02.00 --> 00:05.400 line:1\n<b>示例</b>\n\n00:10.000 --> 00:07.000\n逆序'),
    [{ start: 2, end: 5.4, text: '示例' }])
  const file = new File(['1\n00:00:00,000 --> 00:00:01,000\n', Uint8Array.of(0xd6, 0xd0, 0xce, 0xc4)], 'film.SRT')
  assert.equal((await readSubtitles(file))[0].text, '中文')
  await assert.rejects(readSubtitles(new File(['无效'], 'test.vtt')), /未找到/)
  await assert.rejects(readSubtitles({ name: 'test.srt', size: 4 * 1024 ** 2 + 1 }), /4 MiB/)
})
