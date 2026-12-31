import test from 'node:test'
import assert from 'node:assert/strict'
import { crop, dragBox, fitCrop, hit, mark, original, pathMark, resize, transform } from '../apps/image-editor/scene.ts'

test('旋转或翻转整张图片，标记和贴图沿用同一坐标变换，原图不变', () => {
  const scene = original('photo', 800, 600)
  const sticker = { ...mark('sticker', { x: 35, y: 81 }), src: 'seal', angle: 15, w: 44, h: 20 }
  scene.marks.push(sticker, pathMark(mark('arrow', {x: 0, y: 0}), [{x: 5, y: 10}, {x: 30, y: 20}]))
  const right = transform(scene, 'right')
  assert.equal(right.width, 600)
  assert.equal(right.height, 800)
  assert.deepEqual(right.marks[0], { ...sticker, x: 519, y: 35, angle: 105 })
  assert.equal(scene.marks[0].angle, 15)
  assert.deepEqual(transform(right, 'left'), scene)
  for (const action of ['half', 'horizontal', 'vertical']) {
    assert.deepEqual(transform(transform(scene, action), action), scene)
  }
})

test('裁剪和等比缩放保留标注的相对位置及原始像素来源', () => {
  const scene = original('photo', 1536, 1024)
  scene.marks.push(pathMark(mark('line', {x: 0, y: 0}), [{x: 50, y: 120}, {x: 150, y: 160}]))
  const box = fitCrop(scene.width, scene.height, 16 / 9)
  assert.deepEqual(box, { x: 0, y: 80, w: 1536, h: 864 })
  const result = resize(crop(scene, box), 768, 432)
  assert.equal(result.base.src, 'photo')
  assert.equal(result.marks[0].x, 50)
  assert.equal(result.marks[0].y, 30)
  assert.deepEqual(result.marks[0].points, [{x: -25, y: -10}, {x: 25, y: 10}])
  assert.equal(scene.marks[0].y, 140)
  assert.deepEqual(dragBox({x: 50, y: 60}, {x: 20, y: 10}, 1), {x: 20, y: 30, w: 30, h: 30})
})

test('旋转贴图后按新边界命中，拒绝无效或超限的画布', () => {
  const sticker = { ...mark('sticker', { x: 50, y: 50 }), w: 80, h: 20, angle: 90 }
  assert.ok(hit(sticker, { x: 50, y: 80 }, 0))
  assert.ok(!hit(sticker, { x: 80, y: 50 }, 0))
  for (const [w, h] of [[0, 100], [16385, 10], [9000, 5000], [NaN, 100]]) {
    assert.throws(() => original('photo', w, h), /图片尺寸/)
  }
})
