import { createServer } from '../server/app.mjs'

const publicUrl = process.env.PUBLIC_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL
    : undefined)

const server = createServer({
  dataDir: process.env.DATA_DIR || '/tmp/printdrop',
  publicUrl,
  host: '0.0.0.0',
})

export default function handler(req, res) {
  server.emit('request', req, res)
}
