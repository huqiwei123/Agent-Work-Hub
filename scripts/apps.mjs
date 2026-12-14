import { build } from 'vite'
import vue from '@vitejs/plugin-vue'
import { readdir, copyFile } from 'node:fs/promises'
import { resolve } from 'node:path'
for (const dir of await readdir('apps', { withFileTypes: true })) {
  if (!dir.isDirectory() || dir.name.startsWith('.')) continue
  const src = resolve('apps', dir.name)
  const outDir = resolve('build/builtin-apps', dir.name)
  await build({
    configFile: false,
    plugins: [vue()],
    publicDir: false,
    logLevel: 'warn',
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
      outDir,
      emptyOutDir: true,
      lib: {
        entry: resolve(src, 'main.ts'),
        formats: ['es'],
        fileName: () => 'main.js',
        cssFileName: 'styles',
      },
    },
  })
  await copyFile(resolve(src, 'manifest.json'), resolve(outDir, 'manifest.json'))
}
