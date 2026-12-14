import { defineConfig } from 'electron-vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'node:path'
export default defineConfig({
  main: {
    build: {
      externalizeDeps: false,
      rollupOptions: {
        input: { index: resolve('backend/main.ts'), service: resolve('backend/service.ts') },
      },
    },
  },
  preload: {
    build: {
      rollupOptions: {
        input: { index: resolve('backend/preload.ts'), sdk: resolve('backend/sdk.ts') },
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: 'frontend',
    plugins: [vue()],
    publicDir: resolve('frontend/public'),
    build: { rollupOptions: { input: resolve('frontend/index.html') } },
  },
})
