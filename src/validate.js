export const DAY = 24 * 60 * 60 * 1000
export const MiB = 1024 * 1024
export const MAX_FILES = 5
export const MAX_FILE_SIZE = 10 * MiB
export const MAX_TOTAL_SIZE = 25 * MiB
export const MAX_PDF_PAGES = 500
export const MAX_IMAGE_PIXELS = 40_000_000
export const VALID_STATUSES = ['pending', 'printing', 'completed']

const EXT_TO_MIME = new Map([
  ['pdf', 'application/pdf'],
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
])

export function mimeFromFileName(name) {
  const match = /\.([a-z]+)$/i.exec(String(name ?? '').trim())
  return match ? EXT_TO_MIME.get(match[1].toLowerCase()) ?? null : null
}

export function cleanText(value, label, maxLength, required = true) {
  if (!required && (value === undefined || value === null)) return ''
  if (typeof value !== 'string') throw new Error(label + ' is required.')
  const clean = value.normalize('NFC').trim()
  if (required && !clean) throw new Error(label + ' is required.')
  if (clean.length > maxLength || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(clean)) {
    throw new Error('Use up to ' + maxLength + ' valid characters for ' + label.toLowerCase() + '.')
  }
  return clean
}

export function sanitizeFileName(raw) {
  const name = cleanText(raw, 'File name', 255)
  if (/[\r\n/\\\u202a-\u202e\u2066-\u2069]/u.test(name)) {
    throw new Error('Rename this file and try again.')
  }
  return name
}

// Sniff magic bytes to reject disguised or corrupted files without a server.
export function detectMimeFromBytes(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  if (view.length >= 5 &&
      view[0] === 0x25 && view[1] === 0x50 && view[2] === 0x44 && view[3] === 0x46 && view[4] === 0x2d) {
    return 'application/pdf'
  }
  if (view.length >= 8 &&
      view[0] === 0x89 && view[1] === 0x50 && view[2] === 0x4e && view[3] === 0x47 &&
      view[4] === 0x0d && view[5] === 0x0a && view[6] === 0x1a && view[7] === 0x0a) {
    return 'image/png'
  }
  if (view.length >= 3 && view[0] === 0xff && view[1] === 0xd8 && view[2] === 0xff) {
    return 'image/jpeg'
  }
  return null
}

export function validateRequestMeta({ customer, color = 'bw', copies = '1', pages = '', notes = '' }) {
  const cleanCustomer = cleanText(customer, 'Customer name', 80)
  if (color !== 'bw' && color !== 'color') {
    throw new Error('Choose black and white or colour.')
  }
  const copiesStr = String(copies)
  if (!/^[1-9]\d?$/.test(copiesStr)) {
    throw new Error('Choose 1 to 99 copies.')
  }
  const cleanPages = cleanText(pages, 'Page range', 100, false)
  const cleanNotes = cleanText(notes, 'Notes', 500, false)
  return {
    customer: cleanCustomer,
    color,
    copies: Number(copiesStr),
    pages: cleanPages,
    notes: cleanNotes,
  }
}

export function validateFileListMeta(files) {
  if (!files?.length) return 'Choose a PDF, JPG or PNG file.'
  if (files.length > MAX_FILES) return 'Select up to ' + MAX_FILES + ' files per request.'
  for (const file of files) {
    if (!mimeFromFileName(file.name)) return 'Only PDF, JPG and PNG files are supported.'
    if (!file.size) return 'One of the files is empty. Please choose a different file.'
    if (file.size > MAX_FILE_SIZE) return 'Each file must be 10 MB or smaller.'
  }
  if (files.reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL_SIZE) {
    return 'Select up to 25 MB in total.'
  }
  return null
}

// Bad ranges must never silently print the entire document.
export function pageNumbers(value, count) {
  if (!value.trim() || /^all( pages)?$/i.test(value.trim())) {
    return Array.from({ length: count }, (_, i) => i + 1)
  }
  const pages = new Set()
  for (const part of value.split(',')) {
    const match = part.trim().match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/)
    if (!match) return null
    const first = Number(match[1])
    const last = Number(match[2] || match[1])
    if (first < 1 || first > last || last > count) return null
    for (let page = first; page <= last; page++) pages.add(page)
  }
  return [...pages]
}

export function isExpired(createdAt, now = Date.now()) {
  const ts = typeof createdAt === 'number' ? createdAt : Date.parse(createdAt)
  return !Number.isFinite(ts) || now - ts >= DAY
}

export function isValidToken(token) {
  return typeof token === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/.test(token)
}

export function generateId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return 'id-' + Math.random().toString(36).slice(2) + '-' + Date.now().toString(36)
}

export function generateShopToken() {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'
  const bytes = new Uint8Array(18)
  globalThis.crypto.getRandomValues(bytes)
  let out = 'pd-'
  for (const b of bytes) out += alphabet[b % alphabet.length]
  return out
}
