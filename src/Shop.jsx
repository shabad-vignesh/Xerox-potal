import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import {
  Check, Copy, Download, ExternalLink, Printer, QrCode, RefreshCw, ShieldCheck, Sparkles, Trash2, Upload as UploadIcon,
} from 'lucide-react'
import { isInsecureLan, isLocal, shopUploadUrl } from './api'
import { clearAllRequests, importShopToken, renameShop, resetShopToken, seedSampleRequests } from './store'
import { Confirm, ErrorText, Logo, Spinner } from './UI'

export function Settings({ shop, setShop, notify, refresh, navigate }) {
  const [editing, setEditing] = useState(shop.name)
  const [importId, setImportId] = useState('')
  const [importError, setImportError] = useState('')
  const [copiedId, setCopiedId] = useState(false)
  const [busy, setBusy] = useState(false)
  const [seeding, setSeeding] = useState(false)
  const [error, setError] = useState('')
  const [reset, setReset] = useState(false)
  const [clearing, setClearing] = useState(false)

  useEffect(() => {
    setEditing(shop.name)
  }, [shop.name])

  async function save(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const updated = renameShop(editing)
      setShop(updated)
      setEditing(updated.name)
      notify('Shop name saved')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function copyShopId() {
    try {
      await navigator.clipboard.writeText(shop.token)
      setCopiedId(true)
      setTimeout(() => setCopiedId(false), 2500)
    } catch {
      notify('Copy the Shop ID manually: ' + shop.token, true)
    }
  }

  function restoreId(event) {
    event.preventDefault()
    setImportError('')
    try {
      const updated = importShopToken(importId)
      setShop(updated)
      setImportId('')
      notify('Shop QR ID restored')
    } catch (err) {
      setImportError(err.message)
    }
  }

  async function loadSamples() {
    setSeeding(true)
    try {
      await seedSampleRequests()
      await refresh()
      notify('Sample print requests added')
    } catch (err) {
      notify(err.message || 'Could not load sample files.', true)
    } finally {
      setSeeding(false)
    }
  }

  return <main className="subpage settings">
    <h1>Settings</h1>
    <form className="panel" onSubmit={save}>
      <h2>Shop details</h2>
      <p>Customers see this name when they connect to your QR code.</p>
      <label className="field">Shop name<input maxLength={80} value={editing} onChange={e => setEditing(e.target.value)} required /></label>
      <ErrorText error={error} />
      <button type="submit" disabled={!editing.trim() || editing.trim() === shop.name || busy} className="btn primary">{busy && <Spinner />}Save changes</button>
    </form>
    <section className="panel">
      <h2>Upload link & QR code</h2>
      <p>PrintDrop runs without a database. Save your Shop ID below so you can restore the same printed QR code if you clear browser data or switch computers.</p>
      <label className="field">Shop ID (for printed QR posters)
        <span className="link-wrap">
          <input value={shop.token} readOnly onFocus={e => e.target.select()} />
          <button type="button" className="btn" onClick={copyShopId}>{copiedId ? <Check size={16} /> : <Copy size={16} />}{copiedId ? 'Copied' : 'Copy'}</button>
        </span>
      </label>
      <form onSubmit={restoreId} style={{ marginTop: 16 }}>
        <label className="field">Restore a saved Shop ID
          <span className="link-wrap">
            <input value={importId} onChange={e => setImportId(e.target.value)} placeholder="pd-..." maxLength={64} />
            <button type="submit" className="btn" disabled={!importId.trim()}><UploadIcon size={16} />Restore</button>
          </span>
        </label>
        <ErrorText error={importError} />
      </form>
      <div className="inline-buttons">
        <a className="btn" href="/qr" onClick={e => { e.preventDefault(); navigate('/qr') }}><QrCode size={17} />View QR code</a>
        <button className="btn" onClick={() => setReset(true)}><RefreshCw size={16} />Reset QR code</button>
      </div>
    </section>
    <section className="panel">
      <h2>Local storage & privacy</h2>
      <p>Files stay inside this browser (IndexedDB) with no server database. Keep this tab open to receive customer uploads from phones. Requests expire automatically after 24 hours.</p>
      <div className="inline-buttons">
        <button className="btn" disabled={seeding} onClick={loadSamples}>{seeding ? <Spinner /> : <Sparkles size={16} />}Add sample files</button>
        <button className="btn destructive" onClick={() => setClearing(true)}><Trash2 size={16} />Clear queue</button>
      </div>
    </section>
    {reset && <Confirm title="Reset your QR code?" action="Reset code"
      message="The current QR code and upload link will stop working immediately. Existing print requests stay in your local queue."
      onClose={() => setReset(false)}
      onConfirm={async () => {
        const updated = resetShopToken()
        setShop(updated)
        notify('New QR code created')
      }} />}
    {clearing && <Confirm title="Clear all print requests?" action="Clear queue"
      message="Permanently remove every request and attached file stored in this browser. This cannot be undone."
      onClose={() => setClearing(false)}
      onConfirm={async () => {
        await clearAllRequests()
        await refresh()
        notify('Queue cleared')
      }} />}
  </main>
}

export function ShopQR({ shop, live, hostStatus, hostError, reconnectHost, wakeActive, notify }) {
  const [copied, setCopied] = useState(false)
  const [qrUrl, setQrUrl] = useState('')
  const uploadUrl = shopUploadUrl(shop.token)
  const local = isLocal(uploadUrl)
  const insecureLan = isInsecureLan(uploadUrl)

  useEffect(() => {
    let active = true
    QRCode.toDataURL(uploadUrl, {
      width: 1024,
      margin: 4,
      errorCorrectionLevel: 'M',
      color: { dark: '#121924', light: '#ffffff' },
    }).then(url => {
      if (active) setQrUrl(url)
    }).catch(() => {
      if (active) notify('Could not generate QR code.', true)
    })
    return () => { active = false }
  }, [uploadUrl, notify])

  async function copy() {
    try {
      if (!navigator.clipboard) throw new Error()
      await navigator.clipboard.writeText(uploadUrl)
    } catch {
      const link = document.querySelector('#upload-link')
      link?.focus()
      link?.select()
      if (!document.execCommand('copy')) return notify('Select the link and copy it manually.', true)
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2500)
  }

  return <main className="subpage qr-page">
    <h1>Shop QR code</h1>
    <section className="panel qr-panel">
      <div className="poster">
        <Logo linked={false} />
        <h2>{shop.name}</h2>
        <p>Scan to send files for printing</p>
        <div className="qr-box">
          {qrUrl ? <img src={qrUrl} alt={'Upload QR code for ' + shop.name} /> : <Spinner />}
        </div>
        <small>PDF, JPG or PNG · Up to 5 files</small>
      </div>
      <div className="qr-actions">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <span className={'live' + (live ? '' : ' offline')} style={{ marginTop: 0 }}>
            <i />{live ? 'Ready to receive' : hostStatus === 'taken' ? 'Active in another tab' : hostStatus === 'offline' ? 'Offline' : 'Connecting…'}
          </span>
          {!live && hostStatus !== 'connecting' && (
            <button type="button" className="text-btn" onClick={reconnectHost}><RefreshCw size={14} />Reconnect</button>
          )}
        </div>
        <h2>Share with customers</h2>
        <p>Display this code at the counter. Keep PrintDrop open so phones can send files straight to this browser—no database or account required.{wakeActive ? ' Screen wake lock is active.' : ''}</p>
        <div className="inline-buttons">
          <a className="btn primary" href={qrUrl || undefined} download="shop-qr.png" aria-disabled={!qrUrl}><Download size={17} />Download QR</a>
          <button className="btn" onClick={() => window.print()} disabled={!qrUrl}><Printer size={17} />Print sign</button>
        </div>
        <label className="field">Shop upload link
          <span className="link-wrap">
            <input id="upload-link" value={uploadUrl} readOnly onFocus={e => e.target.select()} />
            <button className="btn" onClick={copy}>{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? 'Copied' : 'Copy'}</button>
          </span>
        </label>
        <a className="text-btn" href={'/s/' + encodeURIComponent(shop.token)} target="_blank" rel="noopener noreferrer">Open customer page <ExternalLink size={15} /></a>
        {local && <div className="notice"><ShieldCheck size={18} /><div><strong>This link points to localhost.</strong> Deploy to Vercel (or another HTTPS URL) so phones can scan it. On this browser, the link saves directly into your queue.</div></div>}
        {insecureLan && <div className="notice"><ShieldCheck size={18} /><div><strong>This link uses plain HTTP.</strong> Mobile browsers require HTTPS for reliable WebRTC uploads. Deploy to Vercel or use an HTTPS tunnel before scanning from phones.</div></div>}
        {hostError && <div className="notice"><ShieldCheck size={18} /><div>{hostError}</div></div>}
      </div>
    </section>
  </main>
}
