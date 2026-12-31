import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import monacoEditor from 'vite-plugin-monaco-editor'

const port = Number(process.env.WAILS_VITE_PORT) || 5280

export default defineConfig({
  plugins: [
    react(),
    monacoEditor.default({
      // Document editing uses JavaScript for BSON constructors, which shares
      // the TypeScript worker. Queries and diffs also need the editor worker.
      languageWorkers: ['editorWorkerService', 'json', 'typescript'],
      // Don't include other features we don't need
      customWorkers: [],
    }),
  ],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          // Keep Monaco editor in its own chunk
          'monaco-editor': ['monaco-editor'],
        },
      },
    },
  },
  optimizeDeps: {
    include: ['monaco-editor'],
  },
  server: {
    host: '127.0.0.1',
    port,
    strictPort: true,
    hmr: {
      host: '127.0.0.1',
      clientPort: port,
      protocol: 'ws',
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    include: ['src/**/*.{test,spec}.{js,jsx,ts,tsx}'],
  },
})
