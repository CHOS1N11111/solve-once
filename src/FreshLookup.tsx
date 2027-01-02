import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, CircleAlert, CircleCheck, FileCheck2, Search, ShieldCheck } from 'lucide-react'
import { useAssistant } from './Assistant.tsx'
import type { DraftResult, Miss, Question } from './assist.ts'
import type { Practice } from './practice.ts'
import { boardExample } from './learning.ts'
import { languageNames, type Language } from './languages.ts'
import { Bot, Dialog, duration, Handoff } from './ui.tsx'
import './freshLookup.css'

const examples: Record<string, { label: string; subject: string; message: string }> = {
  lookup: { label: 'Blank request', subject: '', message: '' },
  board: { label: 'Board freeze', subject: 'Board hangs after pinning a lane', message: boardExample.repeat },
  slack: {
    label: 'Slack notifications', subject: 'Slack alerts stopped in our private channel',
    message: 'Our private Slack channel no longer receives task notifications. The integration still looks connected. How can we restore delivery?',
  },
  export: {
    label: 'CSV export', subject: 'CSV export stuck at 99%',
    message: 'My project export never finishes. How can I download all the tasks?',
  },
  offline: {
    label: 'Offline counterexample', subject: 'Board freezes when pinning a lane offline',
    message: boardExample.repeat + ' I am working offline.',
  },
}

const translated: Record<string, Record<'zh' | 'es', { subject: string; message: string }>> = {
  slack: {
    zh: { subject: 'Slack \u901a\u77e5\u505c\u4e86', message: '\u9891\u9053\u6539\u6210\u79c1\u5bc6\u540e\uff0cSlack \u5c31\u6536\u4e0d\u5230\u4efb\u52a1\u63d0\u9192\u4e86\u3002\u5982\u4f55\u6062\u590d\uff1f' },
    es: { subject: 'No llegan las notificaciones de Slack', message: 'El canal ahora es privado y ya no recibimos avisos de las tareas. \u00bfC\u00f3mo los recuperamos?' },
  },
  export: {
    zh: { subject: 'CSV \u5bfc\u51fa\u5361\u5728 99%', message: '\u6574\u4e2a\u9879\u76ee\u5bfc\u51fa\u65f6\u65e0\u6cd5\u5b8c\u6210\uff0c\u600e\u4e48\u4e0b\u8f7d\u6240\u6709\u4efb\u52a1\uff1f' },
    es: { subject: 'Error al exportar CSV', message: 'La exportaci\u00f3n se detiene al 99%. \u00bfC\u00f3mo puedo descargar todas las tareas?' },
  },
}

const misses: Record<Miss['reason'], { title: string; detail: string }> = {
  missing: { title: 'No published match', detail: 'Ask a specialist to review this request.' },
  unverified: { title: 'No approved match', detail: 'Check the scope and approval of the returned fixes.' },
  ambiguous: { title: 'Multiple matches', detail: 'Ask a reviewer to choose the right fix.' },
  translation: { title: 'Translation needed', detail: 'Approve a reply in the requested language.' },
}

function expiry(value?: number) {
  return value === undefined ? 'Unavailable' : new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export function FreshLookup({ preset, request }: { preset: string; request?: Practice['request'] }) {
  const { connection, busy: sessionBusy, error: sessionError, run, published } = useAssistant()
  const initial = request ?? examples[preset] ?? examples.lookup
  const [subject, setSubject] = useState(initial.subject)
  const [message, setMessage] = useState(initial.message)
  const [agent, setAgent] = useState<Question['agent']>(request?.agent ?? 'Iris')
  const [selected, setSelected] = useState(examples[preset] ? preset : 'lookup')
  const [language, setLanguage] = useState<Language>('en')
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
  const availability = sessionError || (!connection ? 'Checking connection' : connection.stopped
    ? 'Session stopped' : exhausted ? 'Search limit reached' : '')

  function clearResult() {
    inputVersion.current++
    setOutcome(undefined)
    setFailure('')
    setConfirm(false)
  }

  function choose(name: string, lang: Language = 'en') {
    const example = lang === 'en' ? examples[name] ?? examples.lookup : translated[name][lang]
    clearResult()
    setSubject(example.subject)
    setMessage(example.message)
    setSelected(name)
    setLanguage(lang)
  }

  // The route remounts on preset changes. An index edit also invalidates in-flight results.
  useEffect(() => {
    inputVersion.current++
    setOutcome(undefined)
    setConfirm(false)
    return () => { inputVersion.current++ }
  }, [published, sessionError])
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
  const remaining = connection?.limits && connection.limits.searches - connection.used.searches

  return <main className="page fresh-lookup"><div className="page-inner fl-inner">
    <nav className="fl-nav" aria-label="Lookup navigation">
      <a href="#handoff" className="text-button"><ArrowLeft size={15}/>Back to handoff</a>
    </nav>
    <header className="page-intro fl-intro">
      <h1>Find an approved answer</h1>
    </header>

    <div className="fl-grid">
      <section className="fl-compose" aria-labelledby="fl-request-title">
        <div className="fl-section-heading"><h2 id="fl-request-title">New request</h2></div>
        <div className="fl-examples" aria-label="Example requests">
          {['board', 'slack', 'export', 'offline'].map(name => <button key={name} disabled={busy} aria-pressed={selected === name} onClick={() => choose(name)}>{examples[name].label}</button>)}
          {translated[selected] && <select className="fl-language" aria-label="Example language" disabled={busy} value={language}
            onChange={event => choose(selected, event.target.value as Language)}>
            {(['en', 'zh', 'es'] as const).map(lang => <option value={lang} key={lang}>{languageNames[lang]}</option>)}
          </select>}
        </div>
        <form onSubmit={submit}>
          <fieldset disabled={busy}>
            <legend className="fl-sr-only">Request details</legend>
            <label className="fl-label" htmlFor="fl-subject">Subject</label>
            <input id="fl-subject" value={subject} required maxLength={100} placeholder="What went wrong?"
              onChange={event => { clearResult(); setSelected('custom'); setSubject(event.target.value) }}/>
            <label className="fl-label" htmlFor="fl-message">Customer message</label>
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
          </button>
            {unavailable ? <span className="caution" role="status">{availability}</span>
              : remaining !== undefined && <span>{remaining} {remaining === 1 ? 'search' : 'searches'} left</span>}
          </div>
        </form>
      </section>

      <aside className="fl-right">
        <section className={'fl-result' + (verified ? ' fl-verified' : '')} aria-labelledby="fl-result-title" aria-live="polite" aria-busy={pending}>
          <div className="fl-section-heading"><h2 id="fl-result-title">Lookup result</h2>
            {verified && <span className="status good"><ShieldCheck size={12}/>Verified</span>}</div>
          {pending ? <div className="fl-empty"><span className="fl-search-icon"><Search size={24}/></span><h3>Checking shared memory</h3></div>
            : failure ? <div className="fl-review" role="alert"><CircleAlert size={23}/><h3>Review required</h3><p>{failure}</p><a href="#memory" className="text-button">Review shared memory<ArrowRight size={14}/></a></div>
            : verified ? <>
              {verified.sourceAgent && <Handoff from={verified.sourceAgent} to={agent}/>}
              <div className="fl-provenance">
                <div><small>Source ticket</small><strong>#{verified.sourceId}</strong></div>
                <div><small>Approved version</small><strong>{verified.versionId ?? 'Unavailable'}</strong></div>
                <div><small>Valid until</small><strong>{expiry(verified.verifiedUntil)}</strong></div>
              </div>
              <div className="fl-answer"><span><FileCheck2 size={15}/>
                {verified.sourceLanguage && verified.sourceLanguage !== verified.language
                  ? '' + languageNames[verified.sourceLanguage] + ' → ' + languageNames[verified.language]
                  : languageNames[verified.language]}</span><p lang={verified.language}>{verified.fix}</p></div>
            </> : miss ? <div className="fl-review"><CircleAlert size={23}/><h3>{miss.title}</h3><p>{miss.detail}</p><a href="#memory" className="text-button">Review memory<ArrowRight size={14}/></a></div>
            : <div className="fl-empty"><span className="fl-search-icon"><Search size={24}/></span><h3>Search as {agent}</h3><p>Find a reviewed answer for this request.</p></div>}
          {outcome && !pending && !(outcome.action === 'miss' && outcome.reason === 'ambiguous' && !outcome.counts.memory) &&
          <div className="fl-observations" aria-label="Search observations">
            <span>{connection?.meko ? 'Meko' : 'Local index'}</span>
            <span>{outcome.counts.memory} {outcome.counts.memory === 1 ? 'candidate' : 'candidates'}</span>
            {verified && <span>No model call</span>}<span>{duration(outcome.searchMs)}</span>
          </div>}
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
