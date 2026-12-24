import { Worker } from 'node:worker_threads'
import multer from 'multer'
import { fileTypeFromBuffer } from 'file-type'
import sharp from 'sharp'

const MiB = 1024 * 1024
const REQUEST_LIMIT = 25 * MiB
const FILE_LIMIT = 10 * MiB
const supported = new Map([
  ['pdf', 'application/pdf'], ['png', 'image/png'],
  ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg']
])

export class Problem extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export function field(value, label, length, required = true) {
  if (!required && value === undefined) return ''
  if (typeof value !== 'string' || (required && !value.trim())) {
    throw new Problem(400, label + ' is required.')
  }
  const clean = value.normalize('NFC').trim()
  if (clean.length > length || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(clean)) {
    throw new Problem(400, 'Use up to ' + length + ' valid characters for ' + label.toLowerCase() + '.')
  }
  return clean
}

export function credentials(body) {
  const email = field(body?.email, 'Email', 254).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) throw new Problem(400, 'Enter a valid email address.')
  const password = body?.password
  if (typeof password !== 'string' || password.length < 8 || password.length > 128 || !password.trim()) {
    throw new Problem(400, 'Use a password between 8 and 128 characters.')
  }
  return { email, password }
}

const parse = multer({
  storage: multer.memoryStorage(),
  defParamCharset: 'utf8',
  limits: {
    files: 5, fileSize: FILE_LIMIT, fields: 5, fieldSize: 4096, parts: 10,
    fieldNestingDepth: 0, fieldArrayIndexLimit: 0
  }
}).array('files', 5)

export function receiveFiles(req, res, next) {
  if (!req.is('multipart/form-data')) throw new Problem(400, 'Select files to upload.')
  if (Number(req.headers['content-length']) > REQUEST_LIMIT + MiB) {
    throw new Problem(413, 'Upload up to 25 MB in total.')
  }
  parse(req, res, err => {
    if (!err) return next()
    if (err.code === 'LIMIT_FILE_SIZE') return next(new Problem(413, 'Each file must be 10 MB or smaller.'))
    if (err.code === 'LIMIT_FILE_COUNT') return next(new Problem(400, 'Select up to 5 files.'))
    next(new Problem(400, 'Invalid upload. Choose up to 5 PDF, JPG or PNG files.'))
  })
}

// Bound the lifetime of the PDF parser and keep it off the HTTP event loop.
function countPages(buffer) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./pdf-check.mjs', import.meta.url), {
      workerData: buffer, resourceLimits: { maxOldGenerationSizeMb: 160 }
    })
    const timer = setTimeout(() => worker.terminate(), 12000)
    worker.once('message', resolve)
    worker.once('error', reject)
    worker.once('exit', () => {
      clearTimeout(timer)
      reject(new Error('PDF check stopped before completing'))
    })
  })
}

function fileName(raw) {
  const name = field(raw, 'File name', 255)
  if (/[\r\n/\\\u202a-\u202e\u2066-\u2069]/u.test(name)) throw new Problem(400, 'Rename this file and try again.')
  return name
}

async function inspect({originalname, buffer, mimetype}) {
  const name = fileName(originalname)
  const type = supported.get(/\.([a-z]+)$/i.exec(name)?.[1].toLowerCase())
  const detected = await fileTypeFromBuffer(buffer.subarray(0, 8192)).catch(() => undefined)
  if (!type || detected?.mime !== type || (mimetype !== 'application/octet-stream' && mimetype !== type)) {
    throw new Problem(400, 'Only valid PDF, JPG and PNG files are supported.')
  }
  let pageCount = 1
  if (type === 'application/pdf') {
    pageCount = await countPages(buffer).catch(() => 0)
    if (!pageCount) throw new Problem(400, 'Choose a readable, unprotected PDF.')
    if (pageCount > 500) throw new Problem(400, 'A PDF can contain up to 500 pages.')
  } else {
    try {
      const image = sharp(buffer, {limitInputPixels: 40_000_000, failOn: 'warning'})
      await image.resize(1, 1).toBuffer()
    } catch {
      throw new Problem(400, 'Choose a readable JPG or PNG up to 40 megapixels.')
    }
  }
  return {name, type, buffer, pageCount}
}

export async function printRequest({body, files}) {
  const customer = field(body.customer, 'Customer name', 80)
  const color = body.color ?? 'bw'
  if (color !== 'bw' && color !== 'color') throw new Problem(400, 'Choose black and white or colour.')
  const copies = body.copies ?? '1'
  if (typeof copies !== 'string' || !/^[1-9]\d?$/.test(copies)) throw new Problem(400, 'Choose 1 to 99 copies.')
  const pages = field(body.pages, 'Page range', 100, false)
  const notes = field(body.notes, 'Notes', 500, false)
  if (!files?.length) throw new Problem(400, 'Select at least one file.')
  if (files.reduce((sum, file) => sum + file.size, 0) > REQUEST_LIMIT) {
    throw new Problem(413, 'Upload up to 25 MB in total.')
  }
  const checked = []
  for (const file of files) checked.push(await inspect(file))
  return {customer, color, copies: Number(copies), pages, notes, files: checked}
}
