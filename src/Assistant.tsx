import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Check, ChevronDown, CircleCheck, CloudUpload, Database, HardDrive, Search, Sparkles } from 'lucide-react'
import { localDesk } from './localDesk.ts'
import { boardExample, lessonId } from './learning.ts'
import { fingerprint } from './registry.ts'
import { languageNames } from './languages.ts'
import { approvedVersion, createAssistant, draftAction, receipt, withdrawals, type AssistAction, type AssistResponse, type Connection, type DraftResult } from './assist.ts'
import type { Ticket } from './data.ts'
import type { Practice } from './practice.ts'
import { memoryStatus, type Memory } from './workspace.ts'
import { Dialog, duration } from './ui.tsx'
import './assistant.css'

const server = location.origin === 'http://127.0.0.1:4175' && new URLSearchParams(location.search).get('desk') === '1'
function browserIndex() {
  try { return localDesk(window.localStorage) } catch { return localDesk() }
}
const localSession = (index: ReturnType<typeof localDesk>) => createAssistant({ ...index, meko: false, skipEmptySearch: true })

type Session = {
  connection?: Connection
  busy: boolean
  error: string
  published: Set<string>
  practice?: Practice
  setPractice: (value?: Practice) => void
  run: (action: AssistAction) => Promise<AssistResponse>
  reset: () => boolean
  invalidate: (before: Memory[], after: Memory[]) => Promise<boolean>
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
  const [index] = useState(browserIndex)
  const [local] = useState(() => localSession(index))
  const session = useRef(local)
  const [connection, setConnection] = useState<Connection | undefined>(server ? undefined : local.status())
  const [published, setPublished] = useState(new Set<string>())
  // A single rehearsal stays in this tab and never enters the workspace or publication.
  const [practice, setPractice] = useState<Practice>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const channel = useRef<BroadcastChannel | undefined>(undefined)
  const version = useRef(0)
  const indexChange = useRef(0)
  const refreshConnection = useRef<() => void>(() => {})
  function publications(next: Set<string>) {
    setPublished(current => current.size === next.size && [...current].every(item => next.has(item)) ? current : next)
  }
  const unavailable = 'Desk unavailable. Check the local server and reload. The workspace still works offline.'
  const storageError = 'The local search index is unavailable. Check browser storage or reset the demo.'
  useEffect(() => {
    let active = true
    const refresh = () => {
      const attempt = ++version.current
      void request().then(({ connection: state }) => {
        if (!active || version.current !== attempt) return
        setConnection(state)
        publications(new Set(state.publishedDigests))
        setError(previous => previous === unavailable ? '' : previous)
      }).catch(() => {
        if (active && version.current === attempt) { setError(unavailable); publications(new Set()) }
      })
    }
    const sync = (event?: StorageEvent) => {
      if (server) {
        if (event?.key === 'solve-once:workspace:v1' || !event?.key) refresh()
        return
      }
      if (event?.key && !['solve-once:approvals:v1', 'solve-once:publications:v1', 'solve-once:revocations:v1'].includes(event.key)) return
      const current = session.current
      const attempt = ++version.current
      void index.publications().then(value => {
        if (active && current === session.current && attempt === version.current) publications(value)
      }).catch(() => { if (active) { setError(storageError); publications(new Set()) } })
    }
    if (server) {
      refreshConnection.current = refresh
      window.addEventListener('focus', refresh)
      if (typeof BroadcastChannel !== 'undefined') {
        channel.current = new BroadcastChannel('solve-once:desk')
        channel.current.onmessage = () => {
          // Invalidate displayed and in-flight answers before waiting for GET.
          indexChange.current++
          setPublished(new Set())
          refresh()
        }
      }
    }
    sync()
    window.addEventListener('storage', sync)
    return () => {
      active = false
      refreshConnection.current = () => {}
      channel.current?.close()
      window.removeEventListener('focus', refresh)
      window.removeEventListener('storage', sync)
      void session.current.close()
    }
  }, [index])
  function reset() {
    setPractice(undefined)
    if (server) return true
    try { index.reset() } catch { setError(storageError); return false }
    void session.current.close()
    session.current = localSession(index)
    setPublished(new Set())
    setConnection(session.current.status())
    setError('')
    return true
  }
  async function invalidate(before: Memory[], after: Memory[]) {
    try {
      for (const action of await withdrawals(before, after)) {
        if ((await run(action)).result?.action !== 'withdraw') throw new Error()
      }
      return true
    } catch {
      setError('The approval could not be withdrawn. Check storage and the desk connection before reviewing again.')
      return false
    }
  }
  async function run(action: AssistAction): Promise<AssistResponse> {
    setBusy(true)
    const active = session.current
    const indexAtStart = indexChange.current
    const attempt = ++version.current
    try {
      const value = server ? await request(action) : await active.run(action)
      if (active === session.current) {
        if (server && attempt !== version.current) {
          // A refresh began while the response was in transit. Obtain a
          // current snapshot instead of overwriting it with the older one.
          refreshConnection.current()
        } else {
          setConnection(value.connection)
          if (server) publications(new Set(value.connection.publishedDigests))
        }
        if (indexAtStart !== indexChange.current && value.result?.action === 'draft' && value.result.source === 'verified') {
          return { connection: value.connection, error: 'Shared memory changed. Check the current version again.' }
        }
        if (value.result?.action === 'publish' || value.result?.action === 'withdraw') {
          if (server) channel.current?.postMessage('refresh')
          else publications(await index.publications())
        }
      }
      return value
    } catch {
      setError(unavailable)
      return { connection: connection!, error: 'The operation could not be confirmed. Check the service before trying again.' }
    } finally { setBusy(false) }
  }
  return <context.Provider value={{ connection, busy, error, published, practice, setPractice, run, reset, invalidate }}>{children}</context.Provider>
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
        {live && <p>Confirm each external request before sending.</p>}
        <section className="service-grid">
          <strong className="row"><Database size={16}/>{c.meko ? 'Meko' : 'Local index'}</strong>
          <span>Searches</span><b>{c.used.searches}{c.limits && ' / ' + c.limits.searches}</b>
          <span>Write attempts</span><b>{c.used.writes}{c.limits && ' / ' + c.limits.writes}</b>
          <strong className="row"><Sparkles size={16}/>{c.model ? 'Model enabled' : 'Guide only'}</strong>
          <span>Model requests</span><b>{c.used.generations}{c.model && c.limits && ' / ' + c.limits.generations}</b>
        </section>
        <p className="fine">{server ? 'Counts include attempted operations since server startup. Refreshing does not restore this allowance.' : 'Published fixes stay in this browser across reloads. Reset the demo to clear the index.'}</p>
        {c.stopped && <p className="caution">This service session stopped after an error. Check configuration and available quota.</p>}
        <div className="modal-actions">
          <a href="#handoff/lookup" className="secondary" onClick={() => setShow(false)}>Test a new session</a>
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
  const { connection: c, run, busy, error, published, practice } = useAssistant()
  const [confirm, setConfirm] = useState(false)
  const [failure, setFailure] = useState('')
  const approved = memoryStatus(memory) === 'active' ? approvedVersion(memory) : undefined
  const record = approved && receipt(approved)
  const [proof, setProof] = useState<{ record: string; digest: string }>()
  useEffect(() => {
    if (!server || !record) return
    let current = true
    void fingerprint(record).then(digest => { if (current) setProof({ record, digest }) })
      .catch(() => { if (current) setFailure('Could not check the publication status.') })
    return () => { current = false }
  }, [record])
  if (!c || !approved || !record) return null
  const target = c.meko ? 'Meko' : 'local index'
  const key = server ? (proof?.record === record ? proof.digest : undefined) : record
  if (key && published.has(key)) {
    const preset = practice?.version === memory.id && practice.reviewedAt === memory.reviewedAt ? 'practice'
      : memory.articleId === lessonId(boardExample.lesson) ? 'board'
      : memory.articleId === 'slack-channel-access' ? 'slack' : memory.articleId === 'export-large-project' ? 'export' : 'lookup'
    return <div className="published-links">
      <small className="published row"><CircleCheck size={15}/>Published to {target}</small>
      <a href={'#handoff/' + preset} className="text-button">Test a new session<ArrowRight size={14}/></a>
    </div>
  }
  const disabled = c.stopped || !!error || !!(c.limits && c.used.writes >= c.limits.writes)
  const send = async () => {
    const value = await run({ action: 'publish', approved })
    setFailure(value.error || '')
    setConfirm(false)
  }
  return <div className="publish-control">
    <button className="text-button" disabled={disabled || busy || !key} onClick={() => setConfirm(true)}>
      <CloudUpload size={16}/>{disabled ? 'Publishing unavailable' : 'Publish to ' + target}
    </button>
    {failure && <p className="caution" role="alert">{failure}</p>}
    {confirm && <Dialog title={'Publish to ' + target + '?'} close={() => { if (!busy) setConfirm(false) }}>
      <p>{c.meko ? 'This uses one Meko memory write. The record can persist in the configured datapack.' : server ? 'This saves a test record until the local server stops.' : 'This saves the reviewed record in this browser until you reset the demo.'}</p>
      <p className="review-preview" lang={approved.language}>{approved.fix}</p>
      {approved.translations && <details className="publish-translations">
        <summary>Included translations · {Object.keys(approved.translations).map(lang => languageNames[lang as Memory['language']]).join(' · ')}</summary>
        {Object.entries(approved.translations).map(([lang, text]) =>
          <p className="review-preview" key={lang} lang={lang}>{text}</p>)}
      </details>}
      {approved.lesson && <div className="review-preview"><b>{approved.lesson.title}</b>
        <div>Requires {approved.lesson.conditions.join(' + ')}</div>
        {!!approved.lesson.exclusions.length && <div>Excludes {approved.lesson.exclusions.join(', ')}</div>}
      </div>}
      <small>The record includes the issue, agent, source #{approved.sourceId}, version, language and review dates. It excludes messages and review notes.</small>
      <p className="fine">Later corrections stop this version from matching. They do not delete an external record.</p>
      <div className="modal-actions">
        <button className="secondary" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
        <button className="primary" disabled={busy} onClick={send}><CloudUpload size={16}/>{busy ? 'Publishing…' : 'Publish fix'}</button>
      </div>
    </Dialog>}
  </div>
}

export function DraftCheck({ ticket, memory, evidence, onResult, lookupOnly }: {
  ticket: Ticket; memory?: Memory; evidence: string; lookupOnly?: boolean; onResult: (result: DraftResult) => void
}) {
  const { connection: c, run, busy, error } = useAssistant()
  const [confirm, setConfirm] = useState(false)
  const [failure, setFailure] = useState('')
  if (!c) return null
  const restore = !!c.limits && c.used.searches >= c.limits.searches
  const disabled = c.stopped || !!error
  const generate = c.model && !lookupOnly
  async function check() {
    setConfirm(false)
    try {
      const input = draftAction(ticket, memory)
      const value = await run(restore ? { ...input, action: 'restore' }
        : lookupOnly ? { action: 'recall', ticket: input.ticket } : input)
      if (value.result?.action === 'draft') onResult(value.result)
      setFailure(value.result?.action === 'miss' ? {
        translation: 'No approved translation. Ask a specialist to review the reply.',
        ambiguous: 'Multiple fixes matched. Ask a specialist to review the issue.',
        missing: 'No published fix matched. A specialist can teach the team below.',
        unverified: 'No returned fix passed the current approval and scope checks.',
      }[value.result.reason] : value.error || '')
    } catch { setFailure('The fix has changed. Review the new version first.') }
  }
  return <>
    <div className="check-draft row between">
      <button className="text-button" disabled={busy || disabled} onClick={() => !restore && (c.meko || generate) ? setConfirm(true) : void check()}>
        {generate ? <Sparkles size={15}/> : <Search size={15}/>}
        {busy ? 'Checking…' : disabled ? 'Check unavailable' : restore ? 'Restore checked draft' : lookupOnly ? 'Check published fixes' : generate ? 'Check context & draft' : 'Check context'}
      </button>
      {disabled && <small>See connections</small>}
    </div>
    {failure && <p role="alert" className="caution">{failure}</p>}
    {confirm && <Dialog title="Check ticket context?" close={() => setConfirm(false)}>
      <p>{c.meko ? 'Up to one Meko search will use this subject and message.' : 'Search stays in the local index.'}
        {generate && ' If no verified fix is found, the model receives the ticket and the approved steps below for one draft.'}</p>
      <p className="review-preview"><b>{ticket.subject}</b>{'\n'}{ticket.message}</p>
      {generate && <p className="review-preview">{evidence}</p>}
      <small>Use fictional content. No notes, account details or raw search results are included automatically.</small>
      <div className="modal-actions"><button className="secondary" onClick={() => setConfirm(false)}>Cancel</button>
        <button className="primary" disabled={busy} onClick={check}><Check size={16}/>Confirm check</button></div>
    </Dialog>}
  </>
}

export function DraftEvidence({ result, model, meko, edited }: { result: Omit<DraftResult, 'fix'>; model: boolean; meko: boolean; edited: boolean }) {
  const verified = result.source === 'verified'
  const source = meko ? 'Meko' : 'Local index'
  const { usage, modelMs, counts } = result
  const label = result.searchSkipped ? 'No published fixes · Search skipped'
    : source + (verified ? ' · Verified #' + result.sourceId : ' · No verified match')
  const generation = result.generated
    ? ['Model draft', modelMs !== undefined && duration(modelMs), usage
        ? `${usage.totalTokens} tokens (${usage.inputTokens} in / ${usage.outputTokens} out)`
        : 'Token usage unavailable'].filter(Boolean).join(' · ')
    : result.independent ? 'Retrieved from ' + result.sourceAgent + ' · No answer supplied'
      : verified && model ? 'Skipped model call' : result.source === 'guide' ? 'Guide response' : 'Reviewed workspace fix'
  return <details className={'draft-evidence' + (verified ? ' verified' : '')}>
    <summary className="row">
      {verified ? <CircleCheck size={15}/> : <Search size={15}/>}
      <b>{label}{edited && ' · Edited'}</b><ChevronDown size={15}/>
    </summary>
    {!result.searchSkipped && <small>{counts.memory} memory · {counts.knowledge} knowledge · {counts.conversations} conversations · {duration(result.searchMs)}</small>}
    <small>{generation}{result.unchanged && ' · Unchanged'}</small>
    {usage?.reasoningTokens !== undefined && <small>Output includes {usage.reasoningTokens} reasoning tokens.</small>}
  </details>
}
