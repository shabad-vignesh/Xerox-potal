import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { getFileBlob } from './store'
import { previewKind } from './validate'
export { pageNumbers } from './validate'

// Document URLs, the PDF worker and any pending local read all share
// the lifetime of the selected file in the preview.
export async function loadFile(file, signal) {
  const blob = await getFileBlob(file.id)
  signal.throwIfAborted()
  if (!blob) {
    throw Object.assign(new Error('Unable to load file'), { status: 404 })
  }

  const kind = previewKind(file.type, file.name)
  if (kind === 'pdf') {
    const [pdfjs, data] = await Promise.all([import('pdfjs-dist'), blob.arrayBuffer()])
    signal.throwIfAborted()
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
    const task = pdfjs.getDocument({
      data,
      isEvalSupported: false,
      stopAtErrors: true,
      cMapUrl: '/pdfjs/cmaps/',
      cMapPacked: true,
      standardFontDataUrl: '/pdfjs/standard_fonts/',
    })
    signal.addEventListener('abort', () => task.destroy(), { once: true })
    const pdf = await task.promise
    return { kind: 'pdf', pdf, blob, count: pdf.numPages }
  }

  if (kind === 'image') {
    const image = new Image()
    image.src = URL.createObjectURL(blob)
    signal.addEventListener('abort', () => URL.revokeObjectURL(image.src), { once: true })
    try {
      await image.decode()
      return { kind: 'image', image, blob, count: 1 }
    } catch {
      URL.revokeObjectURL(image.src)
      return { kind: 'other', blob, count: 1 }
    }
  }

  if (kind === 'text') {
    const text = await blob.text()
    signal.throwIfAborted()
    return { kind: 'text', text, blob, count: 1 }
  }

  return { kind: 'other', blob, count: 1 }
}

export function downloadFile(blob, name) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name || 'download'
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function drawPage(canvas, pdf, number, signal, print = false) {
  const page = await pdf.getPage(number)
  signal.throwIfAborted()
  const { width, height } = page.getViewport({ scale: 1 })
  const scale = print
    ? Math.min(3, Math.sqrt(9_000_000 / (width * height)), 8192 / Math.max(width, height))
    : 2400 / Math.max(width, height)
  const viewport = page.getViewport({ scale })
  canvas.width = Math.max(1, Math.ceil(viewport.width))
  canvas.height = Math.max(1, Math.ceil(viewport.height))
  const render = page.render({
    canvasContext: canvas.getContext('2d'),
    viewport,
    intent: print ? 'print' : 'display',
  })
  const cancel = () => render.cancel()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    await render.promise
  } finally {
    signal.removeEventListener('abort', cancel)
    page.cleanup()
  }
  return { width, height }
}

// Print just the chosen file in a same-origin frame. Encode PDF pages in sequence
// so only one full-size PDF canvas is needed, even on a long document.
export async function printFile({ source, pages, name, host, signal, onProgress }) {
  const frame = document.createElement('iframe')
  frame.className = 'pv-print-frame'
  frame.title = 'Print document'
  frame.tabIndex = -1
  frame.setAttribute('aria-hidden', 'true')
  host.append(frame)
  const doc = frame.contentDocument
  const target = frame.contentWindow
  const urls = []
  const canvas = document.createElement('canvas')
  const dispose = () => {
    frame.remove()
    urls.forEach(url => URL.revokeObjectURL(url))
    urls.length = 0
    signal.removeEventListener('abort', dispose)
  }
  signal.addEventListener('abort', dispose, { once: true })
  try {
    doc.title = name
    const style = doc.createElement('style')
    if (source.kind === 'text') {
      style.textContent = `
        @page { margin: 16mm; }
        body { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10.5pt; line-height: 1.5; color: #111; }
        pre { margin: 0; white-space: pre-wrap; word-break: break-word; font: inherit; }
      `
      doc.head.append(style)
      const pre = doc.createElement('pre')
      pre.textContent = source.text
      doc.body.append(pre)
    } else {
      style.textContent = `
        @page { margin: 0; }
        body { margin: 0; }
        img { display: block; width: 100%; height: 99.9vh; object-fit: contain; break-inside: avoid; }
        img + img { break-before: page; }
      `
      doc.head.append(style)
      for (const number of pages) {
        signal.throwIfAborted()
        onProgress(number)
        const image = doc.createElement('img')
        if (source.pdf) {
          const { width, height } = await drawPage(canvas, source.pdf, number, signal, true)
          const encode = type => new Promise(resolve => canvas.toBlob(resolve, type, 0.96))
          let blob = await encode('image/png')
          // Keep text lossless. Limit memory use on long collections of scans.
          if (pages.length > 12 && blob.size > 1_000_000) blob = await encode('image/jpeg')
          signal.throwIfAborted()
          const url = URL.createObjectURL(blob)
          urls.push(url)
          image.src = url
          // Use the original PDF size, including pages with a different orientation.
          const pageName = 'sheet' + number
          style.sheet.insertRule(`@page ${pageName} { size: ${width}pt ${height}pt; }`)
          image.style.page = pageName
          image.style.height = `${height * 0.999}pt`
        } else {
          image.src = source.image.src
          if (source.image.naturalWidth > source.image.naturalHeight) {
            style.sheet.insertRule('@page { size: landscape; margin: 0; }')
          }
        }
        doc.body.append(image)
        await image.decode()
      }
    }
    signal.throwIfAborted()
    // Some engines return from print() before the dialog closes. Keep the
    // frame intact until afterprint, the next print, or the preview closing.
    target.addEventListener('afterprint', dispose, { once: true })
    target.focus()
    target.print()
  } catch (error) {
    dispose()
    throw error
  } finally {
    canvas.width = canvas.height = 0
  }
}
