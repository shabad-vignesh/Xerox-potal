import { useState } from 'react'
import {
  ArrowLeft, ArrowRight, Check, Copy, Download, ExternalLink, Eye, EyeOff, LockKeyhole, LogIn,
  LogOut, Printer, QrCode, RefreshCw, ShieldCheck, Store,
} from 'lucide-react'
import { api, isLocal } from './api'
import { Confirm, ErrorText, Logo, Spinner } from './UI'

export function Auth({register, demo}) {
  const [visible,setVisible] = useState(false)
  const [error,setError] = useState('')
  const [busy,setBusy] = useState('')
  const action = register ? 'register' : 'login'
  async function enter(path, data) {
    setBusy(path)
    setError('')
    try {
      await api(path,'POST',data)
      location.replace('/')
    } catch (err) {
      setBusy('')
      setError(err.message)
    }
  }
  return <main className="standalone auth">
    <Logo/>
    <div className="panel form-card">
      <div className="form-intro">
        <span className="intro-icon">{register ? <Store size={24}/> : <LockKeyhole size={23}/>}</span>
        <h1>{register?'Create your shop':'Sign in to your shop'}</h1>
        <p>{register?'Get your own QR code and a private print queue.':'Manage requests and access your shop QR code.'}</p>
      </div>
      <form onSubmit={e=>{e.preventDefault(); enter(action, Object.fromEntries(new FormData(e.currentTarget)))}}>
        {register && <label className="field">Shop name<input required name="name" maxLength={80} placeholder="Your print shop" autoComplete="organization"/></label>}
        <label className="field">Email address<input required type="email" name="email" maxLength={254} placeholder="you@example.com" autoComplete="username"/></label>
        <label className="field">Password
          <span className="password-wrap">
            <input required type={visible?'text':'password'} name="password" minLength={8} maxLength={128} placeholder={register?'At least 8 characters':'Enter your password'} autoComplete={register?'new-password':'current-password'}/>
            <button className="icon-btn" type="button" onClick={()=>setVisible(!visible)} aria-label={visible?'Hide password':'Show password'}>{visible?<EyeOff size={18}/>:<Eye size={18}/>}</button>
          </span>
        </label>
        {demo && <p className="privacy">Continuing will clear the temporary demo queue.</p>}
        <ErrorText error={error}/>
        <button className="btn wide primary" disabled={!!busy}>{register?'Create shop':'Sign in'}{busy===action?<Spinner/>:<ArrowRight size={18}/>}</button>
      </form>
      <p className="alternate">{register?'Already have a shop? ':'New to PrintDrop? '}<a href={register?'/login':'/register'}>{register?'Sign in':'Create a shop'}</a></p>
    </div>
    {demo ? <a className="text-btn" href="/"><ArrowLeft size={16}/>Back to demo</a>
      : <button className="text-btn" disabled={!!busy} onClick={()=>enter('demo')}>{busy==='demo'?<Spinner/>:<Store size={16}/>}Try a demo shop</button>}
  </main>
}

export function Settings({shop, setShop, notify, signOut}) {
  const [editing,setEditing] = useState(shop.name)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [reset,setReset] = useState(false)
  async function save(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const result = await api('shop','PATCH',{name:editing})
      setShop(result.shop)
      setEditing(result.shop.name)
      notify('Shop name saved')
    } catch(err) {setError(err.message)}
    finally {setBusy(false)}
  }
  return <main className="subpage settings">
    <h1>Settings</h1>
    {shop.demo && <section className="panel demo-hint">
      <div><h2>Demo shop</h2><p>This temporary queue is cleared on sign-out. Create a shop to keep your own QR code.</p></div>
      <a href="/register" className="btn primary"><Store size={17}/>Create shop</a>
      <a href="/login" className="text-btn"><LogIn size={17}/>Sign in</a>
    </section>}
    <form className="panel" onSubmit={save}>
      <h2>Shop details</h2>
      <p>Customers will see this name when they scan your QR code.</p>
      <label className="field">Shop name<input maxLength={80} value={editing} onChange={e=>setEditing(e.target.value)} required/></label>
      {!shop.demo && <label className="field">Account email<input readOnly value={shop.email}/></label>}
      <ErrorText error={error}/>
      <button type="submit" disabled={!editing.trim() || editing.trim()===shop.name || busy} className="btn primary">{busy && <Spinner/>}Save changes</button>
    </form>
    <section className="panel">
      <h2>Upload link</h2>
      <p>Reset your QR code if you receive unwanted requests. You’ll need to share the new link and replace any printed codes.</p>
      <div className="inline-buttons">
        <a className="btn" href="/qr"><QrCode size={17}/>View QR code</a>
        <button className="btn" onClick={()=>setReset(true)}><RefreshCw size={16}/>Reset QR code</button>
      </div>
    </section>
    <section className="panel">
      <h2>File privacy</h2>
      <p>Only signed-in shopkeepers at this shop can view uploads. Delete files after printing. Any remaining requests expire 24 hours after submission.</p>
      <button className="btn" onClick={signOut}><LogOut size={16}/>Sign out</button>
    </section>
    {reset && <Confirm title="Reset your QR code?" action="Reset code" message="The current QR code and upload link will stop working immediately. Existing print requests will stay in your queue."
      onClose={()=>setReset(false)} onConfirm={async()=>{
        const {shop} = await api('shop/reset','POST')
        setShop(shop)
        notify('New QR code created')
      }}/>}
  </main>
}

export function ShopQR({shop,notify}) {
  const [copied,setCopied] = useState(false)
  const [ready,setReady] = useState(false)
  const local = isLocal(shop.uploadUrl)
  async function copy() {
    try {
      if (!navigator.clipboard) throw new Error()
      await navigator.clipboard.writeText(shop.uploadUrl)
    } catch {
      const link = document.querySelector('#upload-link')
      link.focus()
      link.select()
      if (!document.execCommand('copy')) return notify('Select the link and copy it manually.',true)
    }
    setCopied(true)
    setTimeout(()=>setCopied(false),2500)
  }
  return <main className="subpage qr-page">
    <h1>Shop QR code</h1>
    <section className="panel qr-panel">
      <div className="poster">
        <Logo linked={false}/>
        <h2>{shop.name}</h2>
        <p>Scan to send files for printing</p>
        <div className="qr-box">
          {!ready && <Spinner/>}
          <img src={'/api/qr?v='+shop.token} alt={'Upload QR code for '+shop.name} onLoad={()=>setReady(true)}/>
        </div>
        <small>PDF, JPG or PNG · Up to 5 files</small>
      </div>
      <div className="qr-actions">
        <h2>Share with customers</h2>
        <p>Display this code at the counter or share the upload link. Customers can send files without an account.</p>
        <div className="inline-buttons">
          <a className="btn primary" href="/api/qr" download="shop-qr.png"><Download size={17}/>Download QR</a>
          <button className="btn" onClick={()=>window.print()} disabled={!ready}><Printer size={17}/>Print sign</button>
        </div>
        <label className="field">Shop upload link
          <span className="link-wrap">
            <input id="upload-link" value={shop.uploadUrl} readOnly onFocus={e=>e.target.select()}/>
            <button className="btn" onClick={copy}>{copied ? <Check size={16}/> : <Copy size={16}/>}{copied?'Copied':'Copy'}</button>
          </span>
        </label>
        <a className="text-btn" href={'/s/'+shop.token} target="_blank" rel="noopener noreferrer">Open customer page <ExternalLink size={15}/></a>
        {local && <div className="notice"><ShieldCheck size={18}/><div><strong>This link only works on this computer.</strong> For phone scans on trusted Wi-Fi, restart with <code>npm run start:lan</code> and refresh this code.</div></div>}
        {shop.demo && <p className="demo-note">This demo link is temporary. <a href="/register">Create your shop</a> for a permanent QR code.</p>}
      </div>
    </section>
  </main>
}
