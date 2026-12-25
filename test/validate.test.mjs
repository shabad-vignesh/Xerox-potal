import assert from 'node:assert/strict'
import test from 'node:test'
import { isInsecureLan, isLocal, safeDecodeSegment } from '../src/api.js'
import {
  DAY,
  MAX_FILE_SIZE,
  MAX_TOTAL_SIZE,
  cleanText,
  detectMimeFromBytes,
  fileExtension,
  generateShopToken,
  isExpired,
  isValidToken,
  mimeFromFileName,
  pageNumbers,
  previewKind,
  sanitizeFileName,
  validateFileListMeta,
  validateRequestMeta,
} from '../src/validate.js'

test('detectMimeFromBytes recognizes PDF, PNG, JPEG and rejects forged headers', () => {
  assert.equal(detectMimeFromBytes(new TextEncoder().encode('%PDF-1.7\n')), 'application/pdf')
  assert.equal(detectMimeFromBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])), 'image/png')
  assert.equal(detectMimeFromBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00])), 'image/jpeg')
  assert.equal(detectMimeFromBytes(new TextEncoder().encode('hello world')), null)
  assert.equal(detectMimeFromBytes(new Uint8Array([0x89, 0x50])), null)
})

test('mimeFromFileName supports all file types safely and sanitizeFileName blocks unsafe names', () => {
  assert.equal(mimeFromFileName('Resume.PDF'), 'application/pdf')
  assert.equal(mimeFromFileName('photo.jpg'), 'image/jpeg')
  assert.equal(mimeFromFileName('photo.webp'), 'image/webp')
  assert.equal(mimeFromFileName('notes.docx'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
  assert.equal(mimeFromFileName('sheet.xlsx'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  assert.equal(mimeFromFileName('readme.txt'), 'text/plain')
  assert.equal(mimeFromFileName('archive.zip'), 'application/zip')
  assert.equal(mimeFromFileName('noext'), 'application/octet-stream')
  // Active web content is neutralized to non-executable download type.
  assert.equal(mimeFromFileName('page.html', 'text/html'), 'application/octet-stream')
  assert.equal(mimeFromFileName('vector.svg', 'image/svg+xml'), 'application/octet-stream')
  assert.equal(fileExtension('deck.PPTX'), 'pptx')
  assert.equal(fileExtension('Makefile'), '')

  assert.equal(previewKind('application/pdf'), 'pdf')
  assert.equal(previewKind('image/webp'), 'image')
  assert.equal(previewKind('text/plain'), 'text')
  assert.equal(previewKind('application/zip'), 'other')

  assert.equal(sanitizeFileName('படிவம்.jpg'), 'படிவம்.jpg')
  assert.throws(() => sanitizeFileName('../evil.pdf'))
  assert.throws(() => sanitizeFileName('a\\b.pdf'))
  assert.throws(() => sanitizeFileName('bad\u202ename.pdf'))
  assert.throws(() => sanitizeFileName(''))
})

test('cleanText and validateRequestMeta enforce limits and valid values', () => {
  assert.equal(cleanText('  Alice  ', 'Name', 20), 'Alice')
  assert.equal(cleanText(undefined, 'Notes', 20, false), '')
  assert.throws(() => cleanText('   ', 'Name', 20))
  assert.throws(() => cleanText('x'.repeat(21), 'Name', 20))
  assert.throws(() => cleanText('bad\u0007text', 'Name', 20))

  assert.deepEqual(
    validateRequestMeta({ customer: 'Ananya', color: 'color', copies: '3', pages: '1-2', notes: 'Staple' }),
    { customer: 'Ananya', color: 'color', copies: 3, pages: '1-2', notes: 'Staple' },
  )
  assert.throws(() => validateRequestMeta({ customer: 'A', color: 'sepia', copies: '1' }))
  assert.throws(() => validateRequestMeta({ customer: 'A', color: 'bw', copies: '0' }))
  assert.throws(() => validateRequestMeta({ customer: 'A', color: 'bw', copies: '100' }))
  assert.throws(() => validateRequestMeta({ customer: 'A', color: 'bw', copies: '1.5' }))
})

test('validateFileListMeta allows any file type while enforcing count, empty and size limits', () => {
  assert.match(validateFileListMeta([]), /Choose/)
  assert.match(validateFileListMeta(Array(6).fill({ name: 'a.pdf', size: 10 })), /up to 5/)
  assert.equal(validateFileListMeta([{ name: 'a.txt', size: 10 }]), null)
  assert.equal(validateFileListMeta([{ name: 'report.docx', size: 1024 }]), null)
  assert.equal(validateFileListMeta([{ name: 'archive.zip', size: 2048 }]), null)
  assert.equal(validateFileListMeta([{ name: 'noext', size: 512 }]), null)
  assert.match(validateFileListMeta([{ name: 'a.pdf', size: 0 }]), /empty/)
  assert.match(validateFileListMeta([{ name: 'a.pdf', size: MAX_FILE_SIZE + 1 }]), /10 MB/)
  assert.match(validateFileListMeta([
    { name: '1.pdf', size: MAX_FILE_SIZE },
    { name: '2.pdf', size: MAX_FILE_SIZE },
    { name: '3.pdf', size: 6 * 1024 * 1024 },
  ]), /25 MB/)
  assert.equal(validateFileListMeta([{ name: 'ok.pdf', size: MAX_TOTAL_SIZE / 5 }]), null)
})

test('pageNumbers parses valid ranges, en-dashes, deduplicates and rejects bad input', () => {
  assert.deepEqual(pageNumbers('', 4), [1, 2, 3, 4])
  assert.deepEqual(pageNumbers('all pages', 3), [1, 2, 3])
  assert.deepEqual(pageNumbers('1, 3–4, 3', 5), [1, 3, 4])
  assert.deepEqual(pageNumbers('5, 1-2', 5), [5, 1, 2])
  assert.equal(pageNumbers('0-2', 5), null)
  assert.equal(pageNumbers('1-6', 5), null)
  assert.equal(pageNumbers('4-2', 5), null)
  assert.equal(pageNumbers('abc', 5), null)
})

test('isExpired and token helpers work reliably', () => {
  const now = Date.now()
  assert.equal(isExpired(now - DAY + 1000, now), false)
  assert.equal(isExpired(now - DAY, now), true)
  assert.equal(isExpired(new Date(now - DAY - 1).toISOString(), now), true)
  assert.equal(isExpired('not-a-date', now), true)

  const token = generateShopToken()
  assert.equal(isValidToken(token), true)
  assert.equal(isValidToken('bad/token'), false)
  assert.equal(isValidToken('short'), false)
  assert.notEqual(generateShopToken(), token)
})

test('URL helpers safely decode tokens and detect localhost vs insecure LAN', () => {
  assert.equal(safeDecodeSegment('pd-abc12345'), 'pd-abc12345')
  assert.equal(safeDecodeSegment('%E0%A4%A'), '')
  assert.equal(isLocal('http://localhost:5173/s/abc'), true)
  assert.equal(isLocal('http://192.168.1.56:5173/s/abc'), false)
  assert.equal(isInsecureLan('http://192.168.1.56:5173/s/abc'), true)
  assert.equal(isInsecureLan('http://localhost:5173/s/abc'), false)
  assert.equal(isInsecureLan('https://printdrop.example.com/s/abc'), false)
})
