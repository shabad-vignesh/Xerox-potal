import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Check, ChevronLeft, ChevronRight, Download, LoaderCircle,
  Maximize, Minus, Plus, Printer, UserRound, X,
} from 'lucide-react'
import { fileSize } from './api'
import { FileIcon } from './UI'
import { downloadFile, drawPage, loadFile, pageNumbers, printFile } from './print'
import './preview.css'

function Tool({ icon: Icon, label, ...props }) {
  return <button type="button" className="pv-tool" title={label} aria-label={label} {...props}>
    <Icon size={18} />
  </button>
}

function Page({ source, number, zoom, name }) {
  const container = useRef(null)
  const canvas = useRef(null)
  const [box, setBox] = useState(null)
  const [size, setSize] = useState(source.image && {
    width: source.image.naturalWidth, height: source.image.naturalHeight,
  })
  const [error, setError] = useState(false)

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setBox(entry.contentRect))
    observer.observe(container.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!source.pdf) return
    const controller = new AbortController()
    drawPage(canvas.current, source.pdf, number, controller.signal)
      .then(setSize)
      .catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [source, number])

  const scale = box && size && Math.min(box.width / size.width, box.height / size.height) * zoom / 100
  const style = scale ? { width: size.width * scale, height: size.height * scale } : { display: 'none' }
  return <div className="pv-viewport" ref={container}>
    {error && <p role="alert">This page could not be displayed.</p>}
    {!error && !scale && <LoaderCircle className="pv-spin" aria-label="Loading page" />}
    {source.pdf
      ? <canvas style={style} ref={canvas} role="img" aria-label={name + ', page ' + number} />
      : <img style={style} src={source.image.src} alt={name} />}
  </div>
}

function FileList({ files, active, onSelect, busy }) {
  return <div className="pv-files">
    {files.map(file => {
      const Tag = files.length > 1 ? 'button' : 'div'
      const selected = active.id === file.id
      const props = files.length > 1 ? {
        type: 'button', disabled: busy, 'aria-pressed': selected, onClick: () => onSelect(file.id),
      } : {}
      return <Tag key={file.id} className="pv-file" {...props}>
        <FileIcon type={file.type} name={file.name} />
        <span>{file.name}<small>{fileSize(file.size)}</small></span>
        {files.length > 1 && selected && <Check color="var(--blue)" size={16} />}
      </Tag>
    })}
  </div>
}

function DocumentView({ request, file, onSelect, automatic, dialog }) {
  const [source, setSource] = useState(null)
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const [zoom, setZoom] = useState(100)
  const [range, setRange] = useState(request.pages || '')
  const [progress, setProgress] = useState(null)
  const [printError, setPrintError] = useState('')
  const job = useRef(null)
  const pdf = source?.kind === 'pdf'
  const printable = source && source.kind !== 'other'
  const pages = source && pageNumbers(pdf ? range : '', source.count)
  const busy = progress !== null

  useEffect(() => {
    const controller = new AbortController()
    loadFile(file, controller.signal).then(setSource).catch(err => {
      if (!controller.signal.aborted) {
        setError(err.status === 404 ? 'This file is no longer available.'
          : 'Could not open this file. Try opening the preview again.')
      }
    })
    return () => {
      job.current?.abort()
      controller.abort()
    }
  }, [file.id])

  async function print() {
    if (!printable || !pages || busy) return
    job.current?.abort()
    const controller = new AbortController()
    job.current = controller
    setPrintError('')
    setProgress(pages[0])
    try {
      await printFile({
        source, pages, name: file.name, host: dialog.current,
        signal: controller.signal, onProgress: setProgress,
      })
    } catch {
      if (!controller.signal.aborted) setPrintError('Could not prepare the file. Please try again.')
    } finally {
      if (job.current === controller) setProgress(null)
    }
  }

  useEffect(() => {
    if (source && automatic.current) {
      automatic.current = false
      if (source.kind !== 'other') print()
    }
  }, [source])

  const copies = request.copies + (request.copies === 1 ? ' copy' : ' copies')
  const mode = request.color === 'color' ? 'Colour' : 'Black & white'
  return <>
    <div className="pv-body">
      <section className="pv-view" aria-label="Document preview">
        {source && (source.kind === 'pdf' || source.kind === 'image') && <div className="pv-toolbar">
          <div>
            <Tool icon={ChevronLeft} label="Previous page" disabled={page === 1} onClick={() => setPage(page - 1)} />
            <span aria-live="polite">{page} / {source?.count || '–'}</span>
            <Tool icon={ChevronRight} label="Next page" disabled={!source || page >= source.count} onClick={() => setPage(page + 1)} />
          </div>
          <div>
            <Tool icon={Minus} label="Zoom out" disabled={zoom <= 50} onClick={() => setZoom(zoom - 25)} />
            <span>{zoom}%</span>
            <Tool icon={Plus} label="Zoom in" disabled={zoom >= 300} onClick={() => setZoom(zoom + 25)} />
            <Tool icon={Maximize} label="Fit to window" onClick={() => setZoom(100)} />
          </div>
        </div>}
        {error ? <p role="alert">{error}</p>
          : !source ? <LoaderCircle className="pv-spin" aria-label="Loading file" />
            : source.kind === 'text' ? <div className="pv-text-view"><pre>{source.text}</pre></div>
              : source.kind === 'other' ? <div className="pv-download-card">
                <FileIcon type={file.type} name={file.name} />
                <h3>{file.name}</h3>
                <p>{fileSize(file.size)} · Download this file to open and print it with its app.</p>
                <button type="button" className="pv-action" onClick={() => downloadFile(source.blob, file.name)}>
                  <Download size={17} />Download file
                </button>
              </div>
                : <Page key={page} source={source} number={page} zoom={zoom} name={file.name} />}
      </section>
      <aside className="pv-info">
        <h3>{request.files.length === 1 ? 'File' : 'Files (' + request.files.length + ')'}</h3>
        <FileList files={request.files} active={file} onSelect={onSelect} busy={busy} />
        <h3>Print preferences</h3>
        <dl>
          <div><dt>Mode</dt><dd>{mode}</dd></div>
          <div><dt>Copies</dt><dd>{request.copies}</dd></div>
          {pdf && <div><dt><label htmlFor="pv-range">Pages</label></dt>
            <dd><input id="pv-range" type="text" value={range} placeholder="All pages"
              aria-invalid={!!source && !pages} disabled={busy} maxLength={100}
              onChange={event => setRange(event.target.value)} /></dd></div>}
        </dl>
        {pdf && source && !pages && <p role="alert">Enter pages from 1 to {source.count}, or clear the field for all pages.</p>}
        {request.notes && <div className="pv-notes"><h3>Instructions</h3><p>{request.notes}</p></div>}
      </aside>
    </div>
    <footer className="pv-footer">
      <div aria-live="polite">
        {printError ? <p role="alert">{printError}</p>
          : source?.kind === 'other' ? <p>Download to print with the appropriate app. Use <strong>{copies}</strong> and <strong>{mode.toLowerCase()}</strong>.</p>
            : busy ? <p>Preparing {pdf ? 'page ' + progress : source?.kind === 'text' ? 'document' : 'image'} for printing…</p>
              : <p>Choose <strong>{copies}</strong> and <strong>{mode.toLowerCase()}</strong> in the print dialog.</p>}
      </div>
      {source?.kind === 'other'
        ? <button type="button" className="pv-action" onClick={() => downloadFile(source.blob, file.name)}><Download size={18} />Download file</button>
        : busy
          ? <button type="button" className="pv-action" onClick={() => job.current.abort()}><X size={17} />Cancel</button>
          : <button type="button" className="pv-action" disabled={!printable || !pages} onClick={print}><Printer size={18} />Print file</button>}
    </footer>
  </>
}

export default function Preview({ request, fileId, autoPrint, onClose }) {
  const dialog = useRef(null)
  const automatic = useRef(Boolean(autoPrint))
  const [selected, setSelected] = useState(fileId ?? request.files[0]?.id)
  const file = request.files.find(item => item.id === selected)

  useLayoutEffect(() => {
    const node = dialog.current
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    node.showModal()
    return () => {
      node.close()
      document.body.style.overflow = overflow
    }
  }, [])

  return createPortal(
    <dialog ref={dialog} className="print-preview" aria-labelledby="pv-title"
      onCancel={event => { event.preventDefault(); onClose() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className="pv-layout">
        <header className="pv-header">
          <h2 id="pv-title">Print preview</h2>
          <span><UserRound size={16} />{request.customer}</span>
          <Tool icon={X} label="Close preview" onClick={onClose} />
        </header>
        {file ? <DocumentView key={file.id} request={request} file={file}
          automatic={automatic} dialog={dialog}
          onSelect={id => { automatic.current = false; setSelected(id) }} />
          : <p role="alert">This file has been removed.</p>}
      </div>
    </dialog>,
    document.body,
  )
}
