import {
  DAY,
  MAX_IMAGE_PIXELS,
  MAX_PDF_PAGES,
  VALID_STATUSES,
  cleanText,
  detectMimeFromBytes,
  generateId,
  generateShopToken,
  isExpired,
  isRasterImageType,
  isValidToken,
  mimeFromFileName,
  sanitizeFileName,
  validateFileListMeta,
  validateRequestMeta,
} from './validate'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

const SHOP_KEY = 'printdrop_shop'
const DB_NAME = 'printdrop_db'
const DB_VERSION = 1
const CHANNEL_NAME = 'printdrop_sync'

let dbPromise = null
const syncChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null

function notifySync(topic) {
  try {
    syncChannel?.postMessage({ topic, at: Date.now() })
  } catch {
    // Ignore closed channel errors.
  }
}

export function subscribeSync(handler) {
  if (!syncChannel) return () => {}
  const onMessage = event => {
    if (event.data?.topic) handler(event.data.topic)
  }
  syncChannel.addEventListener('message', onMessage)
  return () => syncChannel.removeEventListener('message', onMessage)
}

function formatStorageError(err, fallback) {
  if (err?.name === 'QuotaExceededError') {
    return new Error('Browser storage is full. Delete completed requests and try again.')
  }
  return err || new Error(fallback)
}

function openDB() {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('requests')) {
        const requests = db.createObjectStore('requests', { keyPath: 'id' })
        requests.createIndex('createdAt', 'createdAt', { unique: false })
      }
      if (!db.objectStoreNames.contains('files')) {
        const files = db.createObjectStore('files', { keyPath: 'id' })
        files.createIndex('requestId', 'requestId', { unique: false })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => {
      dbPromise = null
      reject(formatStorageError(req.error, 'Could not open local browser storage.'))
    }
  })
  return dbPromise
}

function waitTx(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(formatStorageError(tx.error, 'Browser storage error.'))
    tx.onabort = () => reject(formatStorageError(tx.error, 'Browser storage operation aborted.'))
  })
}

function waitReq(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(formatStorageError(request.error, 'Browser storage error.'))
  })
}

export function getShop() {
  try {
    const raw = localStorage.getItem(SHOP_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed?.id || !parsed?.name || !isValidToken(parsed?.token)) return null
    return parsed
  } catch {
    return null
  }
}

export function saveShop(shop) {
  localStorage.setItem(SHOP_KEY, JSON.stringify(shop))
  notifySync('shop')
  return shop
}

export function createLocalShop(name = 'Campus Prints', demo = true) {
  const shop = {
    id: generateId(),
    name: cleanText(name, 'Shop name', 80),
    token: generateShopToken(),
    demo: Boolean(demo),
    createdAt: new Date().toISOString(),
  }
  return saveShop(shop)
}

export function renameShop(name) {
  const current = getShop()
  if (!current) throw new Error('Shop is not initialized.')
  return saveShop({ ...current, name: cleanText(name, 'Shop name', 80), demo: false })
}

export function resetShopToken() {
  const current = getShop()
  if (!current) throw new Error('Shop is not initialized.')
  return saveShop({ ...current, token: generateShopToken() })
}

export function importShopToken(token, name) {
  const trimmed = String(token ?? '').trim()
  if (!isValidToken(trimmed)) {
    throw new Error('Enter a valid shop ID (letters, numbers, hyphens or underscores).')
  }
  const current = getShop()
  if (!current) {
    return saveShop({
      id: generateId(),
      name: cleanText(name || 'Print Shop', 'Shop name', 80),
      token: trimmed,
      demo: false,
      createdAt: new Date().toISOString(),
    })
  }
  return saveShop({
    ...current,
    token: trimmed,
    name: name ? cleanText(name, 'Shop name', 80) : current.name,
    demo: false,
  })
}

export async function inspectFile(file) {
  const name = sanitizeFileName(file.name)
  if (!file.size) throw new Error('One of the files is empty. Please choose a different file.')

  const mime = mimeFromFileName(name, file.type)
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  const detected = detectMimeFromBytes(head)

  let finalType = mime
  let pageCount = 1

  if (mime === 'application/pdf') {
    if (detected !== 'application/pdf') {
      throw new Error('This PDF file appears corrupted or invalid.')
    }
    const [pdfjs, buffer] = await Promise.all([import('pdfjs-dist'), file.arrayBuffer()])
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
    const task = pdfjs.getDocument({
      data: buffer,
      isEvalSupported: false,
      stopAtErrors: true,
      cMapUrl: '/pdfjs/cmaps/',
      cMapPacked: true,
      standardFontDataUrl: '/pdfjs/standard_fonts/',
    })
    try {
      const pdf = await task.promise
      pageCount = pdf.numPages
      if (!pageCount) throw new Error('Choose a readable, unprotected PDF.')
      if (pageCount > MAX_PDF_PAGES) throw new Error('A PDF can contain up to 500 pages.')
    } catch (err) {
      if (err?.message?.includes('500 pages')) throw err
      throw new Error('Choose a readable, unprotected PDF.')
    } finally {
      await task.destroy().catch(() => {})
    }
  } else if (isRasterImageType(mime)) {
    // If PNG/JPEG header mismatches, store safely as downloadable binary instead of breaking preview.
    if ((mime === 'image/png' && detected !== 'image/png') ||
        (mime === 'image/jpeg' && detected !== 'image/jpeg')) {
      finalType = 'application/octet-stream'
    } else {
      const url = URL.createObjectURL(file)
      try {
        const img = new Image()
        img.src = url
        await img.decode()
        if (img.naturalWidth * img.naturalHeight > MAX_IMAGE_PIXELS) {
          throw new Error('Choose a readable image up to 40 megapixels.')
        }
      } catch (err) {
        if (err?.message?.includes('40 megapixels')) throw err
        // Fall back to downloadable file so unusual image variants can still be accepted.
        finalType = 'application/octet-stream'
      } finally {
        URL.revokeObjectURL(url)
      }
    }
  }

  return {
    id: generateId(),
    name,
    type: finalType,
    size: file.size,
    pageCount,
    blob: file instanceof Blob ? file : new Blob([file], { type: finalType }),
  }
}

export async function addRequest(payload, { skipInspect = false } = {}) {
  const meta = validateRequestMeta(payload)
  const listError = validateFileListMeta(payload.files)
  if (listError) throw new Error(listError)

  const checked = []
  for (const item of payload.files) {
    if (skipInspect && item.blob && item.id && item.type && item.pageCount) {
      checked.push(item)
    } else if (item.blob && item.verified === true) {
      checked.push(item)
    } else {
      const source = item.blob ? new File([item.blob], item.name, { type: item.type }) : item
      checked.push(await inspectFile(source))
    }
  }

  const db = await openDB()
  const requestId = payload.id || generateId()
  const createdAt = payload.createdAt || new Date().toISOString()
  const status = VALID_STATUSES.includes(payload.status) ? payload.status : 'pending'
  const record = {
    id: requestId,
    customer: meta.customer,
    color: meta.color,
    copies: meta.copies,
    pages: meta.pages,
    notes: meta.notes,
    status,
    createdAt,
    files: checked.map(({ id, name, type, pageCount, size }) => ({ id, name, type, pageCount, size })),
  }

  const tx = db.transaction(['requests', 'files'], 'readwrite')
  const reqStore = tx.objectStore('requests')
  const fileStore = tx.objectStore('files')
  reqStore.put(record)
  for (const file of checked) {
    fileStore.put({
      id: file.id,
      requestId,
      name: file.name,
      type: file.type,
      pageCount: file.pageCount ?? 1,
      size: file.size ?? file.blob.size,
      blob: file.blob,
    })
  }
  await waitTx(tx)
  notifySync('requests')
  return record
}

export async function listRequests() {
  const db = await openDB()
  const tx = db.transaction('requests', 'readonly')
  const all = await waitReq(tx.objectStore('requests').getAll())
  const now = Date.now()
  return all
    .filter(item => !isExpired(item.createdAt, now))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
}

export async function setRequestStatus(id, status) {
  if (!VALID_STATUSES.includes(status)) throw new Error('Invalid request status.')
  const db = await openDB()
  const tx = db.transaction('requests', 'readwrite')
  const store = tx.objectStore('requests')
  const existing = await waitReq(store.get(id))
  if (!existing || isExpired(existing.createdAt)) {
    throw new Error('This item was deleted or has expired.')
  }
  existing.status = status
  store.put(existing)
  await waitTx(tx)
  notifySync('requests')
}

export async function getFileBlob(fileId) {
  const db = await openDB()
  const tx = db.transaction(['files', 'requests'], 'readonly')
  const file = await waitReq(tx.objectStore('files').get(fileId))
  if (!file) return null
  const parent = await waitReq(tx.objectStore('requests').get(file.requestId))
  if (!parent || isExpired(parent.createdAt)) return null
  return file.blob
}

export async function removeRequest(requestId) {
  const db = await openDB()
  const tx = db.transaction(['requests', 'files'], 'readwrite')
  const reqStore = tx.objectStore('requests')
  const fileStore = tx.objectStore('files')
  const existing = await waitReq(reqStore.get(requestId))
  if (!existing) return
  for (const file of existing.files || []) {
    fileStore.delete(file.id)
  }
  reqStore.delete(requestId)
  await waitTx(tx)
  notifySync('requests')
}

export async function removeFile(fileId) {
  const db = await openDB()
  const tx = db.transaction(['requests', 'files'], 'readwrite')
  const reqStore = tx.objectStore('requests')
  const fileStore = tx.objectStore('files')
  const file = await waitReq(fileStore.get(fileId))
  if (!file) return false
  fileStore.delete(fileId)
  const parent = await waitReq(reqStore.get(file.requestId))
  if (parent) {
    const remaining = (parent.files || []).filter(item => item.id !== fileId)
    if (remaining.length === 0) {
      reqStore.delete(parent.id)
    } else {
      parent.files = remaining
      reqStore.put(parent)
    }
  }
  await waitTx(tx)
  notifySync('requests')
  return true
}

export async function clearAllRequests() {
  const db = await openDB()
  const tx = db.transaction(['requests', 'files'], 'readwrite')
  tx.objectStore('requests').clear()
  tx.objectStore('files').clear()
  await waitTx(tx)
  notifySync('requests')
}

export async function purgeExpired() {
  const db = await openDB()
  const tx = db.transaction(['requests', 'files'], 'readwrite')
  const reqStore = tx.objectStore('requests')
  const fileStore = tx.objectStore('files')
  const all = await waitReq(reqStore.getAll())
  const now = Date.now()
  let removed = 0
  for (const item of all) {
    if (Date.parse(item.createdAt) <= now - DAY) {
      for (const file of item.files || []) fileStore.delete(file.id)
      reqStore.delete(item.id)
      removed++
    }
  }
  await waitTx(tx)
  if (removed > 0) notifySync('requests')
  return removed
}

export async function seedSampleRequests() {
  const { sampleRequests } = await import('./sample')
  const samples = await sampleRequests()
  for (const req of samples) {
    await addRequest(req, { skipInspect: true })
  }
}

export async function initializeWorkspace() {
  // Best-effort request for persistent storage so browsers don't evict the queue under low disk.
  navigator.storage?.persist?.().catch(() => {})
  let shop = getShop()
  await purgeExpired().catch(() => {})
  if (!shop) {
    shop = createLocalShop('Campus Prints', true)
    // Only seed samples if IndexedDB is genuinely empty (avoids duplicating after localStorage-only clears).
    const existing = await listRequests().catch(() => [])
    if (existing.length === 0) {
      await seedSampleRequests().catch(err => {
        console.error('Could not seed sample requests:', err)
      })
    }
  }
  return shop
}
