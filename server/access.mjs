import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { networkInterfaces } from 'node:os'
import { promisify } from 'node:util'
import { DAY, randomToken } from './store.mjs'
import { Problem } from './validation.mjs'

const derive = promisify(scrypt)
const cookie = 'printdrop_session'
const digest = (value) => createHash('sha256').update(value).digest('hex')

export async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const key = await derive(password, salt, 64, {N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024})
  return salt + ':' + key.toString('hex')
}

export async function matches(password, record) {
  // Do the same amount of work when the address is unknown.
  const candidate = await hashPassword(password, record?.split(':')[0])
  return !!record && timingSafeEqual(Buffer.from(candidate), Buffer.from(record))
}

export function lanAddress() {
  return Object.values(networkInterfaces()).flat()
    .find(net => net && net.family === 'IPv4' && !net.internal &&
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(net.address))?.address
}

export function access(store, {now, host, publicUrl}) {
  const configured = publicUrl ? new URL(publicUrl) : null
  if (configured && (!['http:', 'https:'].includes(configured.protocol) || configured.pathname !== '/' ||
      configured.search || configured.hash || configured.username || configured.password)) {
    throw new Error('PUBLIC_URL must be a web origin such as https://print.example.com')
  }
  const lan = host === '0.0.0.0' ? lanAddress() : null

  function context(req, res, next) {
    const hostHeader = req.headers.host
    if (!hostHeader || !/^[a-z0-9.\-[\]:]+$/i.test(hostHeader)) throw new Problem(400, 'Invalid host.')
    let address
    try {
      address = new URL(req.protocol + '://' + hostHeader)
    } catch {
      throw new Problem(400, 'Invalid host.')
    }
    const origin = req.get('origin')
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
        (req.get('sec-fetch-site') === 'cross-site' ||
         (origin && origin !== address.origin && origin !== configured?.origin))) {
      throw new Problem(403, 'Open this page directly and try again.')
    }
    if (lan && ['localhost', '127.0.0.1', '[::1]', '0.0.0.0'].includes(address.hostname)) {
      address.hostname = lan
    }
    req.publicOrigin = configured?.origin ?? address.origin
    const session = req.headers.cookie?.split(';').map(pair => pair.trim())
      .find(pair => pair.startsWith(cookie + '='))?.slice(cookie.length + 1)
    req.digest = session && digest(session)
    req.shop = req.digest && store.session(req.digest)
    next()
  }

  function describe(req, shop = req.shop) {
    if (!shop) return {shop: null}
    const {id, name, email, token, demoUntil} = shop
    const uploadUrl = req.publicOrigin + '/s/' + token
    return {shop: {id, name, email: email ?? '', token, demo: demoUntil != null, uploadUrl}}
  }

  function endSession(req, res) {
    if (req.digest) store.logout(req.digest)
    if (req.shop?.demoUntil) store.removeDemo(req.shop.id)
    if (res) res.clearCookie(cookie, {path: '/'})
  }

  function startSession(req, res, shop) {
    const token = randomToken()
    const maxAge = shop.demoUntil ? DAY : 7 * DAY
    endSession(req)
    store.issueSession(digest(token), shop.id, now() + maxAge)
    res.cookie(cookie, token, {
      httpOnly: true, sameSite: 'lax', path: '/', maxAge,
      secure: req.secure || configured?.protocol === 'https:'
    })
    res.json(describe(req, shop))
  }

  function requireShop(req, res, next) {
    if (!req.shop) throw new Problem(401, 'Sign in to access your shop.')
    next()
  }
  return {context, describe, startSession, endSession, requireShop}
}
