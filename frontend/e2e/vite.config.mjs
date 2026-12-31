import { fileURLToPath } from 'node:url'
import { mergeConfig } from 'vite'
import app from '../vite.config.js'

// This config is opt-in. Native builds always bundle the real Wails runtime.
// Keep all generated modules and the actual application entry point in the test.
export default mergeConfig(app, {
  resolve: {
    alias: { '@wailsio/runtime': fileURLToPath(new URL('./runtime.js', import.meta.url)) },
  },
  build: {
    outDir: 'node_modules/.cache/ui',
    minify: false,
    reportCompressedSize: false,
  },
  server: { host: '127.0.0.1', strictPort: true },
  preview: { host: '127.0.0.1', port: 4273, strictPort: true },
})
