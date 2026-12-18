import { useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowRight, ChartColumn, CircleHelp, Inbox, Layers3, RotateCcw, HardDrive, Check, Workflow } from 'lucide-react'
import '@fontsource-variable/inter'
import './style.css'
import { tickets } from './data.ts'
import { initialWorkspace, newTicket, type Workspace } from './workspace.ts'
import { Desk } from './Desk.tsx'
import { Library } from './Library.tsx'
import { Insights } from './Insights.tsx'
import { HandoffPage } from './HandoffPage.tsx'
import { Dialog } from './ui.tsx'

const storageKey = 'solve-once:workspace:v1'
const navigation = [
  ['inbox', 'Inbox', Inbox],
  ['memory', 'Memory', Layers3],
  ['handoff', 'Handoff', Workflow],
  ['insights', 'Insights', ChartColumn],
] as const

export type Actions = {
  state: Workspace
  update: (state: Workspace, message: string) => void
  openTicket: (id: string) => void
}

function restore(): Workspace {
  try {
    const state = JSON.parse(localStorage.getItem(storageKey) || 'null')
    if (state && Array.isArray(state.memories) && Array.isArray(state.extra) && state.resolved && state.escalations) return state
  } catch { /* Storage may be unavailable in private browsing. */ }
  return initialWorkspace()
}

function App() {
  const [state, setState] = useState(restore)
  const [hash, setHash] = useState(location.hash)
  const [modal, setModal] = useState<'help' | 'reset' | 'new' | null>(null)
  const [notice, setNotice] = useState('')
  const [session, setSession] = useState(0)
  const [section, id] = hash.slice(1).split('/')
  const page = navigation.find(item => item[0] === section)?.[0] ?? 'inbox'
  const selected = [...state.extra, ...tickets].find(t => t.id === id) ?? tickets[0]

  useEffect(() => {
    const go = () => setHash(location.hash)
    window.addEventListener('hashchange', go)
    return () => window.removeEventListener('hashchange', go)
  }, [])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 3500)
    return () => window.clearTimeout(timer)
  }, [notice])

  function update(next: Workspace, message: string) {
    setState(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
      setNotice(message)
    } catch { setNotice('Storage unavailable. Changes will last only until this tab reloads.') }
  }

  const close = () => setModal(null)
  const openTicket = (id: string) => {
    close()
    location.hash = 'inbox/' + id
    setHash(location.hash)
  }
  const actions: Actions = { state, update, openTicket }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const ticket = newTicket(state, String(data.get('subject')), String(data.get('message')))
    if (!ticket.subject || !ticket.message) return
    update({ ...state, extra: [ticket, ...state.extra] }, 'Ticket created locally')
    setSession(session + 1)
    openTicket(ticket.id)
  }

  return <>
    <header className="appbar">
      <a href="#inbox" className="brand"><img src="./mark.svg" width="36" alt=""/>SolveOnce</a>
      <nav aria-label="Workspace">{navigation.map(([path, label, Icon]) =>
        <a key={path} href={'#' + path} aria-current={page === path ? 'page' : undefined}>
          <Icon size={17}/>{label}
        </a>)}</nav>
      <div className="top-actions row">
        <span className="demo"><span className="dot"/>Local demo</span>
        <button className="icon" aria-label="Demo guide" title="Demo guide" onClick={() => setModal('help')}><CircleHelp size={19}/></button>
        <span className="divider"/>
        <span className="profile row" title="Alex Rivers · Demo reviewer"><span className="avatar">AR</span></span>
      </div>
    </header>
    {page === 'inbox' && <Desk key={session} {...actions} ticket={selected} create={() => setModal('new')}/>}
    {page === 'memory' && <Library {...actions}/>}
    {page === 'handoff' && <HandoffPage/>}
    {page === 'insights' && <Insights {...actions}/>}
    {notice && <div className="toast row" role="status"><Check size={16}/>{notice}</div>}
    {modal === 'new' && <Dialog title="New ticket" close={close}>
      <p>Use fictional details. Tickets stay in this browser.</p>
      <form onSubmit={create}>
        <label>Subject<input name="subject" placeholder="What went wrong?" required maxLength={100} pattern=".*\S.*"/></label>
        <label>Customer message<textarea name="message" required maxLength={1500} rows={5}
          onChange={e => e.target.setCustomValidity(e.target.value.trim() ? '' : 'Add a message.')}
          placeholder="Describe the issue, what you expected and what you tried."/></label>
        <div className="modal-actions"><button type="button" className="secondary" onClick={close}>Cancel</button>
          <button className="primary">Create ticket <ArrowRight size={16}/></button></div>
      </form>
    </Dialog>}
    {modal === 'help' && <Dialog title="Try a support handoff" close={close}>
      <p>Act as the reviewer for Orbit, a fictional collaboration app. Iris and Theo are rule-based agents. Nothing is sent to customers.</p>
      <ol className="guide">
        <li>Open <b>#1047</b> and review Theo’s suggested fix for missing Slack notifications.</li>
        <li>Edit the fix if needed. Leave sharing on and approve it.</li>
        <li>Open <b>#1035</b> to see Iris reuse Theo’s approved fix. Follow the source back to the original ticket.</li>
      </ol>
      <p className="local-note"><HardDrive size={18}/>Local demo · 36 synthetic tickets and a sample review history. This workspace makes no calls to Meko or a model.</p>
      <div className="modal-actions between">
        <button className="text-button" onClick={() => setModal('reset')}><RotateCcw size={15}/>Reset demo</button>
        <button className="primary" onClick={() => { setSession(session + 1); openTicket(state.resolved['1047'] ? '1035' : '1047') }}>
          Open #{state.resolved['1047'] ? '1035' : '1047'} <ArrowRight size={16}/></button>
      </div>
    </Dialog>}
    {modal === 'reset' && <Dialog title="Reset the demo?" close={close}>
      <p>This removes your local tickets, reviews and memory changes and restores the original sample inbox.</p>
      <div className="modal-actions"><button className="secondary" onClick={close}>Cancel</button>
        <button className="primary" onClick={() => {
          update(initialWorkspace(), 'Demo restored')
          setSession(session + 1)
          openTicket(tickets[0].id)
        }}>Reset demo</button></div>
    </Dialog>}
  </>
}

const dedicated = new URLSearchParams(location.search).get('handoff') === '1'
createRoot(document.getElementById('root')!).render(dedicated ? <>
  <header className="appbar"><a href="./" className="brand"><img src="./mark.svg" width="36" alt=""/>SolveOnce</a>
    <span className="demo">Single session</span></header>
  <HandoffPage server/>
</> : <App/>)
