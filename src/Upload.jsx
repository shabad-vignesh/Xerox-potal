import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, CircleCheckBig, CloudUpload, FileX2, LockKeyhole, Minus, Plus, Send, Store, X } from 'lucide-react'
import { fileSize, isInsecureLan } from './api'
import { addRequest, getShop, inspectFile } from './store'
import { createCustomerClient } from './p2p'
import { MAX_FILES, MAX_TOTAL_SIZE, isValidToken, validateFileListMeta, validateRequestMeta } from './validate'
import { Colour, ErrorText, FileIcon, Loading, Logo, Modal, Spinner } from './UI'

function fileFingerprint(file) {
  return `${file.name}::${file.size}::${file.lastModified ?? 0}`
}

function UploadForm({ token, internal, clientRef, onSubmit, busy, setBusy }) {
  const picker = useRef()
  const transferAbort = useRef(null)
  const [files, setFiles] = useState([]) // [{ key, name, type, size, pageCount, blob, id }]
  const [checking, setChecking] = useState(false)
  const [color, setColor] = useState('bw')
  const [copies, setCopies] = useState('1')
  const [drag, setDrag] = useState(false)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState(null)

  useEffect(() => {
    return () => transferAbort.current?.abort()
  }, [])

  async function addFiles(list) {
    const incoming = Array.from(list || [])
    if (!incoming.length || checking || busy) return

    const existingKeys = new Set(files.map(f => f.key))
    const unique = []
    let skippedDupes = 0
    for (const file of incoming) {
      const key = fileFingerprint(file)
      if (existingKeys.has(key)) {
        skippedDupes++
        continue
      }
      existingKeys.add(key)
      unique.push({ file, key })
    }

    if (!unique.length) {
      if (skippedDupes) setError('That file is already added.')
      return
    }

    const combinedRaw = [...files.map(f => ({ name: f.name, size: f.size })), ...unique.map(u => u.file)]
    const metaError = validateFileListMeta(combinedRaw)
    if (metaError) {
      setError(metaError)
      return
    }

    // Validate files immediately on selection so customers catch bad PDFs/images before submitting.
    setChecking(true)
    setError('')
    try {
      const verified = []
      for (const { file, key } of unique) {
        const checked = await inspectFile(file)
        verified.push({ ...checked, key })
      }
      setFiles(prev => {
        const total = [...prev, ...verified]
        if (total.length > MAX_FILES || total.reduce((sum, f) => sum + f.size, 0) > MAX_TOTAL_SIZE) {
          return prev
        }
        return total
      })
      if (skippedDupes) {
        setError(skippedDupes === 1 ? 'Skipped 1 duplicate file.' : `Skipped ${skippedDupes} duplicate files.`)
      }
    } catch (err) {
      setError(err.message || 'One of the selected files could not be read.')
    } finally {
      setChecking(false)
    }
  }

  async function submit(event) {
    event.preventDefault()
    if (busy || checking) return
    const form = new FormData(event.currentTarget)
    const invalidFiles = validateFileListMeta(files)
    if (invalidFiles) return setError(invalidFiles)

    let meta
    try {
      meta = validateRequestMeta({
        customer: String(form.get('customer') || ''),
        color,
        copies: String(form.get('copies') || copies),
        pages: String(form.get('pages') || ''),
        notes: String(form.get('notes') || ''),
      })
    } catch (err) {
      return setError(err.message)
    }

    setBusy(true)
    setError('')
    setProgress(null)
    const controller = new AbortController()
    transferAbort.current = controller

    try {
      const localShop = getShop()
      const useLocal = internal || (localShop && localShop.token === token)
      if (useLocal) {
        const record = await addRequest({ ...meta, files }, { skipInspect: true })
        onSubmit({ id: record.id, name: meta.customer, count: files.length })
      } else {
        setProgress({ fileIndex: 1, fileCount: files.length, percent: 0 })
        const result = await clientRef.current.sendRequest(meta, files, setProgress, controller.signal)
        onSubmit({ id: result.id, name: meta.customer, count: files.length })
      }
    } catch (err) {
      if (err?.name === 'AbortError') {
        setError('Upload cancelled.')
      } else {
        setError(err.message || 'Could not send files. Please try again.')
      }
    } finally {
      transferAbort.current = null
      setBusy(false)
      setProgress(null)
    }
  }

  return <form className="upload-form" onSubmit={submit}>
    <fieldset disabled={busy || checking}>
      <label className="field">{internal ? 'Customer name' : 'Your name'}
        <input name="customer" placeholder={internal ? 'Enter customer name' : 'Enter your name'} autoComplete={internal ? 'off' : 'name'} required maxLength={80} />
      </label>
      <div className="field">
        <span>Files <span className="muted">({files.length}/5)</span></span>
        {files.length < 5 && <>
          <input type="file" ref={picker} hidden multiple accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"
            onChange={event => { addFiles(event.target.files); event.target.value = '' }} />
          <button type="button" className={'dropzone' + (drag ? ' dragging' : '') + (files.length ? ' compact' : '')}
            onDragOver={e => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)}
            onDrop={e => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files) }}
            onClick={() => picker.current.click()}>
            {checking ? <Spinner label="Checking files" /> : <CloudUpload size={files.length ? 20 : 29} strokeWidth={1.8} />}
            <span>{checking ? 'Checking files…' : files.length ? 'Add more files' : 'Choose files'}{!checking && <span className="drag-hint"> or drag them here</span>}</span>
            {!files.length && !checking && <small>PDF, JPG or PNG · 10 MB each, 25 MB total</small>}
          </button>
        </>}
        {files.map(file => <div className="added-file" key={file.id}>
          <FileIcon type={file.type} /><span className="cut">{file.name}</span>
          <small>{fileSize(file.size)}{file.type === 'application/pdf' && file.pageCount ? ' · ' + file.pageCount + 'p' : ''}</small>
          <button type="button" className="icon-btn" aria-label={'Remove ' + file.name}
            onClick={() => { setFiles(files.filter(f => f.id !== file.id)); setError('') }}><X size={17} /></button>
        </div>)}
      </div>
      <div className="preferences">
        <div className="field"><span>Print mode</span>
          <div className="modes">
            {['bw', 'color'].map(mode => <button key={mode} type="button" aria-pressed={mode === color} onClick={() => setColor(mode)}>
              <Colour value={mode} />{mode === color && <Check size={15} />}
            </button>)}
          </div>
        </div>
        <div className="field"><label htmlFor="copies">Copies</label>
          <div className="counter">
            <button type="button" aria-label="Fewer copies" disabled={Number(copies) <= 1} onClick={() => setCopies(String(Number(copies) - 1))}><Minus size={15} /></button>
            <input type="number" id="copies" name="copies" min={1} max={99} required value={copies} inputMode="numeric" onChange={e => setCopies(e.target.value)}
              onBlur={() => setCopies(String(Math.min(99, Math.max(1, Math.round(Number(copies)) || 1))))} />
            <button type="button" aria-label="More copies" disabled={Number(copies) >= 99} onClick={() => setCopies(String(Number(copies) + 1))}><Plus size={15} /></button>
          </div>
        </div>
      </div>
      <details className="additional">
        <summary><ChevronDown size={16} />Page range and instructions <span className="muted">(optional)</span></summary>
        <label className="field">Pages<input name="pages" maxLength={100} placeholder="All pages, or enter 1–3, 5" /></label>
        <label className="field">Instructions<textarea name="notes" rows={2} maxLength={500} placeholder="For example, print on both sides" /></label>
      </details>
    </fieldset>
    {progress && <div className="transfer-progress" role="status">
      <div>
        <span>Sending file {progress.fileIndex} of {progress.fileCount}</span>
        <span><strong>{progress.percent}%</strong>{' '}
          <button type="button" className="cancel-link" onClick={() => transferAbort.current?.abort()}>Cancel</button>
        </span>
      </div>
      <progress max="100" value={progress.percent} />
    </div>}
    <ErrorText error={error} />
    <button className="btn primary wide" disabled={busy || checking}>{busy ? <Spinner /> : internal ? <Plus size={18} /> : <Send size={17} />}
      {busy ? (progress ? 'Sending… ' + progress.percent + '%' : 'Saving…') : internal ? 'Add to queue' : 'Send print request'}
    </button>
    <p className="privacy"><LockKeyhole size={15} />Files go directly to the shop’s browser—no database or cloud storage.</p>
  </form>
}

export function NewRequest({ shop, onClose, onDone }) {
  const [busy, setBusy] = useState(false)
  return <Modal title="New request" busy={busy} onClose={onClose} className="new-request">
    <UploadForm token={shop.token} internal busy={busy} setBusy={setBusy} onSubmit={onDone} />
  </Modal>
}

export default function Upload({ token }) {
  const [shop, setShop] = useState(null)
  const [error, setError] = useState('')
  const [receipt, setReceipt] = useState(null)
  const [busy, setBusy] = useState(false)
  const clientRef = useRef(null)
  const insecureLan = isInsecureLan(location.href)

  useEffect(() => {
    document.title = 'Send files · PrintDrop'
    if (!isValidToken(token)) {
      setError('This shop link is not valid. Scan the current QR code.')
      return
    }
    const localShop = getShop()
    if (localShop && localShop.token === token) {
      setShop({ name: localShop.name, local: true })
      return
    }
    const client = createCustomerClient(token)
    clientRef.current = client
    client.connect()
      .then(info => setShop({ name: info.name, local: false }))
      .catch(err => setError(err.message || 'Could not reach this shop.'))
    return () => {
      client.destroy()
      clientRef.current = null
    }
  }, [token])

  if (!shop && !error) return <Loading />
  return <main className="standalone upload">
    <Logo linked={false} />
    <div className="panel form-card">
      {error ? <div className="receipt"><FileX2 size={38} /><h1>Can’t reach this shop</h1><p>{error}</p>
        <button className="btn wide" onClick={() => location.reload()}>Try again</button></div> : receipt ?
        <div className="receipt" role="status">
          <CircleCheckBig size={48} /><h1>Request sent</h1>
          <p>{shop.name} received {receipt.count} {receipt.count === 1 ? 'file' : 'files'}. Tell the shopkeeper the name <strong>{receipt.name}</strong> to find your request.</p>
          <button className="btn wide" onClick={() => setReceipt(null)}>Send another request</button>
        </div> : <>
          <div className="form-intro">
            <span className="shop-tag"><Store size={16} />{shop.name}</span>
            <h1>Send files to print</h1>
          </div>
          {insecureLan && <div className="notice" style={{ marginTop: 0, marginBottom: 16 }}>
            <LockKeyhole size={17} /><div>You’re opening this over plain HTTP. Some mobile browsers require HTTPS for direct transfers.</div>
          </div>}
          <UploadForm token={token} clientRef={clientRef} busy={busy} setBusy={setBusy} onSubmit={setReceipt} />
        </>}
    </div>
  </main>
}
