import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, CircleCheckBig, CloudUpload, FileX2, LockKeyhole, Minus, Plus, Send, Store, X } from 'lucide-react'
import { api, fileSize } from './api'
import { Colour, ErrorText, FileIcon, Loading, Logo, Modal, Spinner } from './UI'

const MB = 1024 * 1024

function validateFiles(files) {
  if (!files.length) return 'Choose a PDF, JPG or PNG file.'
  if (files.length > 5) return 'Select up to 5 files per request.'
  if (files.some(file => !/\.(pdf|jpg|jpeg|png)$/i.test(file.name))) return 'Only PDF, JPG and PNG files are supported.'
  if (files.some(file => !file.size)) return 'One of the files is empty. Please choose a different file.'
  if (files.some(file => file.size > 10 * MB)) return 'Each file must be 10 MB or smaller.'
  if (files.reduce((sum,file) => sum + file.size, 0) > 25 * MB) return 'Select up to 25 MB in total.'
}

function UploadForm({token, internal, busy, setBusy, onSubmit}) {
  const picker = useRef()
  const [files,setFiles] = useState([])
  const [color,setColor] = useState('bw')
  const [copies,setCopies] = useState('1')
  const [drag,setDrag] = useState(false)
  const [error,setError] = useState('')
  function addFiles(list) {
    if (!list.length) return
    const next = [...files, ...list]
    const invalid = validateFiles(next)
    setError(invalid || '')
    if (!invalid) setFiles(next)
  }
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    if (!form.get('customer').trim()) return setError('Enter a name for the request.')
    const invalid = validateFiles(files)
    if (invalid) return setError(invalid)
    form.set('color',color)
    files.forEach(file => form.append('files',file))
    setBusy(true)
    setError('')
    try {
      const {id} = await api('upload/' + encodeURIComponent(token), 'POST', form)
      onSubmit({id, name: form.get('customer').trim(), count: files.length})
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  return <form className="upload-form" onSubmit={submit}>
    <fieldset disabled={busy}>
      <label className="field">{internal ? 'Customer name' : 'Your name'}
        <input name="customer" placeholder={internal ? 'Enter customer name' : 'Enter your name'} autoComplete={internal?'off':'name'} required maxLength={80}/>
      </label>
      <div className="field">
        <span>Files <span className="muted">({files.length}/5)</span></span>
        {files.length < 5 && <>
          <input type="file" ref={picker} hidden multiple accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"
            onChange={event => {addFiles(event.target.files); event.target.value=''}}/>
          <button type="button" className={'dropzone'+(drag?' dragging':'')+(files.length?' compact':'')}
            onDragOver={e => {e.preventDefault(); setDrag(true)}} onDragLeave={() => setDrag(false)}
            onDrop={e => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files) }}
            onClick={() => picker.current.click()}>
            <CloudUpload size={files.length ? 20 : 29} strokeWidth={1.8}/>
            <span>{files.length ? 'Add more files' : 'Choose files'}<span className="drag-hint"> or drag them here</span></span>
            {!files.length && <small>PDF, JPG or PNG · 10 MB each, 25 MB total</small>}
          </button>
        </>}
        {files.map((file,i) => <div className="added-file" key={i}>
          <FileIcon type={file.type}/><span className="cut">{file.name}</span><small>{fileSize(file.size)}</small>
          <button type="button" className="icon-btn" aria-label={'Remove '+file.name}
            onClick={() => { setFiles(files.filter((_,n)=>n!==i)); setError('') }}><X size={17}/></button>
        </div>)}
      </div>
      <div className="preferences">
        <div className="field"><span>Print mode</span>
          <div className="modes">
            {['bw','color'].map(mode => <button key={mode} type="button" aria-pressed={mode===color} onClick={() => setColor(mode)}>
              <Colour value={mode}/>{mode===color && <Check size={15}/>}
            </button>)}
          </div>
        </div>
        <div className="field"><label htmlFor="copies">Copies</label>
          <div className="counter">
            <button type="button" aria-label="Fewer copies" disabled={Number(copies)<=1} onClick={() => setCopies(String(Number(copies)-1))}><Minus size={15}/></button>
            <input type="number" id="copies" name="copies" min={1} max={99} required value={copies} inputMode="numeric" onChange={e => setCopies(e.target.value)}
              onBlur={() => setCopies(String(Math.min(99,Math.max(1,Math.round(Number(copies)) || 1))))}/>
            <button type="button" aria-label="More copies" disabled={Number(copies)>=99} onClick={() => setCopies(String(Number(copies)+1))}><Plus size={15}/></button>
          </div>
        </div>
      </div>
      <details className="additional">
        <summary><ChevronDown size={16}/>Page range and instructions <span className="muted">(optional)</span></summary>
        <label className="field">Pages<input name="pages" maxLength={100} placeholder="All pages, or enter 1–3, 5"/></label>
        <label className="field">Instructions<textarea name="notes" rows={2} maxLength={500} placeholder="For example, print on both sides"/></label>
      </details>
    </fieldset>
    <ErrorText error={error}/>
    <button className="btn primary wide" disabled={busy}>{busy ? <Spinner/> : internal ? <Plus size={18}/> : <Send size={17}/>}
      {busy ? 'Uploading…' : internal ? 'Add to queue' : 'Send print request'}
    </button>
    <p className="privacy"><LockKeyhole size={15}/>Only this shop can access your files. They’re deleted within 24 hours.</p>
  </form>
}

export function NewRequest({shop,onClose,onDone}) {
  const [busy,setBusy] = useState(false)
  return <Modal title="New request" busy={busy} onClose={onClose} className="new-request">
    <UploadForm token={shop.token} internal busy={busy} setBusy={setBusy} onSubmit={onDone}/>
  </Modal>
}

export default function Upload({token}) {
  const [shop,setShop] = useState(null)
  const [error,setError] = useState('')
  const [receipt,setReceipt] = useState(null)
  const [busy,setBusy] = useState(false)
  useEffect(() => {
    document.title = 'Send files · PrintDrop'
    api('upload/'+encodeURIComponent(token)).then(setShop).catch(e=>setError(e.message))
  }, [token])
  if (!shop && !error) return <Loading/>
  return <main className="standalone upload">
    <Logo linked={false}/>
    <div className="panel form-card">
      {error ? <div className="receipt"><FileX2 size={38}/><h1>Can’t open this shop</h1><p>{error}</p>
        <button className="btn wide" onClick={() => location.reload()}>Try again</button></div> : receipt ?
        <div className="receipt" role="status">
          <CircleCheckBig size={48}/><h1>Request sent</h1>
          <p>{shop.name} received {receipt.count} {receipt.count === 1 ? 'file' : 'files'}. Tell the shopkeeper the name <strong>{receipt.name}</strong> to find your request.</p>
          <button className="btn wide" onClick={() => setReceipt(null)}>Send another request</button>
        </div> : <>
          <div className="form-intro">
            <span className="shop-tag"><Store size={16}/>{shop.name}</span>
            <h1>Send files to print</h1>
          </div>
          <UploadForm token={token} busy={busy} setBusy={setBusy} onSubmit={setReceipt}/>
        </>}
    </div>
  </main>
}
