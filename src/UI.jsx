import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Check, CircleAlert, LoaderCircle, X } from 'lucide-react'

export function Logo({linked = true, onClick}) {
  const logo = <><img src="/mark.svg" alt="" width="36" height="36"/>PrintDrop</>
  return linked ? <a className="brand" href="/" onClick={onClick}>{logo}</a> : <span className="brand">{logo}</span>
}

export function Spinner({label = 'Loading'}) {
  return <LoaderCircle className="spin" size={19} role="status" aria-label={label}/>
}

export function Loading({error}) {
  return <main className="loading">
    <Logo linked={false}/>
    {error ? <><p role="alert">{error}</p><button className="btn" onClick={() => location.reload()}>Try again</button></> : <Spinner/>}
  </main>
}

export function Popup({trigger, children, label, buttonClass = 'icon-btn', align = 'right', className = '', onOpen}) {
  const [open, setOpen] = useState(false)
  const [above, setAbove] = useState(false)
  const box = useRef()
  const menu = useRef()
  const button = useRef()
  const id = useId()
  useLayoutEffect(() => {
    if (!open) return
    const pos = button.current.getBoundingClientRect()
    const space = window.innerHeight - pos.bottom
    setAbove(space < menu.current.offsetHeight + 16 && pos.top > space)
    function outside(e) {
      if (!box.current.contains(e.target)) setOpen(false)
    }
    function escape(e) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
        button.current.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])
  return <div className={'popup '+className} ref={box}>
    <button type="button" aria-label={label} aria-expanded={open} aria-controls={open ? id : undefined}
      className={buttonClass} ref={button} onClick={() => { if(!open) onOpen?.(); setOpen(!open) }}>
      {trigger}
    </button>
    {open && <div id={id} ref={menu} className={'popup-menu '+align+(above?' above':'')}
      onClick={e => { if (e.target.closest('button,a')) setOpen(false) }}>
      {children}
    </div>}
  </div>
}

export function Modal({title, onClose, children, className = '', busy=false}) {
  const dialog = useRef()
  const id = useId()
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      element.close()
      document.body.style.overflow = overflow
    }
  }, [])
  return <dialog aria-labelledby={id} ref={dialog} className={'dialog '+className}
    onCancel={e => {e.preventDefault(); if(!busy) onClose()}}
    onClick={e => { if(e.target === e.currentTarget && !busy) onClose() }}>
    <div className="dialog-shell">
      <div className="dialog-top">
        <h2 id={id}>{title}</h2>
        <button className="icon-btn" aria-label="Close" disabled={busy} onClick={onClose}><X size={20}/></button>
      </div>
      {children}
    </div>
  </dialog>
}

export function Confirm({title, message, action, onClose, onConfirm}) {
  const [error, setError] = useState('')
  const [busy,setBusy] = useState(false)
  async function confirm() {
    setBusy(true)
    try { await onConfirm(); onClose() }
    catch (e) { setError(e.message); setBusy(false) }
  }
  return <Modal title={title} onClose={onClose} busy={busy} className="confirm">
    <p>{message}</p>
    <ErrorText error={error}/>
    <div className="dialog-buttons">
      <button className="btn" onClick={onClose} disabled={busy}>Cancel</button>
      <button className="btn danger" disabled={busy} onClick={confirm}>{busy && <Spinner/>}{action}</button>
    </div>
  </Modal>
}

export function ErrorText({error}) {
  return error && <div className="error" role="alert"><CircleAlert size={17}/>{error}</div>
}

export function Toast({toast, dismiss}) {
  useEffect(() => {
    if (!toast) return
    const id = setTimeout(dismiss, 4200)
    return () => clearTimeout(id)
  }, [toast,dismiss])
  if (!toast) return null
  return <div className={'toast'+(toast.error?' bad':'')} role="status">
    {toast.error ? <CircleAlert size={18}/> : <Check size={18}/>}
    {toast.message}
    <button aria-label="Dismiss" onClick={dismiss}><X size={16}/></button>
  </div>
}

export function FileIcon({type, name = ''}) {
  const extFromName = name.includes('.') ? name.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '') : ''
  const label = (type === 'application/pdf' ? 'pdf'
    : type === 'image/png' ? 'png'
      : type === 'image/jpeg' ? 'jpg'
        : extFromName || 'file').slice(0, 4)
  const tone = label === 'pdf' ? 'pdf'
    : ['jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'].includes(label) ? 'jpg'
      : label === 'png' ? 'png'
        : ['doc', 'docx', 'odt', 'rtf'].includes(label) ? 'doc'
          : ['xls', 'xlsx', 'ods', 'csv', 'tsv'].includes(label) ? 'xls'
            : ['ppt', 'pptx', 'odp'].includes(label) ? 'ppt'
              : ['zip', 'rar', '7z', 'tar', 'gz'].includes(label) ? 'zip'
                : 'other'
  const fontSize = label.length >= 4 ? '6.2' : '7.7'
  return <svg className={'file-icon '+tone} width="25" height="28" viewBox="0 0 25 28" fill="none" aria-hidden="true">
    <path d="M5 1.4h9.8l6 6V24q0 2.3-2.3 2.3H5q-2.3 0-2.3-2.3V3.7Q2.7 1.4 5 1.4Z" fill="currentColor" fillOpacity=".09" stroke="currentColor" strokeWidth="1.3"/>
    <path d="M14.5 1.8v4.3q0 1.8 1.8 1.8h4.4" stroke="currentColor" strokeWidth="1.3"/>
    <rect x=".3" y="12" width="23" height="10.7" rx="2.1" fill="currentColor"/>
    <text x="11.8" y="19.6" fontSize={fontSize} fontWeight="800" fill="white" textAnchor="middle">{label.toUpperCase()}</text>
  </svg>
}

export function Colour({value}) {
  return <span className="mode"><span aria-hidden="true" className={'ink-sample '+value}/>{value === 'color' ? 'Colour' : 'B&W'}</span>
}
