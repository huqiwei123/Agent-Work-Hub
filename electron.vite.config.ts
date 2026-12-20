import { defineConfig } from 'electron-vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'node:path'
import { watchApps } from './scripts/bundles'
export default defineConfig({
  main: {
    build: {
      externalizeDeps: false,
      license: { fileName: 'THIRD-PARTY-NOTICES.md' },
      rollupOptions: {
        input: { index: resolve('backend/main.ts'), service: resolve('backend/service.ts') },
      },
    },
  },
  preload: {
    build: {
      rollupOptions: {
        input: { index: resolve('backend/preload.ts'), sdk: resolve('backend/sdk.ts'), login: resolve('backend/login.ts') },
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: 'frontend',
    server: { host: '127.0.0.1' },
    plugins: [vue(), { name: 'awh-dev-apps', configureServer: watchApps }],
    publicDir: resolve('frontend/public'),
    build: { rollupOptions: { input: resolve('frontend/index.html') } },
  },
})
