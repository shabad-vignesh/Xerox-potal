import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

// Document URLs, the PDF worker and any pending network request all share
// the lifetime of the selected file in the preview.
export async function loadFile(file, signal) {
  const response = await fetch('/api/files/' + encodeURIComponent(file.id), {
    cache: 'no-store',
    signal,
  })
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new Event('session-expired'))
    throw Object.assign(new Error('Unable to load file'), { status: response.status })
  }
  if (file.type !== 'application/pdf') {
    const blob = await response.blob()
    signal.throwIfAborted()
    const image = new Image()
    image.src = URL.createObjectURL(blob)
    signal.addEventListener('abort', () => URL.revokeObjectURL(image.src), { once: true })
    await image.decode()
    return { image, count: 1 }
  }

  const [pdfjs, data] = await Promise.all([import('pdfjs-dist'), response.arrayBuffer()])
  signal.throwIfAborted()
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  const task = pdfjs.getDocument({
    data, isEvalSupported: false, stopAtErrors: true,
    cMapUrl: '/pdfjs/cmaps/', cMapPacked: true,
    standardFontDataUrl: '/pdfjs/standard_fonts/',
  })
  signal.addEventListener('abort', () => task.destroy(), { once: true })
  const pdf = await task.promise
  return { pdf, count: pdf.numPages }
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

// Print just the chosen file in a same-origin frame. Encode pages in sequence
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
