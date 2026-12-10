import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: { plugins: [externalizeDepsPlugin()] },
  preload: {
    // the UI preload bundles the <browser-action-list> element (sandboxed preloads can't require node_modules)
    plugins: [externalizeDepsPlugin({ exclude: ['electron-chrome-extensions'] })],
    build: { rollupOptions: { input: { ui: resolve('src/preload/ui.ts'), page: resolve('src/preload/page.ts') } } }
  },
  renderer: {
    plugins: [react()],
    build: {
      rollupOptions: {
        input: { index: resolve('src/renderer/index.html') }
      }
    }
  }
})
