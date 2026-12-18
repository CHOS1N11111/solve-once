import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, CircleAlert, CircleCheck, Database, FileCheck2, GitBranch, LockKeyhole, Search, ShieldCheck } from 'lucide-react'
import { useAssistant } from './Assistant.tsx'
import type { DraftResult, Miss, Question } from './assist.ts'
import { boardExample } from './learning.ts'
import { Bot, Dialog, Handoff } from './ui.tsx'
import './freshLookup.css'

const examples: Record<string, { label: string; subject: string; message: string }> = {
  lookup: { label: 'Blank request', subject: '', message: '' },
  board: { label: 'Board freeze', subject: 'Board hangs after pinning a lane', message: boardExample.repeat },
  slack: {
    label: 'Slack notifications', subject: 'Slack alerts stopped in our private channel',
    message: 'Our private Slack channel no longer receives task notifications. The integration still looks connected. How can we restore delivery?',
  },
  offline: {
    label: 'Offline counterexample', subject: 'Board freezes when pinning a lane offline',
    message: boardExample.repeat + ' I am working offline.',
  },
}

const misses: Record<Miss['reason'], { title: string; detail: string }> = {
  missing: { title: 'No published match', detail: 'The search returned no matching saved records. Ask a reviewer to investigate this request.' },
  unverified: { title: 'No approved match', detail: 'Returned records did not match a current approved version. Ask a reviewer to check their scope and validity.' },
  ambiguous: { title: 'Several answers need review', detail: 'This request matches several issues. Ask a reviewer to choose the correct scope.' },
  translation: { title: 'An approved translation is needed', detail: 'The published answer is in another language. Check the workspace for a reviewed translation.' },
}

function milliseconds(value: number) { return (value < 0.1 ? '<0.1' : value.toFixed(1)) + ' ms' }
function expiry(value?: number) {
  return value === undefined ? 'Unavailable' : new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export function FreshLookup({ preset }: { preset: string }) {
  const { connection, busy: sessionBusy, error: sessionError, run, published } = useAssistant()
  const initial = examples[preset] ?? examples.lookup
  const [subject, setSubject] = useState(initial.subject)
  const [message, setMessage] = useState(initial.message)
  const [agent, setAgent] = useState<Question['agent']>('Iris')
  const [selected, setSelected] = useState(examples[preset] ? preset : 'lookup')
  const [outcome, setOutcome] = useState<DraftResult | Miss>()
  const [failure, setFailure] = useState('')
  const [pending, setPending] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const inputVersion = useRef(0)
  const busy = pending || sessionBusy
  const exhausted = !!(connection?.limits && connection.used.searches >= connection.limits.searches)
  const unavailable = !connection || connection.stopped || !!sessionError || exhausted
  const valid = !!subject.trim() && !!message.trim() && !/[\0]/.test(subject + message)
  const disabled = busy || unavailable || !valid
  const availability = sessionError ? 'Unavailable' : !connection ? 'Checking connection' : connection.stopped
    ? 'Session stopped' : exhausted ? 'Search limit reached' : connection.meko ? 'Meko connected' : 'Local index ready'

  function clearResult() {
    inputVersion.current++
    setOutcome(undefined)
    setFailure('')
    setConfirm(false)
  }

  function choose(name: string) {
    const example = examples[name] ?? examples.lookup
    clearResult()
    setSubject(example.subject)
    setMessage(example.message)
    setSelected(name)
  }

  useEffect(() => {
    const example = examples[preset] ?? examples.lookup
    inputVersion.current++
    setSubject(example.subject)
    setMessage(example.message)
    setAgent('Iris')
    setSelected(examples[preset] ? preset : 'lookup')
    setOutcome(undefined)
    setFailure('')
    setConfirm(false)
    return () => { inputVersion.current++ }
  }, [preset])

  // Invalidate an open result when another tab edits the publication index.
  useEffect(() => { setOutcome(undefined) }, [published])
  useEffect(() => {
    if (outcome?.action !== 'draft' || !outcome.verifiedUntil) return
    const expiresAt = outcome.verifiedUntil
    let timer: number
    function check() {
      const remaining = expiresAt - Date.now()
      if (remaining <= 0) {
        setOutcome(undefined)
        setFailure('This approval expired. Ask a specialist to review it before reuse.')
      } else timer = window.setTimeout(check, Math.min(remaining, 86_400_000))
    }
    check()
    return () => window.clearTimeout(timer)
  }, [outcome])

  async function search() {
    if (disabled) return
    const version = inputVersion.current
    const ticket: Question = { id: '800001', subject: subject.trim(), message: message.trim(), agent }
    setConfirm(false)
    setOutcome(undefined)
    setFailure('')
    setPending(true)
    try {
      const response = await run({ action: 'recall', ticket })
      if (version !== inputVersion.current) return
      if (response.error) setFailure(response.error)
      else if (response.result?.action === 'miss') setOutcome(response.result)
      else if (response.result?.action === 'draft' && response.result.source === 'verified'
        && response.result.independent && !response.result.generated) setOutcome(response.result)
      else setFailure('No independently verified answer was returned. Ask a reviewer to check this request.')
    } catch {
      if (version === inputVersion.current) setFailure('The search could not be confirmed. Check the connection before trying again.')
    } finally { setPending(false) }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (disabled) return
    if (connection?.meko) setConfirm(true)
    else void search()
  }

  const verified = outcome?.action === 'draft' ? outcome : undefined
  const miss = outcome?.action === 'miss' ? misses[outcome.reason] : undefined
  const usage = connection?.used
  const used = (key: 'searches' | 'writes' | 'generations') => usage
    ? usage[key] + (connection?.limits ? ' / ' + connection.limits[key] : '') : 'Unavailable'

  return <main className="page fresh-lookup"><div className="page-inner fl-inner">
    <nav className="fl-nav" aria-label="Lookup navigation">
      <a href="#handoff" className="text-button"><ArrowLeft size={15}/>Back to handoff</a>
      <span><LockKeyhole size={12}/>Independent workspace</span>
    </nav>
    <header className="page-intro fl-intro">
      <div className="fl-eyebrow"><GitBranch size={14}/>A fresh agent</div>
      <h1>Find an approved answer</h1>
      <p>Start with a new request. Find a published fix without opening its original inbox.</p>
    </header>

    <div className="fl-grid">
      <section className="fl-compose" aria-labelledby="fl-request-title">
        <div className="fl-section-heading"><span className="fl-step">01</span><h2 id="fl-request-title">New request</h2><span className="fl-id">#800001</span></div>
        <div className="fl-examples" aria-label="Example requests">
          {['board', 'slack', 'offline'].map(name => <button key={name} disabled={busy} aria-pressed={selected === name} onClick={() => choose(name)}>{examples[name].label}</button>)}
        </div>
        <form onSubmit={submit}>
          <fieldset disabled={busy}>
            <legend className="fl-sr-only">Request details</legend>
            <label className="fl-label" htmlFor="fl-subject">Subject<span>{subject.length} / 100</span></label>
            <input id="fl-subject" value={subject} required maxLength={100} placeholder="What went wrong?"
              onChange={event => { clearResult(); setSelected('custom'); setSubject(event.target.value) }}/>
            <label className="fl-label" htmlFor="fl-message">Customer message<span>Use fictional details</span></label>
            <textarea id="fl-message" value={message} required maxLength={1500} rows={5} placeholder="Describe the problem in the customer's own words."
              onChange={event => { clearResult(); setSelected('custom'); setMessage(event.target.value) }}/>
            <div className="fl-agent-heading"><span>Search as</span><button type="button" className="text-button" onClick={() => choose('lookup')}>Clear form</button></div>
            <div className="fl-agents" aria-label="Current agent">
              {(['Iris', 'Theo'] as const).map(name => <button type="button" key={name} aria-pressed={agent === name}
                onClick={() => { clearResult(); setAgent(name) }}><Bot name={name} size={30}/><span>{name}</span><CircleCheck size={15}/></button>)}
            </div>
          </fieldset>
          <div className="fl-submit"><button type="submit" className="primary" disabled={disabled}>
            <Search size={16}/>{busy ? 'Searching...' : connection?.meko ? 'Preview Meko search' : 'Search shared memory'}
          </button><small>1 search. No model call or write.</small></div>
        </form>
        <p className="fl-isolation"><ShieldCheck size={14}/>The search uses this request and agent. No inbox answer is supplied.</p>
      </section>

      <aside className="fl-right">
        <section className={'fl-result' + (verified ? ' fl-verified' : '')} aria-labelledby="fl-result-title" aria-live="polite" aria-busy={pending}>
          <div className="fl-section-heading"><span className="fl-step">02</span><h2 id="fl-result-title">Lookup result</h2>
            {verified && <span className="status good"><ShieldCheck size={12}/>Verified</span>}</div>
          {pending ? <div className="fl-empty"><span className="fl-search-icon"><Search size={24}/></span><h3>Checking shared memory</h3><p>The returned record must match a current approved version.</p></div>
            : failure ? <div className="fl-review" role="alert"><CircleAlert size={23}/><h3>Review required</h3><p>{failure}</p><a href="#memory" className="text-button">Review shared memory<ArrowRight size={14}/></a></div>
            : verified ? <>
              {verified.sourceAgent && <Handoff from={verified.sourceAgent} to={agent}/>}
              <div className="fl-provenance">
                <div><small>Source ticket</small><strong>#{verified.sourceId}</strong></div>
                <div><small>Approved version</small><strong>{verified.versionId ?? 'Unavailable'}</strong></div>
                <div><small>Valid until</small><strong>{expiry(verified.verifiedUntil)}</strong></div>
              </div>
              <div className="fl-answer"><span><FileCheck2 size={15}/>Approved text</span><p lang={verified.language}>{verified.fix}</p></div>
              <p className="fl-proof"><ShieldCheck size={13}/>Retrieved and authorized independently. No model was called.</p>
            </> : miss ? <div className="fl-review"><CircleAlert size={23}/><h3>{miss.title}</h3><p>{miss.detail}</p><strong>No answer was reused.</strong><a href="#memory" className="text-button">Open memory for review<ArrowRight size={14}/></a></div>
            : <div className="fl-empty"><span className="fl-search-icon"><Search size={24}/></span><h3>No search has run</h3><p>Choose an example or write a request, then search as Iris or Theo.</p><span className="fl-empty-note"><LockKeyhole size={12}/>No answer is loaded from your inbox.</span></div>}
          {outcome && !pending && <div className="fl-observations" aria-label="Search observations">
            <span><b>{outcome.counts.memory}</b> memory</span><span><b>{outcome.counts.knowledge}</b> knowledge</span><span><b>{outcome.counts.conversations}</b> conversations</span><span>{milliseconds(outcome.searchMs)}</span>
          </div>}
        </section>

        <section className="fl-connection" aria-label="Connection and session usage">
          <div className="row between"><strong className="row"><Database size={15}/>{connection?.meko ? 'Meko' : 'Local index'}</strong><span className={'fl-availability' + (unavailable ? ' fl-unavailable' : '')}><i/>{availability}</span></div>
          <dl className="fl-usage"><div><dt>Searches</dt><dd>{used('searches')}</dd></div><div><dt>Writes</dt><dd>{used('writes')}</dd></div><div><dt>Model calls</dt><dd>{used('generations')}</dd></div></dl>
          <p>Session totals include other actions. This workspace only searches for approved records.</p>
          {sessionError && <p className="caution" role="alert">{sessionError}</p>}
        </section>
      </aside>
    </div>

    {confirm && <Dialog title="Search Meko for this request?" close={() => { if (!busy) setConfirm(false) }}>
      <p>This sends the subject and message below to Meko for one search. It makes no model call and writes no memory.</p>
      <p className="review-preview"><b>{subject.trim()}</b>{'\n'}{message.trim()}</p>
      <p className="fine">Search as {agent}. Use fictional content and confirm only within your approved free search allowance.</p>
      <div className="modal-actions"><button className="secondary" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
        <button className="primary" disabled={disabled} onClick={() => void search()}><Search size={15}/>Confirm one Meko search</button></div>
    </Dialog>}
  </div></main>
}
