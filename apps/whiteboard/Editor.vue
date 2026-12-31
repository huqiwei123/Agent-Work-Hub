<script setup lang="ts">
import { markRaw, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import {
  CaptureUpdateAction, Excalidraw, MainMenu, WelcomeScreen, convertToExcalidrawElements,
  getNonDeletedElements, hashElementsVersion, viewportCoordsToSceneCoords,
} from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import type {
  AppState, BinaryFiles, DataURL, ExcalidrawImperativeAPI, ExcalidrawInitialDataState, ExcalidrawProps,
} from '@excalidraw/excalidraw/types'
import type { FileId } from '@excalidraw/excalidraw/element/types'
import { copyOf, editingText, fail, isWebLink, openLink } from '../../packages/sdk/desk'
import { inlineImage } from '../../packages/sdk/images'
import { useAssistantPage } from '../../packages/sdk/assistantPage'
import { toScene } from './convert'
import { exportBoard, saveImages } from './export'
import { bounds, type Board, type Boards } from './scene'

const { board, data, minimap } = defineProps<{ board: Board; data: Boards; minimap: boolean }>()
const emit = defineEmits<{ manage: []; outline: []; create: []; templates: []; import: []; export: []; rename: [] }>()
const host = ref<HTMLDivElement>()
let root: Root | undefined
let api: ExcalidrawImperativeAPI | undefined
let initial: ExcalidrawInitialDataState
const pictures = new Map<string, Promise<string>>()
let revision = 0
let lastHash: number
let savedHash: number
let view = ''
let loaded = false
useAssistantPage(() => {
  const selected = api?.getAppState().selectedElementIds
  const elements = api?.getSceneElements().filter(e => selected?.[e.id])
  return { view: '当前白板', title: board.name,
    selection: elements?.length ? '选中 ' + elements.length + ' 个元素，类型为 ' +
      [...new Set(elements.map(e => e.type))].join('、') : undefined }
})

function overview() {
  if (!minimap || !api) return
  const { scrollX, scrollY, width, height, zoom } = api.getAppState()
  const viewport = { x: -scrollX, y: -scrollY, w: width / zoom.value, h: height / zoom.value }
  const items = api.getSceneElements().filter(e => e.type !== 'text').map(e => ({
    id: e.id, x: e.x, y: e.y, w: e.width, h: e.height,
    fill: e.backgroundColor === 'transparent' ? e.strokeColor : e.backgroundColor,
  }))
  const { x, y, w, h } = bounds([...items, viewport])
  return { items, viewport, viewBox: [x, y, w, h].join(' ') }
}
const map = shallowRef<ReturnType<typeof overview>>()
watch(() => minimap, () => { map.value = overview() })
function jump(event: MouseEvent) {
  const matrix = (event.currentTarget as SVGSVGElement).getScreenCTM()
  if (!map.value || !matrix || !api) return
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
  const { w, h } = map.value.viewport
  api.updateScene({ appState: { scrollX: w / 2 - point.x, scrollY: h / 2 - point.y } })
}

const changed: ExcalidrawProps['onChange'] = async (all, state, files) => {
  if (state.isLoading || !root || state.pendingImageElementId || state.cursorButton === 'down') return
  if (minimap) map.value = overview()
  const elements = getNonDeletedElements(all)
  const hash = hashElementsVersion(elements)
  const { viewBackgroundColor: background, gridModeEnabled: grid, objectsSnapModeEnabled: snap, scrollX, scrollY } = state
  const zoom = state.zoom.value
  const camera = [background, grid, snap, scrollX, scrollY, zoom].join()
  if (!loaded) {
    loaded = true
    if (elements.length && initial.scrollToContent)
      api?.scrollToContent(elements, { fitToContent: true, maxZoom: 1, viewportZoomFactor: .8 })
    view = camera
    savedHash = lastHash = hash
    return
  }
  if (lastHash === hash && view === camera) return
  const seq = ++revision
  const edited = savedHash !== hash || !board.scene
  lastHash = hash
  view = camera
  try {
    const images = edited ? await saveImages(elements, files, pictures) : board.scene!.images
    if (seq !== revision) return
    savedHash = hash
    const scene = { elements: edited ? copyOf(elements) : board.scene!.elements, images, background, scrollX, scrollY, grid, snap }
    board.scene = markRaw(scene)
    board.elements = []
    board.zoom = zoom
    if (edited) board.updated = Date.now()
  } catch (error) {
    if (seq === revision) fail(error)
  }
}

function sticky() {
  if (!api) return
  const state = api.getAppState()
  const { x, y } = viewportCoordsToSceneCoords({
    clientX: state.offsetLeft + state.width / 2, clientY: state.offsetTop + state.height / 2,
  }, state)
  const [note] = convertToExcalidrawElements([{ type: 'rectangle', x: x - 100, y: y - 85,
    width: 200, height: 170, backgroundColor: '#ffec99', fillStyle: 'solid', strokeColor: 'transparent',
    roughness: 0, customData: { sticky: true } }])
  api.updateScene({ elements: [...api.getSceneElements(), note], captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    appState: { selectedElementIds: { [note.id]: true } } })
}
function shortcuts(e: KeyboardEvent) {
  if (editingText(e.target) || document.querySelector('dialog[open], .excalidraw .Modal')) return
  const key = e.key.toLowerCase()
  if ((e.ctrlKey || e.metaKey) && ['o', 's'].includes(key)) {
    e.preventDefault()
    e.stopPropagation()
    if (key === 'o') emit('import')
    else emit('export')
  } else if (key === 'n' && !e.ctrlKey && !e.metaKey && !e.altKey) sticky()
}

function menuIcon(d: string) {
  return h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7,
    strokeLinecap: 'round', strokeLinejoin: 'round' }, h('path', { d }))
}
function render() {
  const { Center, Hints } = WelcomeScreen
  const menu = MainMenu.DefaultItems
  root?.render(h(Excalidraw, {
    langCode: 'zh-CN', name: board.name, initialData: initial, autoFocus: true,
    theme: document.documentElement.dataset.awhTheme === 'dark' ? 'dark' : 'light',
    excalidrawAPI: value => { api = value }, onChange: changed, aiEnabled: false,
    onLinkOpen: ({ link }, event) => {
      if (link && isWebLink(link)) {
        event.preventDefault()
        void openLink(link)
      }
    },
    onLibraryChange: items => {
      if (items.length || data.library?.length) data.library = copyOf(items)
    },
    validateEmbeddable: false,
    UIOptions: { canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: false } },
  },
  h(MainMenu, null,
    h(MainMenu.Item, { onSelect: () => emit('manage'), children: '我的白板' }),
    h(MainMenu.Item, { onSelect: () => emit('create'), children: '新建白板' }),
    h(MainMenu.Item, { onSelect: () => emit('rename'), children: '重命名' }),
    h(MainMenu.Item, { onSelect: () => emit('templates'), children: '白板模板' }),
    h(MainMenu.Item, { onSelect: () => emit('outline'), children: '大纲转思维导图' }),
    h(MainMenu.Item, { onSelect: sticky, shortcut: 'N', children: '便签' }),
    h(MainMenu.Separator),
    h(MainMenu.Item, { onSelect: () => emit('import'), children: '导入白板…' }),
    h(MainMenu.Item, { onSelect: () => emit('export'), children: '导出白板…' }),
    h(menu.SearchMenu), h(menu.CommandPalette), h(menu.Help), h(menu.ClearCanvas),
    h(MainMenu.Separator), h(menu.ChangeCanvasBackground)),
  h(WelcomeScreen, null,
    h(Center, null, h(Center.Logo),
      h(Center.Heading, { children: '灵感白板' }),
      h(Center.Menu, { children: [
        h(Center.MenuItem, { key: 'open', onSelect: () => emit('import'), children: '打开本地文件',
          icon: menuIcon('M3 19V5h7l2 3h9v11z M3 12h18'), shortcut: navigator.platform.startsWith('Mac') ? '⌘ O' : 'Ctrl + O' }),
        h(Center.MenuItem, { key: 'template', onSelect: () => emit('templates'), children: '从模板开始',
          icon: menuIcon('M3 4h18v16H3z M3 10h18 M11 10v10') }),
        h(Center.MenuItem, { key: 'map', onSelect: () => emit('outline'), children: '大纲转思维导图',
          icon: menuIcon('M2 9h6v6H2z M16 3h6v6h-6z M16 15h6v6h-6z M8 12h4 M16 6h-4v12h4') }),
        h(Center.MenuItem, { key: 'note', onSelect: sticky, children: '添加便签', shortcut: 'N',
          icon: menuIcon('M4 3h16v12l-6 6H4z M14 21v-6h6') }),
      ] })),
    h(Hints.MenuHint), h(Hints.ToolbarHint), h(Hints.HelpHint))))
}
const theme = new MutationObserver(render)
watch(() => board.name, render)
onMounted(async () => {
  try {
    const scene = board.scene ? copyOf(board.scene) : toScene(board)
    const files: BinaryFiles = {}
    for (const [id, src] of Object.entries(scene.images)) {
      pictures.set(id, Promise.resolve(src))
      files[id] = { id: id as FileId, dataURL: await inlineImage(src) as DataURL, mimeType: 'image/webp', created: board.updated }
    }
    if (!host.value) return
    // Preserve the old camera until an existing board is edited.
    if (!board.scene && scene.elements.length) {
      scene.scrollX = host.value.clientWidth / (2 * board.zoom) - board.center.x
      scene.scrollY = host.value.clientHeight / (2 * board.zoom) - board.center.y
      scene.grid = data.grid
      scene.snap = data.snap
    }
    initial = {
      elements: scene.elements, files, scrollToContent: scene.scrollX == null,
      libraryItems: data.library && copyOf(data.library),
      appState: { viewBackgroundColor: scene.background, gridModeEnabled: scene.grid, objectsSnapModeEnabled: scene.snap,
        scrollX: scene.scrollX, scrollY: scene.scrollY, zoom: { value: board.zoom } as AppState['zoom'] },
    }
    root = createRoot(host.value)
    render()
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-awh-theme'] })
    window.addEventListener('keydown', shortcuts, true)
  } catch (error) { fail(error) }
})
onBeforeUnmount(() => {
  theme.disconnect()
  window.removeEventListener('keydown', shortcuts, true)
  root?.unmount()
  root = undefined
})
defineExpose({
  output: (format: Parameters<typeof exportBoard>[2]) => {
    if (!api) throw Error('白板加载中')
    return exportBoard(api, board.name, format)
  },
})
</script>
<template>
  <div ref="host" class="editor" />
  <svg v-if="map" class="minimap" :viewBox="map.viewBox" aria-label="点击定位画布" @click="jump">
    <rect v-for="item in map.items" :key="item.id" :x="item.x" :y="item.y" :width="item.w" :height="item.h" :fill="item.fill" />
    <rect :x="map.viewport.x" :y="map.viewport.y" :width="map.viewport.w" :height="map.viewport.h"
      fill="var(--tint)" stroke="var(--blue)" vector-effect="non-scaling-stroke" />
  </svg>
</template>
<style scoped>
.editor { width: 100%; height: 100% }
.editor :deep(.welcome-screen-decor-hint) { white-space: nowrap }
.editor :deep(.welcome-screen-decor-hint__label) { width: auto }
.minimap {
  position: absolute; z-index: 3; bottom: 76px; right: 16px; width: 178px; height: 106px; padding: 9px;
  border-radius: 10px; cursor: crosshair; background: light-dark(white, #232329); box-shadow: 0 1px 8px #0002;
}
@container (max-width: 710px) { .minimap { bottom: 122px } }
</style>
