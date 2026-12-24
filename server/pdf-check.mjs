import { parentPort, workerData } from 'node:worker_threads'
import { PDFDocument } from 'pdf-lib'

try {
  const document = await PDFDocument.load(workerData, {
    ignoreEncryption: false, throwOnInvalidObject: true, updateMetadata: false
  })
  const pages = document.getPages()
  parentPort.postMessage(pages.every(page => page.getWidth() > 0 && page.getHeight() > 0) ? pages.length : 0)
} catch {
  parentPort.postMessage(0)
}
