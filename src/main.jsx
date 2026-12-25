import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Bell, ChevronDown, LayoutDashboard, QrCode, RefreshCw, Settings as Cog, Trash2,
} from 'lucide-react'
import { initials, relativeTime, safeDecodeSegment } from './api'
import {
  addRequest, getShop, initializeWorkspace, inspectFile, listRequests, purgeExpired, subscribeSync,
} from './store'
import { createShopHost } from './p2p'
import { Loading, Logo, Popup, Toast } from './UI'
import Upload from './Upload'
import Queue from './Queue'
import { Settings, ShopQR } from './Shop'
import './styles.css'
import './forms.css'
import './responsive.css'

const normalizePath = () => location.pathname.replace(/\/+$/, '') || '/'

const nav = [
  ['/', LayoutDashboard, 'Dashboard'],
  ['/qr', QrCode, 'Shop QR'],
  ['/settings', Cog, 'Settings'],
]

function Header({ shop, path, navigate, requests, select }) {
  const key = 'seen-' + shop.id
  const [seen, setSeen] = useState(() => localStorage.getItem(key))
  const unread = requests?.length > 0 && seen !== requests[0].id
  return <header className="app-header">
    <div className="wrap topbar">
      <Logo onClick={e => { e.preventDefault(); navigate('/') }} />
      <nav aria-label="Main">
        {nav.map(([href, Icon, label]) =>
          <a key={href} href={href} aria-current={path === href ? 'page' : undefined}
            onClick={e => { e.preventDefault(); navigate(href) }}>
            <Icon size={18} />{label}
          </a>
        )}
      </nav>
      <div className="account">
        <Popup buttonClass="icon-btn bell" label="Recent requests" className="alerts"
          onOpen={() => { if (requests?.length) { setSeen(requests[0].id); localStorage.setItem(key, requests[0].id) } }}
          trigger={<><Bell size={21} />{unread && <span className="unread" />}</>}>
          <strong className="menu-label">Recent requests</strong>
          {requests?.length ? requests.slice(0, 5).map(r =>
            <button key={r.id} onClick={() => select(r)}>
              <span className="cut">{r.customer}<small>{r.files.length} {r.files.length === 1 ? 'file' : 'files'}</small></span>
              <small>{relativeTime(r.createdAt)}</small>
            </button>
          ) : <p className="menu-label">No requests yet</p>}
        </Popup>
        <div className="divider" />
        <Popup label="Shop menu" className="profile" buttonClass="shop-btn"
          trigger={<><span className="shop-avatar">{initials(shop.name)}</span>
            <span className="shop-id"><span className="cut">{shop.name}</span><small>Browser-only</small></span>
            <ChevronDown size={16} /></>}>
          <div className="menu-label"><strong className="cut">{shop.name}</strong><small className="cut">No database · Local storage</small></div>
          <hr />
          <a href="/qr" onClick={e => { e.preventDefault(); navigate('/qr') }}><QrCode />Shop QR code</a>
          <a href="/settings" onClick={e => { e.preventDefault(); navigate('/settings') }}><Cog />Shop settings</a>
          <hr />
          <button onClick={() => navigate('/settings')}><Trash2 />Manage local data</button>
        </Popup>
      </div>
    </div>
  </header>
}

function useWakeLock() {
  const [active, setActive] = useState(false)
  useEffect(() => {
    if (!navigator.wakeLock?.request) return
    let sentinel = null
    let cancelled = false

    async function acquire() {
      if (cancelled || document.visibilityState !== 'visible') return
      try {
        sentinel = await navigator.wakeLock.request('screen')
        setActive(true)
        sentinel.addEventListener('release', () => {
          if (!cancelled) setActive(false)
        })
      } catch {
        setActive(false)
      }
    }

    acquire()
    const onVisibility = () => {
      if (document.visibilityState === 'visible') acquire()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibility)
      sentinel?.release?.().catch(() => {})
    }
  }, [])
  return active
}

function Workspace({ initial }) {
  const [shop, setShop] = useState(initial)
  const [path, setPath] = useState(normalizePath)
  const [requests, setRequests] = useState(null)
  const [hostStatus, setHostStatus] = useState('connecting')
  const [hostError, setHostError] = useState('')
  const [toast, setToast] = useState(null)
  const [selected, setSelected] = useState(() => location.hash.slice(1))
  const hostRef = useRef(null)
  const shopNameRef = useRef(initial.name)
  shopNameRef.current = shop.name
  const wakeActive = useWakeLock()

  const dismiss = useCallback(() => setToast(null), [])
  const notify = useCallback((message, error = false) => setToast({ message, error }), [])

  const navigate = useCallback(href => {
    const clean = href.replace(/\/+$/, '') || '/'
    if (normalizePath() !== clean) {
      history.pushState(null, '', clean)
    }
    setPath(clean)
  }, [])

  const refresh = useCallback(async () => {
    try {
      const items = await listRequests()
      setRequests(items)
    } catch (err) {
      notify(err.message || 'Could not load queue.', true)
    }
  }, [notify])

  const reconnectHost = useCallback(() => {
    hostRef.current?.reconnect()
  }, [])

  useEffect(() => {
    const onPop = () => setPath(normalizePath())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    document.title = (path === '/' ? 'Print queue' : nav.find(item => item[0] === path)?.[2] || 'Dashboard') + ' · PrintDrop'
  }, [path])

  // Load initial queue, subscribe to other tabs, and auto-purge expired entries.
  useEffect(() => {
    refresh()
    const unsubscribe = subscribeSync(topic => {
      if (topic === 'requests') refresh()
      if (topic === 'shop') {
        const latest = getShop()
        if (latest) setShop(latest)
      }
    })
    const timer = setInterval(() => {
      purgeExpired().then(removed => { if (removed > 0) refresh() }).catch(() => {})
    }, 60_000)
    return () => {
      unsubscribe()
      clearInterval(timer)
    }
  }, [refresh])

  // Keep the PeerJS host alive across client-side tab switches (/, /qr, /settings).
  useEffect(() => {
    const host = createShopHost({
      token: shop.token,
      getShopName: () => shopNameRef.current,
      verifyFile: inspectFile,
      onStatus: (status, message) => {
        setHostStatus(status)
        setHostError(message || '')
      },
      onReceive: async payload => {
        // Files were already verified inside verifyFile() above.
        const record = await addRequest(payload, { skipInspect: true })
        await refresh()
        notify('New request from ' + record.customer)
        return record
      },
    })
    hostRef.current = host
    return () => {
      host.destroy()
      hostRef.current = null
    }
  }, [shop.token, refresh, notify])

  function select(request) {
    setSelected(request.id)
    if (path !== '/') navigate('/')
  }

  const live = hostStatus === 'live'
  return <>
    <Header {...{ shop, path, navigate, requests, select }} />
    {hostStatus === 'taken' && (
      <div className="connection wrap">
        <div className="notice" role="status" style={{ marginTop: 0, width: '100%', alignItems: 'center', justifyContent: 'space-between' }}>
          <span>{hostError} Changes still sync locally between tabs.</span>
          <button type="button" className="btn" onClick={reconnectHost}><RefreshCw size={15} />Reconnect</button>
        </div>
      </div>
    )}
    {path === '/settings' ? <Settings {...{ shop, setShop, notify, refresh, navigate }} />
      : path === '/qr' ? <ShopQR {...{ shop, live, hostStatus, hostError, reconnectHost, wakeActive, notify }} />
      : <Queue {...{ requests, live, hostStatus, refresh, shop, notify, selected, setSelected, navigate }} />}
    <Toast toast={toast} dismiss={dismiss} />
  </>
}

function App() {
  const [shop, setShop] = useState(undefined)
  const [error, setError] = useState('')
  useEffect(() => {
    const current = normalizePath()
    if (current === '/login' || current === '/register') {
      history.replaceState(null, '', '/')
    }
    initializeWorkspace()
      .then(setShop)
      .catch(e => setError(e.message || 'Could not initialize local storage.'))
  }, [])
  if (shop === undefined) return <Loading error={error} />
  return <Workspace initial={shop} />
}

const initialPath = normalizePath()
const upload = initialPath.match(/^\/s\/([^/]+)$/)
createRoot(document.getElementById('root')).render(
  upload ? <Upload token={safeDecodeSegment(upload[1])} /> : <App />
)
