import { createServer as httpServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { join, resolve } from 'node:path'
import express from 'express'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import QRCode from 'qrcode'
import { sampleRequests } from './sample.mjs'
import { openStore } from './store.mjs'
import { access, hashPassword, matches } from './access.mjs'
import { credentials, field, printRequest, Problem, receiveFiles } from './validation.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const dist = join(root, 'dist')
const missingShop = () => new Problem(404, 'This shop link is no longer active. Scan the current QR code.')
const missingItem = () => new Problem(404, 'This item was deleted or has expired.')
const limit = (count, minutes) => rateLimit({
  windowMs: minutes * 60_000, limit: count, standardHeaders: 'draft-8', legacyHeaders: false,
  message: {error: 'Too many attempts. Wait a few minutes and try again.'}
})

// Streams carry change notifications only. Always fetch the queue with the
// current cookie so a browser never receives documents from an old session.
function liveQueue(store) {
  const clients = new Set()
  function write(client, message) {
    if (!store.session(client.digest)) return client.res.end()
    client.res.write(message)
  }
  function refresh(shop) {
    for (const client of clients) {
      if (client.shop === shop) write(client, 'data: refresh\n\n')
    }
  }
  const heartbeat = setInterval(() => {
    for (const client of clients) write(client, ': keepalive\n\n')
  }, 20_000)
  const expire = setInterval(() => {
    try {
      for (const shop of store.purge()) refresh(shop)
    } catch (err) {
      console.error('Database cleanup failed.', err.code)
    }
  }, 60_000)
  heartbeat.unref()
  expire.unref()

  return {
    refresh,
    subscribe(req, res) {
      const client = {shop: req.shop.id, digest: req.digest, res}
      res.set({
        'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-store, no-transform',
        'X-Accel-Buffering': 'no'
      })
      clients.add(client)
      res.on('close', () => clients.delete(client))
      res.write(': connected\n\n')
    },
    stop() {
      clearInterval(heartbeat)
      clearInterval(expire)
      for (const client of clients) client.res.end()
    }
  }
}

export function createServer({
  dataDir = process.env.DATA_DIR || join(root, 'data'),
  publicUrl = process.env.PUBLIC_URL,
  host = process.env.HOST || '127.0.0.1',
  now = Date.now,
} = {}) {
  const dataPath = resolve(dataDir)
  if (dataPath.toLowerCase().startsWith(dist.toLowerCase())) throw new Error('Keep DATA_DIR outside dist.')
  const store = openStore(dataPath, now)
  store.purge()
  const app = express()
  if (process.env.VERCEL) app.set('trust proxy', 1)
  const api = express.Router()
  const auth = access(store, {now, host, publicUrl})
  const live = liveQueue(store)
  const attempts = limit(30, 15)
  const uploads = limit(40, 10)

  app.disable('etag')
  app.use(helmet({
    strictTransportSecurity: publicUrl?.startsWith('https:') ? {} : false,
    contentSecurityPolicy: {directives: {
      'script-src': ["'self'", "'wasm-unsafe-eval'"],
      'img-src': ["'self'", 'blob:', 'data:'],
      'font-src': ["'self'", 'blob:', 'data:'],
      'worker-src': ["'self'", 'blob:'],
      'frame-src': ["'self'", 'blob:'],
      'style-src': ["'self'", "'unsafe-inline'"],
      'upgrade-insecure-requests': null,
    }}
  }))
  app.use('/api', api)
  api.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store')
    next()
  }, auth.context, express.json({limit: '16kb'}))

  api.get('/session', (req, res) => res.json(auth.describe(req)))
  api.post('/register', attempts, async (req, res) => {
    const name = field(req.body?.name, 'Shop name', 80)
    const {email, password} = credentials(req.body)
    const shop = store.createShop({name, email, password: await hashPassword(password)})
    if (!shop) throw new Problem(409, 'This email is already registered. Sign in to continue.')
    auth.startSession(req, res, shop)
  })
  api.post('/login', attempts, async (req, res) => {
    const {email, password} = credentials(req.body)
    const shop = store.login(email)
    if (!await matches(password, shop?.password)) throw new Problem(401, 'Incorrect email or password.')
    auth.startSession(req, res, shop)
  })
  api.post('/demo', limit(25, 10), async (req, res) => {
    const shop = store.createShop({name: 'Campus Prints', samples: await sampleRequests(now())})
    auth.startSession(req, res, shop)
  })
  api.post('/logout', (req, res) => {
    auth.endSession(req, res)
    res.json({shop: null})
  })

  function lookup(req, res, next) {
    req.destination = store.byToken(req.params.token)
    if (!req.destination) throw missingShop()
    next()
  }
  api.get('/upload/:token', limit(120, 1), lookup, (req, res) => res.json({name: req.destination.name}))

  let inFlight = 0
  function capacity(req, res, next) {
    if (inFlight >= 4) throw new Problem(503, 'The upload queue is busy. Please try again shortly.')
    inFlight++
    res.once('close', () => { inFlight-- })
    next()
  }
  api.post('/upload/:token', uploads, lookup, capacity, receiveFiles, async (req, res) => {
    const request = await printRequest(req)
    // A shop can revoke a link while an upload is still being validated.
    if (!store.byToken(req.params.token)) throw missingShop()
    const shop = req.destination.id
    const id = store.submit(shop, request)
    live.refresh(shop)
    res.status(201).json({id})
  })

  api.use(auth.requireShop)
  api.get('/events', live.subscribe)
  api.get('/qr', async (req, res) => {
    const {shop} = auth.describe(req)
    const code = await QRCode.toBuffer(shop.uploadUrl, {
      width: 1024, margin: 4, errorCorrectionLevel: 'M', color: {dark: '#121924', light: '#ffffff'}
    })
    res.attachment('shop-qr.png').type('png').send(code)
  })
  api.patch('/shop', (req, res) => {
    const shop = store.rename(req.shop.id, field(req.body?.name, 'Shop name', 80))
    live.refresh(shop.id)
    res.json(auth.describe(req, shop))
  })
  api.post('/shop/reset', (req, res) => {
    const shop = store.resetLink(req.shop.id)
    live.refresh(shop.id)
    res.json(auth.describe(req, shop))
  })

  api.get('/requests', (req, res) => res.json({requests: store.queue(req.shop.id)}))
  api.patch('/requests/:id', (req, res) => {
    const status = req.body?.status
    if (!['pending', 'printing', 'completed'].includes(status)) throw new Problem(400, 'Invalid request status.')
    if (!store.setStatus(req.shop.id, req.params.id, status)) throw missingItem()
    live.refresh(req.shop.id)
    res.json({ok: true})
  })
  api.delete('/requests/:id', (req, res) => {
    if (!store.removeRequest(req.shop.id, req.params.id)) throw missingItem()
    live.refresh(req.shop.id)
    res.json({ok: true})
  })
  api.get('/files/:id', (req, res) => {
    const file = store.file(req.shop.id, req.params.id)
    if (!file) throw missingItem()
    const extension = file.type.split('/')[1]
    res.set('Content-Disposition', 'inline; filename="document.' + extension + '"; filename*=UTF-8\'\'' +
      encodeURIComponent(file.name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16)))
    res.type(file.type).send(Buffer.from(file.bytes))
  })
  api.delete('/files/:id', (req, res) => {
    if (!store.removeFile(req.shop.id, req.params.id)) throw missingItem()
    live.refresh(req.shop.id)
    res.json({ok: true})
  })
  api.use((req, res) => res.status(404).json({error: 'Endpoint not found.'}))

  app.use(express.static(dist, {index: false, redirect: false}))
  app.get('/{*path}', (req, res) => {
    res.set('Cache-Control', 'no-cache').sendFile(join(dist, 'index.html'))
  })
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err)
    if (err instanceof Problem) return res.status(err.status).json({error: err.message})
    if (err.status === 413) return res.status(413).json({error: 'Request too large.'})
    if (err.status === 404) return res.status(404).json({error: 'Page unavailable. Build the frontend first.'})
    if (err.status >= 400 && err.status < 500) return res.status(400).json({error: 'Invalid request.'})
    console.error('Could not process request.', err.code ?? err.name)
    res.status(500).json({error: 'Something went wrong. Please try again.'})
  })
  const server = httpServer(app)
  server.on('close', () => {
    live.stop()
    store.close()
  })
  server.stopStreams = live.stop
  return server
}
