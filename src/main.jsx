import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Bell, ChevronDown, LayoutDashboard, LogIn, LogOut, QrCode, Settings as Cog, UserRoundPlus } from 'lucide-react'
import { api, initials, isLocal, relativeTime } from './api'
import { Confirm, ErrorText, Loading, Logo, Popup, Toast } from './UI'
import Upload from './Upload'
import Queue from './Queue'
import {Auth, Settings, ShopQR} from './Shop'
import './styles.css'
import './forms.css'
import './responsive.css'

const path = location.pathname.replace(/\/+$/, '') || '/'
const authPage = ['/login','/register'].includes(path)
const nav = [
  ['/', LayoutDashboard, 'Dashboard'],
  ['/qr', QrCode, 'Shop QR'],
  ['/settings', Cog, 'Settings']
]

function Header({shop,requests,signOut,select}) {
  const key = 'seen-' + shop.id
  const [seen, setSeen] = useState(localStorage.getItem(key))
  const unread = requests?.length > 0 && seen !== requests[0].id
  return <header className="app-header">
    <div className="wrap topbar">
      <Logo/>
      <nav aria-label="Main">
        {nav.map(([href,Icon,label]) =>
          <a key={href} href={href} aria-current={path===href ? 'page' : undefined}><Icon size={18}/>{label}</a>
        )}
      </nav>
      <div className="account">
        <Popup buttonClass="icon-btn bell" label="Recent requests" className="alerts"
          onOpen={() => { if(requests?.length) { setSeen(requests[0].id); localStorage.setItem(key,requests[0].id) }}}
          trigger={<><Bell size={21}/>{unread && <span className="unread"/>}</>}>
          <strong className="menu-label">Recent requests</strong>
          {requests?.length ? requests.slice(0,5).map(r=>
            <button key={r.id} onClick={()=>select(r)}>
              <span className="cut">{r.customer}<small>{r.files.length} {r.files.length===1?'file':'files'}</small></span>
              <small>{relativeTime(r.createdAt)}</small>
            </button>
          ) : <p className="menu-label">No requests yet</p>}
        </Popup>
        <div className="divider"/>
        <Popup label="Shop account" className="profile" buttonClass="shop-btn"
          trigger={<><span className="shop-avatar">{initials(shop.name)}</span>
            <span className="shop-id"><span className="cut">{shop.name}</span><small>{shop.demo?'Demo shop':'Shopkeeper'}</small></span>
            <ChevronDown size={16}/></>}>
          <div className="menu-label"><strong className="cut">{shop.name}</strong><small className="cut">{shop.demo?'Temporary demo shop':shop.email}</small></div>
          <hr/>
          {shop.demo && <><a href="/register"><UserRoundPlus/>Create a shop</a><a href="/login"><LogIn/>Sign in</a></>}
          <a href="/settings"><Cog/>Shop settings</a>
          <hr/>
          <button onClick={signOut}><LogOut/>Sign out</button>
        </Popup>
      </div>
    </div>
  </header>
}

function useQueue(shop,setShop) {
  const [requests,setRequests] = useState(null)
  const [live,setLive] = useState(false)
  const [error,setError] = useState('')
  const seq = useRef(0)
  const refresh = useCallback(async () => {
    const current = ++seq.current
    try {
      const [{requests},session] = await Promise.all([api('requests'),api('session')])
      if (seq.current !== current) return
      if (session.shop?.id !== shop.id) return location.replace('/login')
      setShop(session.shop)
      setRequests(requests)
      setError('')
    } catch (err) {
      if (seq.current === current) setError(err.message)
    }
  }, [shop.id, setShop])
  useEffect(() => {
    let retry
    const events = new EventSource('/api/events')
    const onFocus = () => { if (document.visibilityState === 'visible') refresh() }
    events.onopen = () => {
      setLive(true)
      clearInterval(retry)
      retry = null
      refresh()
    }
    events.onmessage = refresh
    events.onerror = () => {
      setLive(false)
      if (!retry) {refresh(); retry = setInterval(refresh, 10000)}
    }
    const fallback = setTimeout(()=>{ if (events.readyState !== 1) refresh() }, 1200)
    document.addEventListener('visibilitychange',onFocus)
    return () => {
      events.close()
      clearTimeout(fallback)
      clearInterval(retry)
      document.removeEventListener('visibilitychange',onFocus)
    }
  },[refresh])
  return {requests, live, refresh, error}
}

function Workspace({initial}) {
  const [shop, setShop] = useState(initial)
  const [toast, setToast] = useState(null)
  const [leaving,setLeaving] = useState(false)
  const [selected,setSelected] = useState(location.hash.slice(1))
  const dismiss = useCallback(()=>setToast(null), [])
  const notify = (message,error=false)=>setToast({message,error})
  const {requests, live, refresh, error} = useQueue(shop,setShop)
  async function logout() {
    await api('logout','POST')
    location.replace('/login')
  }
  function signOut() {
    if (shop.demo) setLeaving(true)
    else logout().catch(e=>notify(e.message,true))
  }
  function select(request) {
    if (path!=='/') location.assign('/#'+request.id)
    else setSelected(request.id)
  }
  useEffect(() => {
    const reset = () => location.replace('/login')
    window.addEventListener('session-expired',reset)
    document.title = (path==='/'?'Print queue':nav.find(item=>item[0]===path)?.[2] || 'Dashboard') + ' · PrintDrop'
    return ()=>window.removeEventListener('session-expired',reset)
  },[])
  return <>
    <Header {...{shop,requests,signOut,select}}/>
    {error && <div className="connection wrap"><ErrorText error={error}/><button className="btn" onClick={refresh}>Retry</button></div>}
    {path === '/settings' ? <Settings {...{shop, setShop, notify, signOut}}/>
      : path === '/qr' ? <ShopQR shop={shop} notify={notify}/>
      : <Queue {...{requests,live,refresh,shop,notify,selected,setSelected}}/>}
    {leaving && <Confirm title="Leave demo shop?" action="Sign out" message="This will permanently remove the demo shop and its files, including any new requests." onClose={()=>setLeaving(false)} onConfirm={logout}/>}
    <Toast toast={toast} dismiss={dismiss}/>
  </>
}

function App() {
  const [shop,setShop] = useState(undefined)
  const [error,setError] = useState('')
  useEffect(()=>{
    async function start() {
      let {shop} = await api('session')
      if (!shop && path==='/' && isLocal(location.href) && !localStorage.getItem('visited')) {
        shop = (await api('demo','POST')).shop
      }
      localStorage.setItem('visited','1')
      if (!shop && !authPage) return location.replace('/login')
      if (shop && !shop.demo && authPage) return location.replace('/')
      setShop(shop)
    }
    start().catch(e=>setError(e.message))
  },[])
  if (shop===undefined) return <Loading error={error}/>
  if (authPage) return <Auth register={path==='/register'} demo={shop?.demo}/>
  return <Workspace initial={shop}/>
}

const upload = path.match(/^\/s\/([^/]+)$/)
createRoot(document.getElementById('root')).render(upload ? <Upload token={upload[1]}/> : <App/>)
