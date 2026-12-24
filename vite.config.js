import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cpSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

// Keep the PDF renderer local, including fonts and character maps.
export default defineConfig({
  plugins: [react(), {
    name: 'local-pdf-resources',
    buildStart() {
      for (const folder of ['cmaps', 'standard_fonts']) {
        const dir = resolve('public/pdfjs', folder)
        mkdirSync(dir, {recursive: true})
        cpSync(resolve('node_modules/pdfjs-dist', folder), dir, {recursive: true})
      }
    }
  }],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/data/**', '**/.runtime/**', '**/*.sqlite*'] },
    proxy: { '/api': { target: 'http://127.0.0.1:' + (process.env.PORT || 3000), changeOrigin: false } }
  }
})
