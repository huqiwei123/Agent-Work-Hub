import { computed, onUnmounted, ref, shallowRef, toRaw } from 'vue'
import { confirmAction, fail, notify, pickFiles, status, uid } from '../../packages/sdk/desk'
import { onDocument } from '../../packages/sdk/openDocument'
import { checkSize, pictureFile } from '../../packages/shared/office'
import { canvas, decode, encode, mime, paint, source, type Pictures } from './paint'
import { original, type Draft, type Scene } from './scene'

export function useDocument(data: { drafts: Draft[] }, reset: () => void) {
  const scene = shallowRef<Scene>()
  const name = ref(''), editing = ref(false), loading = ref(false)
  const saved = ref(''), changed = ref(false), temporary = ref(false)
  const position = ref({ index: 0, count: 0 })
  const pictures: Pictures = new Map()
  const undo = shallowRef<Scene[]>([]), redo = shallowRef<Scene[]>([])
  const originalView = computed(() => !editing.value && !changed.value)
  let originalScene: Scene | undefined
  let serial = 0
  let filePosition = { index: 0, count: 0 }
  let saving = 0
  const accept = '.png,.jpg,.jpeg,.webp,.gif,.avif,.bmp,.svg'
  onUnmounted(window.awh.listen(({ type, payload }) => {
    if (type === 'image-position') filePosition = payload
  }))
  onUnmounted(() => { serial++; clearTimeout(saving) })
  function store(explicit = false) {
    clearTimeout(saving)
    saving = 0
    if (!scene.value || !changed.value || (temporary.value && !explicit)) return
    const s = scene.value
    const id = saved.value || uid()
    const scale = Math.min(1, 180 / Math.max(s.width, s.height))
    const thumb = canvas(Math.max(1, Math.round(s.width * scale)), Math.max(1, Math.round(s.height * scale)))
    const preview = paint(thumb, s, pictures).toDataURL('image/webp', 0.8)
    const draft = { id, scene: s, name: name.value, time: Date.now(), preview }
    const drafts = [draft, ...data.drafts.filter(d => d.id !== id)]
    if (JSON.stringify(drafts).length > 32 * 1024 ** 2 - 256) {
      temporary.value = true
      notify('草稿空间不足，当前更改仅临时保留，请导出副本或清理旧草稿', true)
      return
    }
    data.drafts = drafts
    saved.value = id
    temporary.value = false
    if (explicit) notify('已保存草稿')
  }
  async function saveDraft() {
    if (!changed.value) return
    if (temporary.value && !await confirmAction('保存到工作空间？', '草稿会保留原图，包括裁剪和遮挡前的内容。', '保存')) return
    store(true)
  }
  function commit(next: Scene, record = true) {
    if (!editing.value || !scene.value || loading.value) return
    if (record) {
      undo.value = [...undo.value.slice(-39), scene.value]
      redo.value = []
    }
    scene.value = next
    changed.value = true
    clearTimeout(saving)
    if (!temporary.value) saving = window.setTimeout(() => store(), 240)
  }
  function history(forward: boolean) {
    const [from, to] = forward ? [redo, undo] : [undo, redo]
    const next = from.value.at(-1)
    if (!scene.value || !editing.value || !next) return
    to.value = [...to.value, scene.value]
    from.value = from.value.slice(0, -1)
    commit(next, false)
  }
  async function leave() {
    if (!scene.value || !changed.value) return true
    if (saving) store()
    if (status.saveError) { fail('草稿保存失败，请重试或导出副本'); return false }
    if (temporary.value) return confirmAction('放弃临时修改？', '这些修改还没有保存。取消后可返回并保存草稿或导出。', '放弃')
    return true
  }
  function setPage(title: string, next?: Scene, draftId = '', temp = false, index = { index: 0, count: 0 }) {
    clearTimeout(saving)
    saving = 0
    editing.value = false
    saved.value = draftId
    changed.value = !!draftId
    temporary.value = temp
    position.value = index
    name.value = title
    scene.value = next
    originalScene = draftId ? undefined : next
    undo.value = []
    redo.value = []
    reset()
  }
  async function show(title: string, get: (cache: Pictures) => Promise<Scene>, options: {
    current?: () => boolean; id?: string; temp?: boolean; index?: typeof filePosition
  } = {}) {
    const version = ++serial
    const valid = () => version === serial && (!options.current || options.current())
    loading.value = true
    try {
      const cache: Pictures = new Map()
      const next = await get(cache)
      for (const m of [next.base, ...next.marks]) {
        if (m.src && !cache.has(m.src)) cache.set(m.src, pictures.get(m.src) ?? await decode(m.src))
      }
      if (!valid() || !await leave() || !valid()) return
      pictures.clear()
      for (const [src, img] of cache) pictures.set(src, img)
      setPage(title, next, options.id, options.temp, options.index)
    } catch (error) {
      if (valid()) fail(error)
    } finally { if (serial === version) loading.value = false }
  }
  async function read(blob: Blob, cache: Pictures) {
    checkSize(blob.size)
    const src = await source(blob)
    const img = await decode(src)
    cache.set(src, img)
    return original(src, img.naturalWidth, img.naturalHeight)
  }
  onDocument('image-editor', ({ name, source: key, bytes }, current) =>
    show(name, cache => read(new Blob([bytes.slice()], { type: mime(name) }), cache), {
      current, temp: key.startsWith('local:'), index: filePosition,
    }))
  async function home() {
    if (loading.value || !await leave()) return
    pictures.clear()
    setPage('')
  }
  async function openFile(file: File) {
    if (!pictureFile.test(file.name) && !file.type.startsWith('image/')) return fail('请选择支持的图片')
    await show(file.name, cache => read(file.type ? file : file.slice(0, file.size, mime(file.name)), cache), { temp: true })
  }
  async function pick() {
    const [file] = await pickFiles(accept)
    if (file) await openFile(file)
  }
  const openDraft = (d: Draft) => show(d.name, async () => toRaw(d.scene), { id: d.id })
  async function removeDraft(d: Draft) {
    if (await confirmAction('删除草稿？', '只删除「' + d.name + '」的编辑副本，保留原件。'))
      data.drafts = data.drafts.filter(item => item.id !== d.id)
  }
  function viewOriginal() {
    const src = (originalScene ?? scene.value)?.base.src
    const img = src && pictures.get(src)
    if (src && img) void show(name.value, async () => original(src, img.naturalWidth, img.naturalHeight), {
      temp: temporary.value, index: position.value,
    })
  }
  function finishEditing() {
    if (saving) store()
    if (!changed.value && originalScene) scene.value = originalScene
    editing.value = false
    reset()
  }
  async function copyImage() {
    if (!scene.value) return
    try {
      const s = scene.value
      const png = await encode(paint(canvas(s.width, s.height), s, pictures))
      await window.awh.builtin('copyPicture', new Uint8Array(await png.arrayBuffer()))
      notify('已复制图片')
    } catch (e) { fail(e) }
  }
  return { scene, editing, loading, name, changed, temporary, position, pictures, originalView, undo, redo,
    commit, history, finishEditing, saveDraft, home, openFile, pick, accept, openDraft, removeDraft, viewOriginal, copyImage }
}
