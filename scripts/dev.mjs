import { createServer } from 'vite'
await import('../server/index.mjs')
const vite = await createServer()
await vite.listen()
vite.printUrls()
