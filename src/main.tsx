import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowRight, ChartColumn, CircleHelp, Inbox, Layers3, RotateCcw, Check, Workflow } from 'lucide-react'
import '@fontsource-variable/inter'
import './style.css'
import './profile.css'
import { boardExample } from './learning.ts'
import { FreshLookup } from './FreshLookup.tsx'
import { tickets } from './data.ts'
import { initialWorkspace, memoryStatus, newTicket, upgradeWorkspace, type Workspace } from './workspace.ts'
import { Desk } from './Desk.tsx'
import { Library } from './Library.tsx'
import { Insights } from './Insights.tsx'
import { HandoffPage } from './HandoffPage.tsx'
import { Dialog } from './ui.tsx'
import { AssistantProvider, ServiceMenu, SessionNote, useAssistant } from './Assistant.tsx'
import { ProfileMenu, ProfilePage, EditProfileDialog, SettingsDialog } from './Profile.tsx'
import { restorePreferences, savePreferences, type Preferences } from './preferences.ts'

const storageKey = 'solve-once:workspace:v1'
const navigation = [
  ['inbox', 'Inbox', Inbox],
  ['memory', 'Memory', Layers3],
  ['handoff', 'Handoff', Workflow],
  ['insights', 'Insights', ChartColumn],
] as const

export type Actions = {
  state: Workspace
  update: (state: Workspace, message: string) => Promise<boolean>
  openTicket: (id: string) => void
}

function restore(): Workspace {
  try {
    const state = JSON.parse(localStorage.getItem(storageKey) || 'null')
    if (state && Array.isArray(state.memories) && Array.isArray(state.extra) && state.resolved && state.escalations) {
      return upgradeWorkspace(state)
    }
  } catch { /* Storage may be unavailable in private browsing. */ }
  return initialWorkspace()
}

function App() {
  const assistant = useAssistant()
  const [state, setState] = useState(restore)
  const latest = useRef(state)
  const saving = useRef(false)
  const [preferences, setPreferences] = useState(restorePreferences)
  const [hash, setHash] = useState(location.hash)
  const [modal, setModal] = useState<'help' | 'reset' | 'new' | 'edit-profile' | 'settings' | null>(null)
  const [notice, setNotice] = useState('')
  const [session, setSession] = useState(0)
  const [section, id] = hash.slice(1).split('/')
  const page = section === 'profile' ? 'profile' : navigation.find(item => item[0] === section)?.[0] ?? 'inbox'
  const selected = [...state.extra, ...tickets].find(t => t.id === id) ?? tickets[0]

  useEffect(() => {
    // Persist the initial review window once so refreshing never extends its lifetime.
    try { localStorage.setItem(storageKey, JSON.stringify(state)) } catch { /* Session only. */ }
    const synchronize = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) {
        latest.current = restore()
        setState(latest.current)
      }
    }
    window.addEventListener('storage', synchronize)
    return () => window.removeEventListener('storage', synchronize)
  }, [])
  useEffect(() => {
    const now = Date.now()
    const next = Math.min(...state.memories.filter(m => memoryStatus(m, now) === 'active').map(m => m.expiresAt))
    if (!Number.isFinite(next)) return
    // Browser timers have a signed 32-bit limit. Recheck long windows after a day.
    const timer = window.setTimeout(() => {
      latest.current = { ...latest.current }
      setState(latest.current)
    }, Math.min(next - now + 1, 86_400_000))
    return () => window.clearTimeout(timer)
  }, [state])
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

  function persist(next: Workspace, message: string) {
    latest.current = next
    setState(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
      setNotice(message)
    } catch { setNotice('Storage unavailable. Changes will last only until this tab reloads.') }
  }

  async function update(next: Workspace, message: string) {
    if (saving.current || state !== latest.current) {
      setNotice('The workspace changed. Review the latest version and try again.')
      return false
    }
    saving.current = true
    try {
      // Withhold changes until the prior approval is invalidated, including
      // publications made in another tab or a previous server session.
      if (state.memories.some(m => memoryStatus(m) === 'active' && !next.memories.includes(m)) &&
          !await assistant.invalidate(state.memories, next.memories)) {
        setNotice('Withdrawal failed. The review was not saved. Check the connection.')
        return false
      }
      if (state !== latest.current) {
        setNotice('The workspace changed during review. Check the latest version.')
        return false
      }
      persist(next, message)
      return true
    } finally { saving.current = false }
  }

  const close = () => setModal(null)
  const openTicket = (id: string) => {
    close()
    location.hash = 'inbox/' + id
    setHash(location.hash)
  }
  const actions: Actions = { state, update, openTicket }

  function changePreferences(next: Preferences) {
    setPreferences(next)
    const saved = savePreferences(next)
    setNotice(saved ? 'Demo preferences saved locally' : 'Storage unavailable. Preferences will last only until this tab reloads.')
    close()
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const ticket = newTicket(state, String(data.get('subject')), String(data.get('message')))
    if (!ticket.subject || !ticket.message) return
    if (!await update({ ...state, extra: [ticket, ...state.extra] }, 'Ticket created locally')) return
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
        <ServiceMenu/>
        <button className="icon" aria-label="Demo guide" title="Demo guide" onClick={() => setModal('help')}><CircleHelp size={19}/></button>
        <span className="divider"/>
        <ProfileMenu profile={preferences.profile} edit={() => setModal('edit-profile')}
          settings={() => setModal('settings')} help={() => setModal('help')} reset={() => setModal('reset')}/>
      </div>
    </header>
    {page === 'inbox' && <Desk key={session} {...actions} ticket={selected} create={() => setModal('new')}
      lifetimeDays={preferences.lifetimeDays} shareDefault={preferences.shareDefault}/>}
    {page === 'memory' && <Library {...actions} lifetimeDays={preferences.lifetimeDays} memoryId={id}/>}
    {page === 'profile' && <ProfilePage profile={preferences.profile} state={state} openTicket={openTicket}
      edit={() => setModal('edit-profile')} settings={() => setModal('settings')}/>}
    {page === 'handoff' && (['lookup', 'board', 'slack', 'export', 'offline', 'practice'].includes(id)
      ? <FreshLookup key={id} preset={id} request={id === 'practice' ? assistant.practice?.request : undefined}/> : <HandoffPage/>)}
    {page === 'insights' && <Insights {...actions}/>}
    {notice && <div className="toast row" role="status"><Check size={16}/>{notice}</div>}
    {modal === 'edit-profile' && <EditProfileDialog preferences={preferences} save={changePreferences} close={close}/>}
    {modal === 'settings' && <SettingsDialog preferences={preferences} save={changePreferences} close={close}/>}
    {modal === 'new' && <Dialog title="New ticket" close={close}>
      <p>Use fictional details. External checks require a separate confirmation.</p>
      <form onSubmit={create}>
        <div className="ticket-examples row">Load an example
          {[
            ['Board freeze', boardExample.subject, boardExample.message],
            ['Chinese', 'CSV \u5bfc\u51fa\u5361\u4f4f', '\u6574\u4e2a\u9879\u76ee\u7684\u4efb\u52a1\u5bfc\u51fa\u5230 99% \u5c31\u5361\u4f4f\u4e86\uff0c\u600e\u4e48\u529e\uff1f'],
            ['Spanish', 'Error al exportar CSV', 'La exportaci\u00f3n de todas las tareas se detiene al 99%. \u00bfC\u00f3mo puedo terminarla?'],
          ].map(([label, subject, message]) => <button type="button" key={label} onClick={event => {
            const fields = event.currentTarget.form!.elements
            const body = fields.namedItem('message') as HTMLTextAreaElement
            const title = fields.namedItem('subject') as HTMLInputElement
            title.value = subject
            body.value = message
            body.setCustomValidity('')
          }}>{label}</button>)}
        </div>
        <label>Subject<input name="subject" placeholder="What went wrong?" required maxLength={100} pattern=".*\S.*"/></label>
        <label>Customer message<textarea name="message" required maxLength={1500} rows={5}
          onChange={e => e.target.setCustomValidity(e.target.value.trim() ? '' : 'Add a message.')}
          placeholder="Describe the issue, what you expected and what you tried."/></label>
        <div className="modal-actions"><button type="button" className="secondary" onClick={close}>Cancel</button>
          <button className="primary">Create ticket <ArrowRight size={16}/></button></div>
      </form>
    </Dialog>}
    {modal === 'help' && <Dialog title="Try a support handoff" close={close}>
      <p>Act as the reviewer for Orbit, a fictional collaboration app. Iris and Theo share approved fixes. Nothing is sent to customers.</p>
      <ol className="guide">
        <li>Open <b>#1047</b> and check context for Theo’s Slack ticket.</li>
        <li>Review the draft. Leave sharing on, approve it and publish the saved fix.</li>
        <li>Choose <b>Test a new session</b>. Search as Iris with just a customer question. Check the returned version and source ticket.</li>
      </ol>
      <p>To teach a new issue, choose <b>New ticket → Board freeze</b> and load the specialist example. Review the conditions before sharing the fix.</p>
      <SessionNote/>
      <div className="modal-actions between">
        <button className="text-button" onClick={() => setModal('reset')}><RotateCcw size={15}/>Reset demo</button>
        <button className="primary" onClick={() => { setSession(session + 1); openTicket(state.resolved['1047'] ? '1035' : '1047') }}>
          Open #{state.resolved['1047'] ? '1035' : '1047'} <ArrowRight size={16}/></button>
      </div>
    </Dialog>}
    {modal === 'reset' && <Dialog title="Reset the demo?" close={close}>
      <p>This restores the sample inbox and clears browser reviews and publications. Server approvals, external records and usage limits are unchanged.</p>
      <div className="modal-actions"><button className="secondary" onClick={close}>Cancel</button>
        <button className="primary" disabled={assistant.busy} onClick={() => {
          if (saving.current || !assistant.reset()) {
            setNotice('Could not reset the demo. Check local storage and try again.')
            return
          }
          persist(initialWorkspace(), 'Demo restored')
          setSession(session + 1)
          openTicket(tickets[0].id)
        }}>Reset demo</button></div>
    </Dialog>}
  </>
}

const dedicated = location.origin === 'http://127.0.0.1:4174' && new URLSearchParams(location.search).get('handoff') === '1'
createRoot(document.getElementById('root')!).render(dedicated ? <>
  <header className="appbar"><a href="./" className="brand"><img src="./mark.svg" width="36" alt=""/>SolveOnce</a>
    <span className="demo">Single session</span></header>
  <HandoffPage server/>
</> : <AssistantProvider><App/></AssistantProvider>)
