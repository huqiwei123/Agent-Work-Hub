import { build } from 'vite'
import vue from '@vitejs/plugin-vue'
import { copyFile, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { localAppFileMiB } from '../packages/shared/workshop.ts'

const src = resolve('apps/notebook')
const source = JSON.parse(await readFile(resolve(src, 'manifest.json'), 'utf8'))
const manifest = {
  id: 'notebook-local',
  name: '笔记本（第三方版）',
  description: '独立保存的本地笔记，支持富文本、双向链接、知识图谱、日历和年度回顾。',
  version: '1.0.5',
  settings: [
    { key: 'spellcheck', type: 'switch', label: '拼写检查', default: false },
    { key: 'outlineRuler', type: 'switch', label: '滚动大纲尺', default: false },
  ],
  apiVersion: source.apiVersion,
  entry: 'main.js',
  cardBackground: source.cardBackground,
  permissions: ['storage.read', 'storage.write', 'file.export'],
}
const outDir = resolve('build/exports', manifest.id)
await mkdir(outDir, { recursive: true })
await build({
  configFile: false,
  mode: 'notebook-local',
  publicDir: false,
  envFile: false,
  plugins: [{
    name: 'local-notebook-assets',
    enforce: 'pre',
    transform(code, id) {
      if (dirname(resolve(id)) === src && code.includes('?no-inline')) return code.replaceAll('?no-inline', '?inline')
    },
  }, vue()],
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir,
    emptyOutDir: true,
    license: { fileName: 'THIRD-PARTY-NOTICES.md' },
    lib: { entry: resolve(src, 'main.ts'), formats: ['es'], fileName: () => 'main.js', cssFileName: 'styles' },
    // Local app import copies only the entry and style sheet, not dynamic chunks.
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
})
for (const file of await readdir(outDir)) {
  if (!['main.js', 'styles.css', 'THIRD-PARTY-NOTICES.md'].includes(file)) throw Error('未内联的文件 ' + file)
  if ((await stat(resolve(outDir, file))).size > localAppFileMiB * 1024 ** 2) throw Error('文件超过本地应用限制 ' + file)
}
for (const file of new Set(['icon.png', ...Object.values(manifest.cardBackground)])) {
  await copyFile(resolve(src, file), resolve(outDir, file))
}
await writeFile(resolve(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
console.log(outDir)
