import test from 'node:test'
import assert from 'node:assert/strict'
import { fullText, fromPdf, toPdf } from '../apps/pdf/document.ts'
import { arrange, at } from '../apps/pdf/layout.ts'
import { readingInput } from '../backend/readerContext.ts'

test('100% 在不同窗口和方向完整显示一页，连续模式可定位混合尺寸页', () => {
  const sizes = new Map([[1, { width: 600, height: 800 }], [2, { width: 800, height: 600 }]])
  for (const rotation of [0, 90, 180, 270]) {
    const { frames } = arrange(3, sizes, { width: 780, height: 900 }, rotation, 1)
    frames.forEach((f, i) => {
      assert.ok(f.width <= 780 && f.height <= 900)
      assert.ok(f.width === 780 || f.height === 900)
      assert.equal(f.ratio, 1)
      assert.equal(at(frames, f.top + f.height / 2), i)
    })
  }
})

test('PDF 全文按原页码组织，空白页不占用正文，切换文档后中止', async () => {
  const read = async n => ['正文', '', '结论'][n - 1]
  assert.equal(await fullText(3, read, () => true), '【第 1 页】\n正文\n\n【第 3 页】\n结论\n\n')
  assert.equal(await fullText(1, async () => '', () => true), '')
  let active = true
  await assert.rejects(fullText(3, async () => {
    active = false
    return '文档 A'
  }, () => active), /文档或选区已变化/)
})

test('PDF 阅读助手对超长正文明确报错，扫描件可以只问截图', async () => {
  const ask = (body, selection = '', images = []) => readingInput({
    active: 'pdf', tools: false, input: '解释', files: [],
    reading: { title: '研究报告.pdf', body, selection, images },
  })
  const large = await fullText(5, async () => '段'.repeat(100000), () => true)
  assert.throws(() => ask(large), /仅发送选区/)
  assert.throws(() => ask(''), /框选/)
  const image = 'data:image/jpeg;base64,YQ=='
  const data = ask('', '第 2 页 · 框选区域', [image])
  assert.match(data.text, /当前 PDF.*\n.*框选区域/)
  assert.deepEqual(data.images, [image])
  assert.throws(() => ask('正文', '', ['https://example.invalid/a.jpg']), /无效/)
})

test('缩放和旋转后批注按照 PDF 坐标显示', () => {
  const normal = { convertToPdfPoint: (x, y) => [x / 2, 800 - y / 2] }
  const rotated = { convertToViewportPoint: (x, y) => [y * 3, x * 3] }
  const points = toPdf(normal, { x: 100, y: 80, width: 300, height: 60 })
  assert.deepEqual(points, { x: 50, y: 730, width: 150, height: 30 })
  assert.deepEqual(fromPdf(rotated, points), { x: 2190, y: 150, width: 90, height: 450 })
})
