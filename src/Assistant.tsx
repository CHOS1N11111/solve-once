import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Check, ChevronDown, CircleCheck, CloudUpload, Database, HardDrive, Search, Sparkles } from 'lucide-react'
import { localStore } from './benchmark.ts'
import { approvedVersion, createAssistant, draftAction, receipt, type AssistAction, type AssistResponse, type Connection, type DraftResult } from './assist.ts'
import type { Ticket } from './data.ts'
import { memoryStatus, type Memory } from './workspace.ts'
import { Dialog } from './ui.tsx'
import './assistant.css'

const server = location.origin === 'http://127.0.0.1:4175' && new URLSearchParams(location.search).get('desk') === '1'
const localSession = () => createAssistant({ connect: async () => localStore(), meko: false })

type Session = {
  connection?: Connection
  busy: boolean
  error: string
  published: Set<string>
  run: (action: AssistAction) => Promise<AssistResponse>
  reset: () => void
}
const context = createContext<Session | null>(null)
export function useAssistant() { return useContext(context)! }

async function request(action?: AssistAction): Promise<AssistResponse> {
  const response = await fetch('/api/desk', {
    ...(action ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action) } : {}),
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(90_000),
  })
  if (!response.ok) throw new Error()
  const data = await response.json()
  if (!data?.connection?.used) throw new Error()
  return data
}

export function AssistantProvider({ children }: { children: ReactNode }) {
  const [local] = useState(localSession)
  const session = useRef(local)
  const [connection, setConnection] = useState<Connection | undefined>(server ? undefined : local.status())
  const [published, setPublished] = useState(new Set<string>())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const unavailable = 'Desk unavailable. Check the local server and reload. The workspace still works offline.'
  useEffect(() => {
    if (server) void request().then(value => setConnection(value.connection)).catch(() => setError(unavailable))
    return () => { void session.current.close() }
  }, [])
  function reset() {
    if (server) return
    void session.current.close()
    session.current = localSession()
    setPublished(new Set())
    setConnection(session.current.status())
  }
  async function run(action: AssistAction): Promise<AssistResponse> {
    setBusy(true)
    const active = session.current
    try {
      const value = server ? await request(action) : await active.run(action)
      if (active === session.current) {
        setConnection(value.connection)
        if (value.result?.action === 'publish' && action.action === 'publish') {
          setPublished(previous => new Set(previous).add(receipt(action.approved)))
        }
      }
      return value
    } catch {
      setError(unavailable)
      return { connection: connection!, error: 'The operation could not be confirmed. Check the service before trying again.' }
    } finally { setBusy(false) }
  }
  return <context.Provider value={{ connection, busy, error, published, run, reset }}>{children}</context.Provider>
}

function connectionLabel(connection?: Connection) {
  if (!connection) return 'Checking'
  if (connection.stopped) return 'Stopped'
  if (connection.meko && connection.model) return 'Meko + AI'
  if (connection.meko) return 'Meko'
  return connection.model ? 'AI drafts' : server ? 'Local session' : 'Local demo'
}

export function ServiceMenu() {
  const [show, setShow] = useState(false)
  const { connection: c, error } = useAssistant()
  const live = c?.model || c?.meko
  return <>
    <button onClick={() => setShow(true)} className={'demo connection-badge' + (live ? ' live' : '')} title="Connections and usage">
      <span className="dot"/>{error ? 'Unavailable' : connectionLabel(c)}<ChevronDown size={13}/>
    </button>
    {show && <Dialog title="Connections and usage" close={() => setShow(false)}>
      {error && <p className="caution">{error}</p>}
      {c && <>
        <p>{live ? 'Only confirmed actions in the inbox or Memory can use external services.' : 'This session uses the Orbit guide and a temporary search index. No external services are called.'}</p>
        <section className="service-grid">
          <strong className="row"><Database size={16}/>{c.meko ? 'Meko' : 'Local index'}</strong>
          <span>Searches</span><b>{c.used.searches}{c.limits && ' / ' + c.limits.searches}</b>
          <span>Write attempts</span><b>{c.used.writes}{c.limits && ' / ' + c.limits.writes}</b>
          <strong className="row"><Sparkles size={16}/>{c.model ? 'Model enabled' : 'Guide only'}</strong>
          <span>Model requests</span><b>{c.used.generations}{c.model && c.limits && ' / ' + c.limits.generations}</b>
        </section>
        <p className="fine">{server ? 'Counts include attempted operations since server startup. Refreshing does not restore this allowance.' : 'The index resets when the tab reloads. Approved inbox fixes stay in this browser.'}</p>
        {c.stopped && <p className="caution">This service session stopped after an error. Check configuration and available quota.</p>}
        <h3>Try a verified handoff</h3>
        <p>Check context on #1047. Review the draft, approve it and publish the fix. Then check #1035 to verify that Iris retrieves Theo’s exact revision.</p>
        <div className="modal-actions">
          <a href="#inbox/1035" className="secondary" onClick={() => setShow(false)}>Open #1035</a>
          <a href="#inbox/1047" className="primary" onClick={() => setShow(false)}>Open #1047<ArrowRight size={15}/></a>
        </div>
      </>}
    </Dialog>}
  </>
}

export function SessionNote() {
  const { connection: c } = useAssistant()
  return <p className="local-note"><HardDrive size={18}/>{c?.model || c?.meko
    ? 'External services are enabled for this session. Review every prompt and publication before confirming.'
    : 'Local demo with 36 synthetic tickets. No Meko or model requests are made.'}</p>
}

export function PublishFix({ memory }: { memory: Memory }) {
  const { connection: c, run, busy, error, published } = useAssistant()
  const [confirm, setConfirm] = useState(false)
  const [failure, setFailure] = useState('')
  if (!c || memoryStatus(memory) !== 'active') return null
  const approved = approvedVersion(memory)
  const target = c.meko ? 'Meko' : 'local index'
  if (published.has(receipt(approved))) return <small className="published row"><CircleCheck size={15}/>Published to {target}</small>
  const disabled = c.stopped || !!error || !!(c.limits && c.used.writes >= c.limits.writes)
  const send = async () => {
    const value = await run({ action: 'publish', approved })
    setFailure(value.error || '')
    setConfirm(false)
  }
  return <div className="publish-control">
    <button className="text-button" disabled={disabled || busy} onClick={() => setConfirm(true)}>
      <CloudUpload size={16}/>{disabled ? 'Publishing unavailable' : 'Publish to ' + target}
    </button>
    {failure && <p className="caution" role="alert">{failure}</p>}
    {confirm && <Dialog title={'Publish to ' + target + '?'} close={() => { if (!busy) setConfirm(false) }}>
      <p>{c.meko ? 'This uses one Meko memory write. The record can persist in the configured datapack.' : 'This saves a test record to the temporary local search index.'}</p>
      <p className="review-preview" lang={approved.language}>{approved.fix}</p>
      <small>The record includes the issue, agent, source #{approved.sourceId}, version, language and review dates. It excludes messages and review notes.</small>
      <p className="fine">Later corrections stop this version from matching. They do not delete an external record.</p>
      <div className="modal-actions">
        <button className="secondary" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
        <button className="primary" disabled={busy} onClick={send}><CloudUpload size={16}/>{busy ? 'Publishing…' : 'Publish fix'}</button>
      </div>
    </Dialog>}
  </div>
}

export function DraftCheck({ ticket, memory, evidence, onResult }: {
  ticket: Ticket; memory?: Memory; evidence: string; onResult: (result: DraftResult) => void
}) {
  const { connection: c, run, busy, error } = useAssistant()
  const [confirm, setConfirm] = useState(false)
  const [failure, setFailure] = useState('')
  if (!c) return null
  const disabled = c.stopped || !!error || !!(c.limits && c.used.searches >= c.limits.searches)
  async function check() {
    setConfirm(false)
    try {
      const value = await run(draftAction(ticket, memory))
      if (value.result?.action === 'draft') onResult(value.result)
      setFailure(value.error || '')
    } catch { setFailure('The fix has changed. Review the new version first.') }
  }
  return <>
    <div className="check-draft row between">
      <button className="text-button" disabled={busy || disabled} onClick={() => c.meko || c.model ? setConfirm(true) : void check()}>
        {c.model ? <Sparkles size={15}/> : <Search size={15}/>}
        {busy ? 'Checking…' : disabled ? 'Check unavailable' : c.model ? 'Check context & draft' : 'Check context'}
      </button>
      <small>{disabled ? 'See connections' : c.meko ? 'Meko search' : 'Local search'}</small>
    </div>
    {failure && <p role="alert" className="caution">{failure}</p>}
    {confirm && <Dialog title="Check ticket context?" close={() => setConfirm(false)}>
      <p>{c.meko ? 'One Meko search will use this ticket subject and message.' : 'Search stays in the local index.'}
        {c.model && ' If no verified fix is found, the model receives the ticket and the approved steps below for one draft.'}</p>
      <p className="review-preview"><b>{ticket.subject}</b>{'\n'}{ticket.message}</p>
      {c.model && <p className="review-preview">{evidence}</p>}
      <small>Use fictional content. No notes, account details or raw search results are included automatically.</small>
      <div className="modal-actions"><button className="secondary" onClick={() => setConfirm(false)}>Cancel</button>
        <button className="primary" disabled={busy} onClick={check}><Check size={16}/>Confirm check</button></div>
    </Dialog>}
  </>
}

export function DraftEvidence({ result, model, meko, edited }: { result: Omit<DraftResult, 'fix'>; model: boolean; meko: boolean; edited: boolean }) {
  const verified = result.source === 'verified'
  const source = meko ? 'Meko' : 'Local index'
  return <div className={'draft-evidence' + (verified ? ' verified' : '')}>
    <b className="row">{verified ? <CircleCheck size={15}/> : <Search size={15}/>}{source} · {verified ? 'Verified #' + result.sourceId : 'No verified match'}</b>
    <small>{result.counts.memory} memory · {result.counts.knowledge} knowledge · {result.counts.conversations} conversation hits · {result.searchMs.toFixed(1)} ms</small>
    <small>{result.generated ? 'Model draft · ' + result.modelMs!.toFixed(1) + ' ms · ' + (result.usage
      ? result.usage.inputTokens + ' in / ' + result.usage.outputTokens + ' out' : 'Token usage unavailable')
      : verified && model ? 'Skipped model call' : result.source === 'guide' ? 'Guide response' : 'Reviewed workspace fix'}
      {edited && ' · Edited'}</small>
  </div>
}
