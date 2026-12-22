import type { Artwork } from '../../packages/shared/workshop'

function canvas(icon: boolean) {
  const el = document.createElement('canvas')
  el.width = icon ? 512 : 1000
  el.height = icon ? 512 : 400
  return el.getContext('2d')!
}

function exportArt(ctx: CanvasRenderingContext2D, icon: boolean) {
  const url = ctx.canvas.toDataURL(icon ? 'image/png' : 'image/webp', .86)
  if (url.length > 699000) throw Error('图片超过 512 KiB，请更换更简洁的素材')
  return url
}

export function drawArt(symbol: string, color: string): Artwork {
  function draw(icon: boolean, dark = false) {
    const ctx = canvas(icon)
    const { width, height } = ctx.canvas
    const gradient = ctx.createLinearGradient(0, 0, width, height)
    gradient.addColorStop(0, icon ? '#ffffff' : dark ? '#0d1529' : '#f8fbff')
    gradient.addColorStop(1, color)
    ctx.fillStyle = gradient
    ctx.beginPath()
    ctx.roundRect(0, 0, width, height, icon ? 118 : 0)
    ctx.clip()
    ctx.fill()
    if (!icon) {
      ctx.fillStyle = dark ? '#04091f72' : '#ffffff44'
      ctx.fillRect(0, 0, width, height)
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = '#ffffff18'
        ctx.strokeStyle = '#ffffff36'
        ctx.beginPath()
        ctx.ellipse(810, 274, 178 + i * 72, 167 + i * 29, -.55, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
      }
      ctx.translate(822, 226)
      ctx.rotate(-.16)
    } else ctx.translate(256, 256)
    ctx.shadowColor = '#13224448'
    ctx.shadowBlur = 24
    ctx.shadowOffsetY = 16
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = 'white'
    ctx.font = 'bold ' + (icon ? 310 : 255) + 'px system-ui'
    ctx.fillText(symbol || '✨', 0, 12, icon ? 410 : 325)
    return exportArt(ctx, icon)
  }
  return { icon: draw(true), light: draw(false), dark: draw(false, true) }
}

export async function customArt(file: File, icon: boolean) {
  const image = await createImageBitmap(file)
  const ctx = canvas(icon)
  const { width, height } = ctx.canvas
  const scale = Math.max(width / image.width, height / image.height)
  const w = image.width * scale, h = image.height * scale
  ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h)
  image.close()
  const light = exportArt(ctx, icon)
  if (icon) return { icon: light }
  ctx.fillStyle = '#050d2666'
  ctx.fillRect(0, 0, width, height)
  return { light, dark: exportArt(ctx, icon) }
}
