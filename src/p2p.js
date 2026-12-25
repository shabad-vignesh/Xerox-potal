import Peer from 'peerjs'
import {
  MAX_FILES,
  MAX_FILE_SIZE,
  MAX_TOTAL_SIZE,
  detectMimeFromBytes,
  generateId,
  mimeFromFileName,
  sanitizeFileName,
  validateRequestMeta,
} from './validate'

const CHUNK_SIZE = 64 * 1024 // 64 KiB keeps WebRTC DataChannels reliable on mobile browsers.
const ACK_EVERY = 16
const CONNECT_TIMEOUT_MS = 15_000
const MAX_ACTIVE_TRANSFERS = 3
const MAX_TAKEN_RETRIES = 3

function buildPeerConfig() {
  const iceServers = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ]
  const turnUrls = import.meta.env?.VITE_TURN_URLS
  if (turnUrls) {
    const entry = {
      urls: turnUrls.split(',').map(s => s.trim()).filter(Boolean),
    }
    if (import.meta.env.VITE_TURN_USERNAME) entry.username = import.meta.env.VITE_TURN_USERNAME
    if (import.meta.env.VITE_TURN_CREDENTIAL) entry.credential = import.meta.env.VITE_TURN_CREDENTIAL
    iceServers.push(entry)
  }

  const options = {
    debug: 0,
    config: { iceServers },
  }
  if (import.meta.env?.VITE_PEER_HOST) {
    options.host = import.meta.env.VITE_PEER_HOST
    if (import.meta.env.VITE_PEER_PORT) options.port = Number(import.meta.env.VITE_PEER_PORT)
    if (import.meta.env.VITE_PEER_PATH) options.path = import.meta.env.VITE_PEER_PATH
    if (import.meta.env.VITE_PEER_SECURE !== undefined) {
      options.secure = import.meta.env.VITE_PEER_SECURE !== 'false'
    }
  }
  return options
}

function abortError() {
  const err = new Error('Upload cancelled.')
  err.name = 'AbortError'
  return err
}

/**
 * Host side: stays open in the shopkeeper's browser tab and listens for
 * direct WebRTC file transfers from customer phones scanning the QR code.
 */
export function createShopHost({ token, getShopName, onStatus, onReceive, verifyFile }) {
  let destroyed = false
  let reconnectTimer = null
  let attempts = 0
  let takenRetries = 0
  let activeTransfers = 0
  let peer = null

  function setStatus(status, error = '') {
    if (!destroyed) onStatus?.(status, error)
  }

  function handleConnection(conn) {
    let incoming = null
    let processing = Promise.resolve()

    function releaseTransfer() {
      if (incoming) {
        incoming = null
        activeTransfers = Math.max(0, activeTransfers - 1)
      }
    }

    async function processMessage(message) {
      if (!message || typeof message !== 'object') return

      try {
        if (message.type === 'hello') {
          conn.send({ type: 'shop-info', name: getShopName() })
          return
        }

        if (message.type === 'submit-start') {
          releaseTransfer()
          if (activeTransfers >= MAX_ACTIVE_TRANSFERS) {
            throw new Error('The shop is currently receiving other files. Please try again in a few seconds.')
          }
          const meta = validateRequestMeta(message)
          if (!Number.isInteger(message.fileCount) || message.fileCount < 1 || message.fileCount > MAX_FILES) {
            throw new Error('Select up to 5 files per request.')
          }
          activeTransfers++
          incoming = {
            requestId: generateId(),
            meta,
            expectedFiles: message.fileCount,
            totalBytes: 0,
            currentFile: null,
            files: [],
          }
          conn.send({ type: 'ready' })
          return
        }

        if (!incoming) return

        if (message.type === 'file-start') {
          const name = sanitizeFileName(message.name)
          const type = mimeFromFileName(name, message.mime)
          const size = Number(message.size)
          if (!Number.isFinite(size) || size <= 0 || size > MAX_FILE_SIZE) {
            throw new Error('Each file must be 10 MB or smaller.')
          }
          if (incoming.totalBytes + size > MAX_TOTAL_SIZE) {
            throw new Error('Select up to 25 MB in total.')
          }
          incoming.currentFile = {
            id: generateId(),
            name,
            type,
            size,
            received: 0,
            chunks: [],
          }
          conn.send({ type: 'file-ready' })
          return
        }

        if (message.type === 'file-chunk' && incoming.currentFile) {
          const chunk = message.data instanceof ArrayBuffer
            ? message.data
            : message.data?.buffer instanceof ArrayBuffer
              ? message.data.buffer.slice(message.data.byteOffset, message.data.byteOffset + message.data.byteLength)
              : null
          if (!chunk) throw new Error('Corrupted file chunk received.')
          const file = incoming.currentFile
          file.received += chunk.byteLength
          if (file.received > MAX_FILE_SIZE || incoming.totalBytes + file.received > MAX_TOTAL_SIZE) {
            throw new Error('Upload exceeded the size limit.')
          }
          file.chunks.push(chunk)
          if ((message.index + 1) % ACK_EVERY === 0 || message.index + 1 === message.totalChunks) {
            conn.send({ type: 'chunk-ack', index: message.index })
          }
          return
        }

        if (message.type === 'file-end' && incoming.currentFile) {
          const file = incoming.currentFile
          incoming.currentFile = null
          const blob = new Blob(file.chunks, { type: file.type })
          file.chunks.length = 0
          if (file.type === 'application/pdf') {
            const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer())
            if (detectMimeFromBytes(head) !== 'application/pdf') {
              throw new Error('This PDF file appears corrupted or invalid.')
            }
          }
          // Verify file integrity on the host (PDF/image decode or safe fallback for other types).
          let checked
          if (verifyFile) {
            const candidate = new File([blob], file.name, { type: file.type })
            checked = await verifyFile(candidate)
          } else {
            checked = { id: file.id, name: file.name, type: file.type, size: blob.size, pageCount: 1, blob }
          }
          incoming.totalBytes += checked.size
          incoming.files.push(checked)
          conn.send({ type: 'file-ack' })
          return
        }

        if (message.type === 'submit-end') {
          const finished = incoming
          releaseTransfer()
          if (finished.files.length !== finished.expectedFiles) {
            throw new Error('Incomplete upload received.')
          }
          const record = await onReceive({
            id: finished.requestId,
            ...finished.meta,
            files: finished.files,
          })
          conn.send({ type: 'submit-ack', ok: true, id: record.id })
        }
      } catch (err) {
        releaseTransfer()
        try {
          conn.send({ type: 'submit-ack', ok: false, error: err?.message || 'Transfer failed.' })
        } catch {
          // Connection may already be closed.
        }
      }
    }

    conn.on('open', () => {
      try {
        conn.send({ type: 'shop-info', name: getShopName() })
      } catch {
        // Ignore send errors on closing channel.
      }
    })

    // Serialize incoming frames so async file checks cannot race.
    conn.on('data', message => {
      processing = processing.then(() => processMessage(message))
    })

    conn.on('close', () => {
      releaseTransfer()
    })
  }

  function connect() {
    if (destroyed) return
    clearTimeout(reconnectTimer)
    reconnectTimer = null
    setStatus('connecting')
    try {
      peer?.destroy()
    } catch {
      // Ignore destroy errors.
    }
    peer = new Peer(token, buildPeerConfig())

    peer.on('open', () => {
      attempts = 0
      takenRetries = 0
      setStatus('live')
    })

    peer.on('connection', handleConnection)

    peer.on('disconnected', () => {
      if (destroyed) return
      setStatus('connecting')
      scheduleReconnect()
    })

    peer.on('error', err => {
      if (destroyed) return
      if (err?.type === 'unavailable-id') {
        // Briefly retry in case a previous tab was just closed/reloaded.
        if (takenRetries < MAX_TAKEN_RETRIES) {
          takenRetries++
          setStatus('connecting')
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null
            connect()
          }, 2000 * takenRetries)
          return
        }
        setStatus('taken', 'This shop link is already active in another open tab.')
        return
      }
      if (err?.type === 'peer-unavailable') return
      setStatus('offline', 'Waiting to reconnect to the peer network…')
      scheduleReconnect()
    })
  }

  function scheduleReconnect() {
    if (destroyed || reconnectTimer) return
    const delay = Math.min(15_000, 1500 * Math.pow(1.6, attempts++))
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      if (destroyed) return
      if (peer && !peer.destroyed && peer.disconnected) {
        try {
          peer.reconnect()
          return
        } catch {
          // Fall back to fresh Peer instance.
        }
      }
      connect()
    }, delay)
  }

  function handleOnline() {
    if (!destroyed && (!peer || peer.destroyed || peer.disconnected)) {
      attempts = 0
      takenRetries = 0
      connect()
    }
  }

  function handleVisibility() {
    if (!destroyed && document.visibilityState === 'visible') {
      if (!peer || peer.destroyed || peer.disconnected) {
        attempts = 0
        takenRetries = 0
        connect()
      }
    }
  }

  window.addEventListener('online', handleOnline)
  document.addEventListener('visibilitychange', handleVisibility)
  connect()

  return {
    reconnect() {
      attempts = 0
      takenRetries = 0
      connect()
    },
    destroy() {
      destroyed = true
      clearTimeout(reconnectTimer)
      reconnectTimer = null
      window.removeEventListener('online', handleOnline)
      document.removeEventListener('visibilitychange', handleVisibility)
      try {
        peer?.destroy()
      } catch {
        // Ignore cleanup errors.
      }
    },
  }
}

function waitForMessage(conn, predicate, timeoutMs = CONNECT_TIMEOUT_MS, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError())

    const timer = setTimeout(() => {
      cleanup()
      reject(new Error('The shop did not respond in time. Please try again.'))
    }, timeoutMs)

    function onAbort() {
      cleanup()
      reject(abortError())
    }

    function onData(message) {
      if (message?.type === 'submit-ack' && !message.ok) {
        cleanup()
        reject(new Error(message.error || 'The shop rejected the upload.'))
        return
      }
      if (predicate(message)) {
        cleanup()
        resolve(message)
      }
    }

    function onClose() {
      cleanup()
      reject(new Error('Connection to the shop closed during transfer.'))
    }

    function onError() {
      cleanup()
      reject(new Error('Could not complete peer transfer. Please try again.'))
    }

    function cleanup() {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      conn.off('data', onData)
      conn.off('close', onClose)
      conn.off('error', onError)
    }

    signal?.addEventListener('abort', onAbort, { once: true })
    conn.on('data', onData)
    conn.on('close', onClose)
    conn.on('error', onError)
  })
}

/**
 * Customer side: opens a PeerJS session to discover the shop name
 * and stream validated files directly to the shopkeeper's open browser tab.
 */
export function createCustomerClient(shopToken) {
  let peer = null
  let conn = null
  let destroyed = false
  let shopName = 'Print Shop'

  async function ensureConnected(signal) {
    if (signal?.aborted) throw abortError()
    if (conn?.open) return { conn, name: shopName }
    if (destroyed) throw new Error('Connection closed.')

    return new Promise((resolve, reject) => {
      let settled = false
      const fail = err => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
        reject(err instanceof Error ? err : new Error(err))
      }

      const onAbort = () => fail(abortError())
      signal?.addEventListener('abort', onAbort, { once: true })

      const timer = setTimeout(() => {
        fail('This shop appears offline. Ask the shopkeeper to keep PrintDrop open and try again.')
      }, CONNECT_TIMEOUT_MS)

      try {
        conn?.close()
      } catch {
        // Ignore close errors.
      }
      try {
        peer?.destroy()
      } catch {
        // Ignore destroy errors.
      }
      peer = new Peer(buildPeerConfig())

      peer.on('open', () => {
        if (destroyed || settled) return
        conn = peer.connect(shopToken, { reliable: true, serialization: 'binary' })

        conn.on('open', () => {
          conn.send({ type: 'hello' })
        })

        conn.on('data', message => {
          if (message?.type === 'shop-info' && !settled) {
            settled = true
            clearTimeout(timer)
            signal?.removeEventListener('abort', onAbort)
            shopName = message.name || 'Print Shop'
            resolve({ conn, name: shopName })
          }
        })

        conn.on('error', () => {
          fail('Could not connect to this shop. Check your internet connection and try again.')
        })

        conn.on('close', () => {
          if (!settled) {
            fail('Could not reach this shop. Ask the shopkeeper to keep PrintDrop open.')
          }
        })
      })

      peer.on('error', err => {
        if (err?.type === 'peer-unavailable') {
          fail('This shop link is offline or no longer active. Make sure the shopkeeper has PrintDrop open.')
        } else {
          fail('Could not connect to the peer network. Check your connection and try again.')
        }
      })
    })
  }

  async function transferOnce(meta, inspectedFiles, onProgress, signal) {
    const { conn: channel } = await ensureConnected(signal)
    const totalBytes = inspectedFiles.reduce((sum, f) => sum + f.size, 0)
    let sentBytes = 0

    channel.send({
      type: 'submit-start',
      ...meta,
      fileCount: inspectedFiles.length,
    })
    await waitForMessage(channel, m => m?.type === 'ready', CONNECT_TIMEOUT_MS, signal)

    for (let i = 0; i < inspectedFiles.length; i++) {
      const file = inspectedFiles[i]
      const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE))

      channel.send({
        type: 'file-start',
        name: file.name,
        mime: file.type,
        size: file.size,
      })
      await waitForMessage(channel, m => m?.type === 'file-ready', CONNECT_TIMEOUT_MS, signal)

      // Slice directly from the Blob to avoid loading entire large files into mobile RAM.
      for (let index = 0; index < totalChunks; index++) {
        if (signal?.aborted) throw abortError()
        const start = index * CHUNK_SIZE
        const slice = await file.blob.slice(start, start + CHUNK_SIZE).arrayBuffer()
        if (signal?.aborted) throw abortError()
        channel.send({
          type: 'file-chunk',
          index,
          totalChunks,
          data: slice,
        })
        sentBytes += slice.byteLength
        onProgress?.({
          fileIndex: i + 1,
          fileCount: inspectedFiles.length,
          percent: Math.min(99, Math.round((sentBytes / Math.max(1, totalBytes)) * 100)),
        })

        if ((index + 1) % ACK_EVERY === 0 || index + 1 === totalChunks) {
          await waitForMessage(channel, m => m?.type === 'chunk-ack' && m.index === index, 20_000, signal)
        }
      }

      channel.send({ type: 'file-end' })
      await waitForMessage(channel, m => m?.type === 'file-ack', 25_000, signal)
    }

    channel.send({ type: 'submit-end' })
    const ack = await waitForMessage(channel, m => m?.type === 'submit-ack', 25_000, signal)
    onProgress?.({ fileIndex: inspectedFiles.length, fileCount: inspectedFiles.length, percent: 100 })
    return { id: ack.id }
  }

  return {
    async connect(signal) {
      const { name } = await ensureConnected(signal)
      return { name }
    },
    async sendRequest(meta, inspectedFiles, onProgress, signal) {
      try {
        return await transferOnce(meta, inspectedFiles, onProgress, signal)
      } catch (err) {
        if (signal?.aborted || err?.name === 'AbortError') throw err
        // If mobile tab suspension dropped a stale channel, reconnect and retry once.
        const stale = /closed|not respond|Could not complete/i.test(err?.message || '')
        if (!stale) throw err
        try { conn?.close() } catch { /* ignore */ }
        conn = null
        return await transferOnce(meta, inspectedFiles, onProgress, signal)
      }
    },
    destroy() {
      destroyed = true
      try {
        conn?.close()
      } catch {
        // Ignore cleanup errors.
      }
      try {
        peer?.destroy()
      } catch {
        // Ignore cleanup errors.
      }
    },
  }
}
