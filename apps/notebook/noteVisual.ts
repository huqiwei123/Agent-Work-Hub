import type MarkdownIt from 'markdown-it'
import { isNoteImage } from '../../packages/shared/creative.ts'

const colors = ['slate', 'blue', 'purple', 'green', 'sand']
const operators = ['≤', '≥', '<', '>', '=', '']
const deviceIcons = {
  layers: 'M2 9 7 3h10l5 6v2H2Zm1 6h18M5 19h14',
  train: 'M4 10V8a8 7 0 0 1 16 0v2a8 7 0 0 1-16 0ZM8 4v5a4 4 0 0 0 8 0V4M8 16l-4 6m12-6 4 6M6 20h12',
  swap: 'M3 7h18M3 7l4-4M3 7l4 4m-4 6h18m0 0-4-4m4 4-4 4',
  box: 'M12 2 2 8v9l10 5 10-5V8ZM2 8l10 6 10-6m-10 6v8M7 5l10 6v8',
  move: 'M2 12h20M2 12l4-4m-4 4 4 4m16-4-4-4m4 4-4 4',
  truck: 'M3 17H2V4h13v13H8m7-9h4l3 5v4h-2m-4 0h-1M8 17.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm12 0a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
  server: 'M3 4h18v6H3zm0 10h18v6H3zM6 7h1m-1 10h1',
  display: 'M2 3h20v14H2zM12 17v4m-5 0h10',
}
type Device = { title: string; icon?: keyof typeof deviceIcons }
type Item = {
  title: string; description: string; footer: string; cells: string[]; color: string; src?: string | number
}
export type NoteVisual =
  | { type: 'meter'; title: string; value: number; operator: string; caption: string }
  | { type: 'gallery' | 'list' | 'layers' | 'image'; items: Item[]; devices: Device[]; caption: string }

const string = (value: unknown) => typeof value === 'string' ? value : ''
const strings = (value: unknown) => Array.isArray(value) ? value.map(string).filter(Boolean) : []
export const inlinePhoto = (s: string) => /^data:image\/(?:png|jpeg|webp);base64,[a-zA-Z0-9+/]+=*$/.test(s)

function picture(value: unknown, stored: boolean) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return value
  if (typeof value !== 'string') return
  if (inlinePhoto(value) || (stored && isNoteImage(value))) return value
  if (/^https:\/\/[^\s<>"]+$/i.test(value)) {
    try {
      const url = new URL(value)
      if (!url.username && !url.password) return url.href
    } catch { /* A malformed URL is never loaded. */ }
  }
}

// Only a saved notebook node may address the notebook's own image store.
export function visual(value: unknown, stored = false): NoteVisual | undefined {
  if (!value || typeof value !== 'object') return
  const v = value as Record<string, unknown>
  const caption = string(v.caption)
  const type = v.type
  if (type === 'meter') {
    const operator = string(v.operator)
    if (!operators.includes(operator) || typeof v.value !== 'number' || !(v.value >= 0 && v.value <= 100)) return
    return { type, title: string(v.title), operator, value: v.value, caption }
  }
  if (type !== 'layers' && type !== 'gallery' && type !== 'list' && type !== 'image') return
  if (!Array.isArray(v.items) || !v.items.length) return
  const items: Item[] = []
  for (const row of v.items) {
    if (!row || typeof row !== 'object') return
    const title = string(row.title)
    const description = string(row.description)
    const src = type === 'layers' ? undefined : picture(row.image ?? row.src, stored)
    if (!title && !description && !src) return
    const color = colors.includes(row.color) ? row.color : colors[items.length % colors.length]
    items.push({ title, description, footer: string(row.footer), cells: strings(row.cells), color, src })
  }
  const devices: Device[] = []
  if (Array.isArray(v.devices)) for (const d of v.devices) {
    const title = string(d) || string(d?.title)
    const icon = typeof d?.icon === 'string' && Object.hasOwn(deviceIcons, d.icon) ? d.icon : undefined
    if (title) devices.push({ title, icon })
  }
  return { type, items, devices, caption }
}

export function parseVisual(source: string, stored = false) {
  try { return visual(JSON.parse(source), stored) } catch { return undefined }
}

export function visualText(block: NoteVisual, pictures?: string[]) {
  const text = block.type === 'meter' ? [block.title, block.operator + block.value + '%'] :
    [...block.items.flatMap(row => [
      pictures && typeof row.src === 'string' && (isNoteImage(row.src) || inlinePhoto(row.src))
        ? '【图' + pictures.push(row.src) + '】' : '',
      row.title, row.description, ...row.cells, row.footer,
    ]), ...block.devices.map(d => d.title)]
  return [...text, block.caption].filter(Boolean).join('\n')
}

const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const line = (kind: string, s: string) => s ? '<div class="nv-' + kind + '">' + escape(s) + '</div>' : ''

function renderItem(row: Item, chat: boolean) {
  const src = row.src
  const zoom = chat ? ' tabindex="0" role="button" aria-label="放大图片 ' + escape(row.title) + '"' : ''
  const photo = typeof src === 'string' && (inlinePhoto(src) || isNoteImage(src))
    ? '<img class="nv-photo"' + zoom + ' alt="' + escape(row.title) + '" src="' + src + '">'
    : chat && typeof src === 'string'
      ? '<button type="button" class="nv-missing" data-picture="' + escape(src) + '">加载图片 · ' + escape(new URL(src).hostname) + '</button>'
    : src ? line('missing', typeof src === 'number' ? '未提供图片 ' + src : '外部图片 · ' + new URL(src).hostname) : ''
  const cells = row.cells.length ? '<div class="nv-cells">' + row.cells.map(s => line('cell', s)).join('') + '</div>' : ''
  const info = line('title', row.title) + line('desc', row.description) + cells + line('footer', row.footer)
  return '<div class="nv-item nv-' + row.color + '">' + photo + (info ? '<div class="nv-info">' + info + '</div>' : '') + '</div>'
}

function renderMeter(block: Extract<NoteVisual, { type: 'meter' }>) {
  const ticks = [0, 20, 40, 60, 80, 100].map(n => '<span>' + n + '%</span>').join('')
  const kind = block.operator === '≥' || block.operator === '>' ? ' nv-above' : ''
  return line('desc', block.title) + line('number', block.operator + ' ' + block.value + '%') +
    '<div class="nv-bar' + kind + '" style="--nv-limit:' + block.value + '%"></div><div class="nv-ticks">' + ticks + '</div>'
}

function device({ title, icon }: Device) {
  const path = icon && deviceIcons[icon]
  const svg = path ? '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + path + '"/></svg>' : ''
  return '<div class="nv-device">' + svg + escape(title) + '</div>'
}

export function visualHtml(block: NoteVisual, chat = false) {
  let html = ''
  if (block.type === 'meter') html = renderMeter(block)
  else {
    const arrow = block.type === 'layers' ? '<div class="nv-arrow" aria-hidden="true">⇅</div>' : ''
    html = block.items.map(row => renderItem(row, chat === true)).join(arrow)
    if (block.devices.length) html += arrow + '<div class="nv-devices">' +
      block.devices.map(device).join('') + '</div>'
  }
  return '<div class="nv-block nv-' + block.type + '">' + html + line('caption', block.caption) + '</div>'
}

export function visualFences(md: InstanceType<typeof MarkdownIt>, forEditor = false) {
  const fence = md.renderer.rules.fence!
  md.renderer.rules.fence = (tokens, i, ...rest) => {
    const token = tokens[i]
    const block = token.info.trim() === 'awh-layout' && parseVisual(token.content)
    if (!block && rest[1]?.pending && token.info.trim() === 'awh-layout')
      return '<div class="nv-pending" role="status">正在整理图文…</div>'
    if (!block) return fence(tokens, i, ...rest)
    // The editor parses data only, never arbitrary model-generated HTML.
    if (forEditor) return '<div data-note-visual="' + escape(JSON.stringify(block)) + '"></div>\n'
    return visualHtml(block, rest[1]?.chat === true)
  }
}
