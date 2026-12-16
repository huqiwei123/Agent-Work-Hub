import { build, type ViteDevServer } from 'vite'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync } from 'node:fs'
import vue from '@vitejs/plugin-vue'
import { readdir, readFile, writeFile, copyFile, mkdir, rm } from 'node:fs/promises'
import { relative, resolve, sep } from 'node:path'
import { appHash } from '../backend/appHash.ts'
import { cardImageName, type Manifest } from '../packages/shared/model.ts'

async function bundle(src: string, outDir: string, dev: boolean) {
  await build({
    configFile: false,
    plugins: [vue()],
    publicDir: false,
    logLevel: 'warn',
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
      outDir,
      emptyOutDir: true,
      minify: !dev,
      lib: {
        entry: resolve(src, 'main.ts'),
        formats: ['es'],
        fileName: () => 'main.js',
        cssFileName: 'styles',
      },
    },
  })
}

async function buildDirectory(source: string, output: string, dev: boolean) {
  const apps = (await readdir(source, { withFileTypes: true })).filter(
    (dir) => dir.isDirectory() && !dir.name.startsWith('.')
  )
  await mkdir(output, { recursive: true })
  for (const dir of await readdir(output, { withFileTypes: true })) {
    if (dir.isDirectory() && !apps.some((app) => app.name === dir.name))
      await rm(resolve(output, dir.name), { recursive: true })
  }
  for (const dir of apps) {
    const src = resolve(source, dir.name)
    const outDir = resolve(output, dir.name)
    await bundle(src, outDir, dev)
    const manifest: Manifest = JSON.parse(await readFile(resolve(src, 'manifest.json'), 'utf8'))
    for (const file of new Set(Object.values(manifest.cardBackground ?? {}))) {
      if (!cardImageName.test(file)) throw Error('无效的应用卡片背景文件名')
      await copyFile(resolve(src, file), resolve(outDir, file))
    }
    const icon = resolve(src, 'icon.png')
    if (existsSync(icon)) await copyFile(icon, resolve(outDir, 'icon.png'))
    await copyFile(resolve(src, 'manifest.json'), resolve(outDir, 'manifest.json'))
  }
}

export async function buildApps(dev = false) {
  const root = resolve(dev ? 'build/dev' : 'build')
  await buildDirectory('apps', resolve(root, 'builtin-apps'), dev)
  // The installer only needs the digest. Upload the separate package through the market.
  await buildDirectory('local-apps', resolve('build/local-apps'), false)
  const x = resolve('build/local-apps/x-feed')
  const manifest = JSON.parse(await readFile(resolve(x, 'manifest.json'), 'utf8'))
  const hash = appHash(false, manifest, await readFile(resolve(x, 'main.js')), await readFile(resolve(x, 'styles.css')))
  await writeFile(resolve(root, 'x-feed.sha256'), hash)
  await bundle(resolve('packages/checklist'), resolve(root, 'templates/checklist'), dev)
  await copyFile(resolve('packages/checklist/card.webp'), resolve(root, 'templates/checklist/card.webp'))
}

export async function watchApps(server: ViteDevServer) {
  // Use the same Vue compiler mode as the release so X's digest never includes local paths.
  const rebuild = () => promisify(execFile)(process.execPath, ['scripts/apps.mjs', '--dev'], {
    env: { ...process.env, NODE_ENV: 'production' },
  })
  await rebuild()
  const roots = ['apps', 'local-apps', 'packages'].map((dir) => resolve(dir))
  server.watcher.add(roots)
  let timer: NodeJS.Timeout
  let pending = Promise.resolve()
  server.watcher.on('all', (event, file) => {
    if (!['add', 'change', 'unlink', 'unlinkDir'].includes(event)) return
    if (!roots.some((root) => resolve(file).startsWith(root + sep))) return
    clearTimeout(timer)
    // Serialize saves and notify the host only after every output file is ready.
    timer = setTimeout(() => {
      pending = pending
        .then(async () => {
          await rebuild()
          server.ws.send({ type: 'custom', event: 'awh:builtins' })
          console.log('[AWH] 已更新', relative(process.cwd(), file))
        })
        .catch((error) => console.error('[AWH] 应用构建失败', error))
    }, 100)
  })
  server.httpServer?.once('close', () => clearTimeout(timer))
}
