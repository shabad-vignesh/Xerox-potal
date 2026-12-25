import { useEffect, useState } from 'react'
import {
  ArrowDownWideNarrow, Check, ChevronDown, ChevronLeft, ChevronRight, CircleCheck,
  Clock3, Ellipsis, Eye, Files, Inbox, MessageSquareText, Plus, Printer,
  QrCode, Search, ShieldCheck, Trash2, X,
} from 'lucide-react'
import { fileSize, initials, labels, relativeTime } from './api'
import { removeFile, removeRequest, setRequestStatus } from './store'
import { Colour, Confirm, FileIcon, Modal, Popup, Spinner } from './UI'
import { NewRequest } from './Upload'
import Preview from './Preview'
import StatusArt from './StatusArt'

const states = ['pending', 'printing', 'completed']
const statusIcons = { pending: Clock3, printing: Printer, completed: CircleCheck }
const pageSize = 10

function Metrics({ requests, filter, onFilter }) {
  return <div className="metrics">
    {states.map(status => <button key={status} className={'metric ' + status}
      aria-pressed={filter === status} onClick={() => onFilter(filter === status ? 'all' : status)}>
      <span>{labels[status]}</span>
      <strong>{requests ? requests.filter(r => r.status === status).length : '–'}</strong>
      <StatusArt type={status} />
    </button>)}
  </div>
}

function StatusOptions({ item, onStatus, active = false }) {
  return states.map(status => {
    if (!active && item.status === status) return null
    const Icon = statusIcons[status]
    return <button key={status} onClick={() => onStatus(item, status)}>
      <Icon />{active ? labels[status] : 'Mark as ' + labels[status].toLowerCase()}
      {active && item.status === status && <Check className="push" />}
    </button>
  })
}

function Status({ item, onStatus }) {
  return <Popup label={'Change status for ' + item.customer + ', currently ' + labels[item.status]} className="status"
    buttonClass={'badge ' + item.status} trigger={<><i />{labels[item.status]}<ChevronDown size={13} /></>}>
    <span className="menu-label">Request status</span>
    <StatusOptions active item={item} onStatus={onStatus} />
  </Popup>
}

function RequestRow({ item, actions }) {
  const file = item.files[0]
  const more = item.files.length - 1
  const { preview, details, remove, onStatus } = actions
  return <tr>
    <td className="person">
      <button onClick={() => details(item)} title={'View request from ' + item.customer}>
        <span className="avatar">{initials(item.customer)}</span><span className="cut">{item.customer}</span>
      </button>
    </td>
    <td className="documents">
      <div>
        <button onClick={() => preview(item, file)} title={'Preview ' + file.name}>
          <FileIcon type={file.type} name={file.name} /><span className="cut">{file.name}</span>
        </button>
        {more > 0 && <button className="extra" title="View all files" onClick={() => details(item)}>+{more}</button>}
      </div>
    </td>
    <td className="prefs">
      <button onClick={() => details(item)} title={item.notes || (item.pages ? 'Pages ' + item.pages : 'Print preferences')}>
        <Colour value={item.color} /><span className="separator">·</span>
        {item.copies} {item.copies === 1 ? 'copy' : 'copies'}
        {(item.notes || item.pages) && <MessageSquareText size={14} aria-label="Instructions" />}
      </button>
    </td>
    <td className="received"><time dateTime={item.createdAt} title={new Date(item.createdAt).toLocaleString()}>{relativeTime(item.createdAt)}</time></td>
    <td className="state"><Status {...{ item, onStatus }} /></td>
    <td className="actions">
      <div>
        <button className="icon-btn view" title="Preview" aria-label={'Preview files for ' + item.customer} onClick={() => preview(item, file)}><Eye size={18} /></button>
        <button className="btn print-btn" aria-label={'Print for ' + item.customer} onClick={() => more ? details(item) : preview(item, file, true)}><Printer size={16} />Print</button>
        <Popup label={'More actions for ' + item.customer} trigger={<Ellipsis size={20} />}>
          <button onClick={() => details(item)}><Files />Request details</button>
          <StatusOptions {...{ item, onStatus }} />
          <hr />
          <button className="destructive" onClick={() => remove(item)}><Trash2 />Delete request</button>
        </Popup>
      </div>
    </td>
  </tr>
}

function RequestDetails({ item, actions, onClose }) {
  const { preview, remove, onStatus } = actions
  return <Modal title="Request details" onClose={onClose} className="details">
    <div className="details-title">
      <div><h3>{item.customer}</h3><p>{new Date(item.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</p></div>
      <Status {...{ item, onStatus }} />
    </div>
    <div className="directions">
      <div><Colour value={item.color} /><span>{item.copies} {item.copies === 1 ? 'copy' : 'copies'}</span><span>{item.pages ? 'Pages ' + item.pages : 'All pages'}</span></div>
      {item.notes && <p>{item.notes}</p>}
    </div>
    <h3>Files ({item.files.length})</h3>
    {item.files.map(file => <div className="detail-file" key={file.id}>
      <FileIcon type={file.type} name={file.name} />
      <button className="filename" onClick={() => preview(item, file)} title={file.name}><span className="cut">{file.name}</span>
        <small>{fileSize(file.size)}{file.type === 'application/pdf' && file.pageCount ? ' · ' + file.pageCount + (file.pageCount === 1 ? ' page' : ' pages') : ''}</small>
      </button>
      <button className="icon-btn" title="Preview" aria-label={'Preview ' + file.name} onClick={() => preview(item, file)}><Eye size={17} /></button>
      <button className="icon-btn" title="Print" aria-label={'Print ' + file.name} onClick={() => preview(item, file, true)}><Printer size={17} /></button>
      <button className="icon-btn" title="Delete" aria-label={'Delete ' + file.name} onClick={() => remove(item, file)}><Trash2 size={17} /></button>
    </div>)}
    <div className="dialog-buttons">
      <button className="btn destructive" onClick={() => remove(item)}><Trash2 size={16} />Delete request</button>
      {item.status !== 'completed' && <button className="btn primary" onClick={() => onStatus(item, 'completed')}><Check size={17} />Mark completed</button>}
    </div>
  </Modal>
}

function Toolbar({ filter, changeFilter, query, search, sort, setSort, count }) {
  return <div className="toolbar">
    <Popup className="filter" align="left" buttonClass="filter-btn" label={'Filter by status, ' + labels[filter]}
      trigger={<>{labels[filter]}<span className="count">{count}</span><ChevronDown size={17} /></>}>
      {Object.entries(labels).map(([status, label]) =>
        <button key={status} onClick={() => changeFilter(status)}>{label}{status === filter && <Check className="push" />}</button>)}
    </Popup>
    <label className="search">
      <Search size={17} />
      <input type="text" aria-label="Search customers or files" value={query} onChange={e => search(e.target.value)} placeholder="Search name or file…" />
      {query && <button className="icon-btn" aria-label="Clear search" onClick={() => search('')}><X size={16} /></button>}
    </label>
    <Popup className="sort" label={'Sort by ' + sort} buttonClass="btn" trigger={<><ArrowDownWideNarrow size={17} /><span>{sort}</span><ChevronDown size={15} /></>}>
      {['Newest first', 'Oldest first', 'Customer A–Z'].map(option =>
        <button key={option} onClick={() => setSort(option)}>{option}{option === sort && <Check className="push" />}</button>)}
    </Popup>
  </div>
}

export default function Queue({ shop, requests, refresh, live, hostStatus, notify, selected, setSelected, navigate }) {
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('Newest first')
  const [page, setPage] = useState(1)
  const [panel, setPanel] = useState(null)
  const [, setClock] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setClock(n => n + 1), 15000)
    return () => clearInterval(id)
  }, [])
  useEffect(() => {
    if (!selected || !requests) return
    if (requests.some(r => r.id === selected)) setPanel({ kind: 'details', id: selected })
    setSelected('')
    if (location.hash) history.replaceState(null, '', '/')
  }, [selected, requests, setSelected])

  const results = (requests || []).filter(r => {
    if (filter !== 'all' && r.status !== filter) return false
    return [r.customer, ...r.files.map(f => f.name)].some(s => s.toLowerCase().includes(query.trim().toLowerCase()))
  })
  if (sort === 'Oldest first') results.reverse()
  if (sort === 'Customer A–Z') results.sort((a, b) => a.customer.localeCompare(b.customer))
  const pages = Math.max(1, Math.ceil(results.length / pageSize))
  const current = Math.min(page, pages)
  const offset = (current - 1) * pageSize
  const active = requests?.find(r => r.id === panel?.id)
  const changeFilter = value => { setPage(1); setFilter(value) }
  const search = value => { setPage(1); setQuery(value) }
  const reset = () => { changeFilter('all'); search(''); setSort('Newest first') }
  const close = () => setPanel(null)
  const actions = {
    preview: (item, file, autoPrint = false) => setPanel({ kind: 'preview', id: item.id, fileId: file.id, autoPrint, fromDetails: panel?.kind === 'details' }),
    details: item => setPanel({ kind: 'details', id: item.id }),
    remove: (item, file) => setPanel({ kind: 'delete', id: item.id, file, returnToDetails: Boolean(file && item.files.length > 1) }),
    async onStatus(item, status) {
      if (status === item.status) return
      try {
        await setRequestStatus(item.id, status)
        await refresh()
        if (status === 'completed') close()
        notify('Marked ' + item.customer + ' as ' + labels[status].toLowerCase())
      } catch (err) { notify(err.message, true) }
    }
  }
  const badgeText = live ? 'Live P2P' : hostStatus === 'taken' ? 'Another tab active' : hostStatus === 'offline' ? 'Offline' : 'Connecting'
  return <main className="wrap dashboard">
    <div className="page-title">
      <h1>Print queue</h1>
      <span className={'live' + (live ? '' : ' offline')}><i />{badgeText}</span>
      <button className="btn primary" onClick={() => setPanel({ kind: 'new' })}><Plus size={19} />New request</button>
    </div>
    <Metrics requests={requests} filter={filter} onFilter={changeFilter} />
    <section className="panel requests" aria-label="Print requests">
      <Toolbar {...{ filter, changeFilter, query, search, sort }} setSort={s => { setPage(1); setSort(s) }} count={results.length} />
      <table>
        <thead><tr>{['Customer', 'Files', 'Print settings', 'Received', 'Status', 'Actions'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>
          {results.slice(offset, offset + pageSize).map(item => <RequestRow key={item.id} {...{ item, actions }} />)}
        </tbody>
      </table>
      {!requests ? <div className="empty"><Spinner /></div>
        : !results.length && <div className="empty">
          <Inbox size={36} />
          <h2>{requests.length ? 'No matching requests' : 'Your queue is empty'}</h2>
          {requests.length ? <button className="text-btn" onClick={reset}>Clear search and filters</button>
            : <><p>Share your shop QR code to receive files directly in this browser.</p>
              <a className="btn" href="/qr" onClick={e => { e.preventDefault(); navigate('/qr') }}><QrCode size={16} />Show QR code</a></>}
        </div>}
      {pages > 1 && <div className="pagination">
        {offset + 1}–{Math.min(offset + pageSize, results.length)} of {results.length}
        <button className="icon-btn" aria-label="Previous requests" disabled={current === 1} onClick={() => setPage(current - 1)}><ChevronLeft size={16} /></button>
        <button className="icon-btn" aria-label="Next requests" disabled={current === pages} onClick={() => setPage(current + 1)}><ChevronRight size={16} /></button>
      </div>}
    </section>
    <p className="retention"><ShieldCheck size={15} />No database · Files stay in this browser and expire after 24 hours.</p>
    {panel?.kind === 'new' && <NewRequest shop={shop} onClose={close} onDone={({ name }) => {
      close(); reset(); refresh(); notify('Added ' + name + ' to the queue')
    }} />}
    {active && panel?.kind === 'details' && <RequestDetails item={active} actions={actions} onClose={close} />}
    {active && panel?.kind === 'preview' && <Preview request={active} fileId={panel.fileId} autoPrint={panel.autoPrint}
      onClose={() => panel.fromDetails ? actions.details(active) : close()} />}
    {active && panel?.kind === 'delete' && <Confirm title={panel.file ? 'Delete file?' : 'Delete request?'}
      message={panel.file ? 'Permanently delete “' + panel.file.name + '” from this request?' + (active.files.length === 1 ? ' This also removes the request.' : '') :
        'Permanently delete the request from ' + active.customer + ' and all attached files? This cannot be undone.'}
      action={panel.file ? 'Delete file' : 'Delete request'}
      onClose={() => panel.returnToDetails ? actions.details(active) : close()}
      onConfirm={async () => {
        if (panel.file) await removeFile(panel.file.id)
        else await removeRequest(active.id)
        await refresh()
        notify(panel.file ? 'File deleted' : 'Request deleted')
      }} />}
  </main>
}
