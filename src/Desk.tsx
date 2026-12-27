import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, ChevronDown, ChevronLeft, ChevronRight, Check,
  CircleCheck, CircleDashed, Clock3, Copy, FileText, History, Layers3, ListFilter, Mail, PanelRight,
  Pencil, Plus, Search, ShieldCheck, Sparkles, Tag, X, CornerUpRight, ClipboardCheck, UserRound, Languages, ShieldAlert,
} from 'lucide-react'
import { tickets, type Ticket } from './data.ts'
import { escalate, investigate, localized, memoryStatus, resolveTicket, ticketDecision, type Decision } from './workspace.ts'
import { greeting, languageNames } from './languages.ts'
import type { Actions } from './main.tsx'
import { age, Avatar, Bot, Dialog, Handoff, Priority } from './ui.tsx'
import { DraftCheck, DraftEvidence, PublishFix, useAssistant } from './Assistant.tsx'
import { draftAction, type DraftResult } from './assist.ts'
import { lessonMatches, type Lesson } from './learning.ts'
import { TeachFix } from './TeachFix.tsx'
import type { Proposal } from './suggestion.ts'
import { FixPreview, RelatedTickets } from './FixPreview.tsx'
import { preparePractice } from './practice.ts'
import { reuseOpportunities } from './opportunities.ts'

type ReviewSettings = { lifetimeDays: number; shareDefault: boolean }
type DeskProps = Actions & ReviewSettings & { ticket: Ticket; create: () => void }
type TicketProps = Actions & ReviewSettings & { ticket: Ticket; decision: Decision; matches: Ticket[] }
type Filter = 'All tickets' | 'High priority' | 'Needs specialist' | 'Memory matches'

export function Desk({ state, update, openTicket, ticket, create, lifetimeDays, shareDefault }: DeskProps) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('All tickets')
  const [showFilters, setShowFilters] = useState(false)
  const [panel, setPanel] = useState<'ticket' | 'list' | 'context'>('ticket')
  const search = useRef<HTMLInputElement>(null)
  const selectedRow = useRef<HTMLButtonElement>(null)
  const all = [...state.extra, ...tickets]
  const resolved = Boolean(state.resolved[ticket.id])
  const [closed, setClosed] = useState(resolved)
  const decision = ticketDecision(state, ticket)
  const count = Object.keys(state.resolved).length
  const opportunities = useMemo(() => reuseOpportunities(state), [state])
  const eligible = useMemo(() => new Set([...opportunities.values()].flat().map(t => t.id)), [opportunities])
  const sourceId = state.resolved[ticket.id]?.createdId ?? decision.memory?.id
  const matches = (opportunities.get(sourceId ?? '') ?? []).filter(t => t.id !== ticket.id)
  const props = { state, update, openTicket: select, ticket, decision, lifetimeDays, shareDefault, matches }

  useEffect(() => {
    setClosed(resolved)
    setPanel('ticket')
  }, [ticket.id, resolved])
  useEffect(() => {
    selectedRow.current?.scrollIntoView({ block: 'nearest' })
  }, [ticket.id, closed])
  useEffect(() => {
    function handle(e: KeyboardEvent) {
      if (e.key === '/' && !document.querySelector('dialog[open]') && !/INPUT|TEXTAREA/.test((e.target as HTMLElement).tagName)) {
        e.preventDefault()
        setPanel('list')
        requestAnimationFrame(() => search.current?.focus())
      }
    }
    document.addEventListener('keydown', handle)
    return () => document.removeEventListener('keydown', handle)
  }, [])

  function select(id: string) {
    setPanel('ticket')
    if (Boolean(state.resolved[id]) !== closed || !visible.some(t => t.id === id)) {
      setFilter('All tickets')
      setQuery('')
      setClosed(Boolean(state.resolved[id]))
    }
    openTicket(id)
  }

  const visible = all.filter(t => {
    if (Boolean(state.resolved[t.id]) !== closed) return false
    if (filter === 'High priority' && t.priority !== 'High') return false
    if (filter === 'Needs specialist' && !state.escalations[t.id]) return false
    if (filter === 'Memory matches' && !(closed ? state.resolved[t.id]?.reused : eligible.has(t.id))) return false
    return [t.subject, t.name, t.company, t.category, '#' + t.id, t.message, t.agent]
      .some(value => value.toLowerCase().includes(query.trim().toLowerCase()))
  })
  const index = visible.findIndex(t => t.id === ticket.id)
  const filters: Filter[] = ['All tickets', 'High priority', 'Needs specialist', 'Memory matches']

  return <main className={'desk panel-' + panel}>
    <aside className="queue" aria-label="Tickets">
      <div className="queue-head">
        <div className="row between"><h1>Tickets</h1>
          <button className="primary new" aria-label="New ticket" title="New ticket" onClick={create}><Plus size={18} strokeWidth={2.3}/></button>
        </div>
        <div className="row search-row">
          <div className="search"><Search size={16}/>
            <input type="search" aria-label="Search tickets" placeholder="Search tickets" ref={search} value={query} onChange={e => setQuery(e.target.value)}/>
            {!query && <kbd>/</kbd>}
          </div>
          <button className={'icon filter ' + (filter !== 'All tickets' ? 'selected' : '')} title="Filter tickets"
            aria-label="Filter tickets" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}><ListFilter size={18}/></button>
          {showFilters && <>
            <button aria-label="Close filters" className="dismiss" onClick={() => setShowFilters(false)}/>
            <div className="popover" onKeyDown={e => { if (e.key === 'Escape') setShowFilters(false) }}>
              {filters.map(f => <button key={f} className="row between" onClick={() => {
                setFilter(f)
                setShowFilters(false)
              }}>{f}{f === 'Memory matches' && !closed && <span>{eligible.size}</span>}{filter === f && <Check size={16}/>}</button>)}
            </div>
          </>}
        </div>
        {filter !== 'All tickets' && <button className="chip" onClick={() => setFilter('All tickets')}>{filter}<X size={12}/></button>}
        <div className="tabs row">
          <button aria-pressed={!closed} onClick={() => setClosed(false)}>Open <span>{all.length - count}</span></button>
          <button aria-pressed={closed} onClick={() => setClosed(true)}>Resolved <span>{count}</span></button>
        </div>
      </div>
      <div className="queue-list">
        {visible.map(t => <button key={t.id} ref={t.id === ticket.id ? selectedRow : null}
          aria-current={t.id === ticket.id ? 'true' : undefined} className="ticket-row" onClick={() => select(t.id)}>
          <Avatar ticket={t}/>
          <span className="row-info">
            <span className="row between"><b>{t.name}</b><small>{age(t.age)}</small></span>
            <span className="subject">{t.subject}</span>
            <span className="row meta"><Priority ticket={t}/><span>#{t.id}</span><i/>{
              state.escalations[t.id] && !closed ? <span className="warning">Escalated</span> : t.category}</span>
          </span>
        </button>)}
        {!visible.length && <div className="empty"><Search size={24}/><b>No tickets here</b>
          {(query || filter !== 'All tickets') && <button className="text-button" onClick={() => {
            setFilter('All tickets')
            setQuery('')
          }}>Clear filters</button>}</div>}
      </div>
    </aside>
    <article className="ticket-detail" key={ticket.id}>
      <div className="case-toolbar row between">
        <div className="row crumb">
          <button className="mobile-back icon" aria-label="Back to tickets" onClick={() => setPanel('list')}><ArrowLeft size={18}/></button>
          Ticket <span>#{ticket.id}</span><CopyTicket id={ticket.id}/>
        </div>
        <div className="row pager">
          {index >= 0 && <small>{index + 1} of {visible.length}</small>}
          <button className="icon" aria-label="Previous ticket" disabled={index <= 0} onClick={() => select(visible[index - 1].id)}><ChevronLeft size={18}/></button>
          <button className="icon" aria-label="Next ticket" disabled={index < 0 || index === visible.length - 1} onClick={() => select(visible[index + 1].id)}><ChevronRight size={18}/></button>
          <button className="open-context icon" aria-label="Show agent context" onClick={() => setPanel('context')}><PanelRight size={18}/></button>
        </div>
      </div>
      <div className="case-inner">
        <h1>{ticket.subject}</h1>
        <div className="case-labels row">
          {resolved ? <span className="status good"><CircleCheck size={14}/>Resolved</span> :
            <span className="status pending"><Clock3 size={13}/>{state.escalations[ticket.id] ? 'Escalated' : 'Needs review'}</span>}
          <span className="divider"/><Priority ticket={ticket} full/>
          <span className="row"><Tag size={14}/>{ticket.category}</span>
          {decision.language !== 'en' && <span className="row"><Languages size={15}/>{languageNames[decision.language]}</span>}
        </div>
        <section className="customer">
          <div className="row">
            <Avatar ticket={ticket}/>
            <div><strong>{ticket.name}</strong><small>{ticket.company}</small></div>
            <span className="message-age row"><Mail size={14}/>{ticket.age === 0 ? 'Just now' : age(ticket.age) + ' ago'}</span>
          </div>
          <p>{ticket.message}</p>
        </section>
        <Draft {...props} key={[ticket.id, decision.memory?.id, decision.memory?.reviewedAt, decision.reason, resolved].join('-')}/>
      </div>
    </article>
    <aside className="context" key={'context-' + ticket.id} aria-label="Agent context">
      <div className="row between"><h2 className="row"><Layers3 size={19}/>Agent context</h2>
        <button className="icon close-context" aria-label="Close agent context" onClick={() => setPanel('ticket')}><X size={18}/></button>
      </div>
      <Context {...props}/>
    </aside>
  </main>
}

function CopyTicket({ id }: { id: string }) {
  const [copied, setCopied] = useState(false)
  return <button className="icon" aria-label="Copy ticket link" title="Copy ticket link" onClick={async () => {
    const url = new URL('#inbox/' + id, location.href).href
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { window.prompt('Copy ticket link', url) }
  }}>{copied ? <Check size={14}/> : <Copy size={14}/>}</button>
}

const holds = {
  expired: ['Expired', 'This fix has expired. Revalidate it or write a replacement.'],
  incorrect: ['Incorrect', 'A reviewer flagged this fix as incorrect. It is excluded from suggestions.'],
  conflict: ['Conflict', 'Two fixes disagree. Compare them in Memory or send a private reply.'],
  retired: ['Retired', 'The previous fix was retired. Write a replacement before resolving.'],
  translation: ['Translation needed', 'This revision has no approved translation for the customer. Review the original or send a private reply.'],
  ambiguous: ['Multiple issues', 'Several issues matched. Ask a specialist to review the ticket.'],
}

function Draft({ state, update, openTicket, ticket, decision, lifetimeDays, shareDefault, matches }: TicketProps) {
  const { article, memory, fix, blocked, language, review } = decision
  const { connection, busy, run, setPractice } = useAssistant()
  const practiceQuestion = useRef('')
  const [lesson, setLesson] = useState<Lesson>()
  const [examples, setExamples] = useState<Proposal['examples']>()
  const [checked, setChecked] = useState<DraftResult>()
  const [body, setBody] = useState(fix)
  const [steps, setSteps] = useState(fix)
  const [beforeEdit, setBeforeEdit] = useState(fix)
  const [editing, setEditing] = useState(!fix)
  const [reason, setReason] = useState('')
  const [showEscalate, setShowEscalate] = useState(false)
  const [choice, setChoice] = useState<boolean>()
  const [error, setError] = useState('')
  const done = state.resolved[ticket.id]
  const trace = done?.check ?? (checked && {
    ...checked, model: !!connection?.model, meko: !!connection?.meko, edited: body.trim() !== checked.fix,
  })
  const note = state.escalations[ticket.id]
  const conflict = decision.reason === 'conflict'
  const unknown = !article && !decision.reason && !checked
  const tailored = Boolean(checked?.generated && fix && body.trim() !== fix)
  const changing = Boolean(article && !checked?.independent && !conflict && decision.reason !== 'translation' && (!memory || body.trim() !== fix))
  const share = Boolean(lesson) || (changing && (choice ?? (tailored && memory ? false : shareDefault)))
  const separateSteps = tailored && share
  const incompleteSteps = separateSteps && (!steps.trim() || Boolean(memory && steps.trim() === fix))
  const next = done && (matches.find(t => ticket.agent !== t.agent) ?? matches[0])
  const approved = done?.createdId ? state.memories.find(m => m.id === done.createdId) : undefined
  const status = approved && memoryStatus(approved)
  async function approve() {
    const current = investigate(ticket, state.memories)
    if (current.memory?.id !== memory?.id || current.memory?.reviewedAt !== memory?.reviewedAt ||
        current.reason !== decision.reason || current.fix !== fix) {
      setError('The source changed. Reopen this ticket to review the current fix.')
      return
    }
    try {
      if (checked?.source === 'verified' || checked?.searchSkipped) {
        const { result } = await run({ ...draftAction(ticket, memory), action: 'restore' })
        if (result?.action !== 'draft' || result.source !== checked.source || result.fix !== checked.fix ||
            result.searchSkipped !== checked.searchSkipped ||
            result.sourceId !== checked.sourceId || result.versionId !== checked.versionId ||
            result.verifiedUntil !== checked.verifiedUntil) {
          setChecked(undefined)
          setBody(fix)
          setEditing(!fix)
          setError('This check is no longer current. Review the available evidence again before approving.')
          return
        }
      }
      const revised = resolveTicket(state, ticket, body, share, {
        lifetimeDays, lesson, reusableFix: separateSteps ? steps : undefined,
      })
      if (checked && trace) {
        const { fix: _draftText, ...metadata } = checked
        const reply = revised.resolved[ticket.id]
        reply.check = { ...metadata, model: trace.model, meko: trace.meko, edited: trace.edited }
        if (checked.independent) reply.reused = !trace.edited
      }
      const saved = await update(revised, !share ? 'Ticket resolved' : memory ? 'Both versions held for review' : 'Resolved and saved to memory')
      if (saved && lesson) {
        const candidate = practiceQuestion.current || examples?.similar
        setPractice(candidate && candidate.trim() !== ticket.message.trim()
          ? preparePractice(candidate, revised.memories[0], revised.memories) : undefined)
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save this review.')
    }
  }

  return <>
    {note && <div className="human-note"><b>Specialist review</b><p>{note}</p></div>}
    <section className={'draft ' + (done ? 'done' : '')}>
      <div className="row draft-head">
        {done ? <CircleCheck size={20}/> : <Sparkles size={19}/>}
        <h2>{done ? 'Approved reply' : checked?.independent ? 'Published reply' : note || !fix ? 'Specialist reply' : 'Suggested reply'}</h2>
        <span className="agent row"><Bot name={ticket.agent} size={19}/>{ticket.agent}</span>
        {!done && !editing && <button disabled={busy} className="edit text-button" onClick={() => {
          setBeforeEdit(body)
          setEditing(true)
        }}><Pencil size={14}/>Edit</button>}
      </div>
      <div className="draft-inner">
        {!done && !fix && !checked && !lesson && <div className="caution">
          {decision.reason ? holds[decision.reason][1] : 'No guide matched. Check published fixes or write a private reply.'}
          {review && <a className="text-button review-link" href={'#memory/' + review.id}>Review memory <ArrowUpRight size={14}/></a>}
        </div>}
        <p lang={language}>{greeting(ticket.name.split(' ')[0], language)}</p>
        {editing && !done ? <textarea disabled={busy} aria-label="Resolution text" placeholder="Write the steps that solve this issue…" rows={5}
          lang={language} value={body} onChange={e => { setBody(e.target.value); setError('') }} maxLength={2000}/> : <p lang={language}>{done?.fix ?? body}</p>}
        {memory ? <button className="reference row" onClick={() => openTicket(memory.sourceId)}>
          <Layers3 size={14}/>{body.trim() === localized(memory, language) ? 'Reused fix' : 'Based on fix'} from #{memory.sourceId}
          {memory.language !== language && ' · ' + languageNames[memory.language] + ' → ' + languageNames[language]}<ArrowUpRight size={13}/>
        </button> : article && !trace?.independent && <span className="reference row"><BookOpen size={14}/>{article.category === 'Specialist' || blocked || done?.heldFor || done?.escalated ? 'Specialist review' : 'Orbit help center'}</span>}
        {trace && <DraftEvidence result={trace} model={trace.model} meko={trace.meko} edited={trace.edited}/>}
        {!done && !editing && checked?.generated && fix !== checked.fix &&
          <button className="text-button draft-switch" onClick={() => {
            setBody(body === fix ? checked.fix : fix)
            setError('')
          }}>{body === fix ? 'Use model draft' : memory ? 'Use reviewed fix' : 'Use guide text'}</button>}
        {!done && !checked && !blocked && ((!editing && fix) || (unknown && !lesson && !body.trim())) &&
          <DraftCheck ticket={ticket} memory={memory} evidence={fix} lookupOnly={unknown}
            onResult={result => { setChecked(result); setBody(result.fix); setEditing(false); setError('') }}/>}
        {!done && unknown && <TeachFix ticket={ticket} draft={body} disabled={busy} lesson={lesson} onChange={(value, example, probes) => {
          setLesson(value)
          if (!value || probes || example) {
            practiceQuestion.current = ''
            setExamples(probes)
          }
          if (example) setBody(example)
          setError('')
        }}/>}
        {!done && lesson && <FixPreview ticket={ticket} state={state} draft={body} lesson={lesson} examples={examples}
          onQuestion={value => { practiceQuestion.current = value }}/>}
        {!done && checked?.independent && <small className="private-reuse">This approval records the reply only. The published fix stays unchanged.</small>}
        {!done && changing && <label className="row checkbox"><input type="checkbox" checked={share} onChange={e => { setChoice(e.target.checked); setError('') }}/>
          {memory ? 'Submit a revision for comparison' : tailored ? 'Save reusable steps to shared memory' : 'Save this fix to shared memory'}{connection?.meko && ' (local)'}</label>}
        {!done && separateSteps && <div className="shared-steps">
          <label>Reusable steps
            <textarea value={steps} lang={language} rows={3} maxLength={2000} disabled={busy}
              onChange={event => { setSteps(event.target.value); setError('') }}/>
          </label>
          <small>{memory && steps.trim() === fix
            ? 'Edit the reviewed steps to propose a change, or uncheck the revision option to keep them.'
            : 'Only these steps go into memory. Keep customer details in the reply above.'}</small>
        </div>}
        {!done && tailored && !share && <small className="private-reuse">This reply stays on the ticket. Shared memory will stay unchanged.</small>}
        {!done && share && memory && <p className="review-hint">This changes the approved fix. Both versions will pause until a reviewer chooses one.</p>}
        {!done && error && <p role="alert" className="caution">{error}</p>}
      </div>
      {!done && <div className="draft-actions row between">
        {editing && (fix || checked) ? <button className="text-button" onClick={() => { setBody(beforeEdit); setEditing(false); setError('') }}>Cancel edit</button> :
          !note ? <button className="secondary" disabled={busy} onClick={() => setShowEscalate(true)}><CornerUpRight size={15}/>Escalate</button> : <span/>}
        <button className="primary" disabled={!body.trim() || incompleteSteps || busy || (lesson && !lessonMatches(lesson, ticket.subject + ' ' + ticket.message))} onClick={approve}>
          <Check size={17}/>Approve &amp; resolve</button>
      </div>}
    </section>
    {done && <div className="after-review row between">
      {approved ? <a className="text-button" href={'#memory/' + approved.id}>
        <ShieldCheck size={16}/>{status === 'active' ? 'Saved to memory' : status === 'conflict' ? 'Compare conflicting fixes' : 'View memory history'}<ArrowUpRight size={14}/>
      </a> : <span className="row"><ShieldCheck size={16}/>{done.reused ? 'Reused approved fix' : 'Resolved privately'}</span>}
      {approved && status === 'active' && <PublishFix memory={approved}/>}
      {next && <button className="text-button" onClick={() => openTicket(next.id)}>Similar ticket #{next.id}<ArrowRight size={15}/></button>}
    </div>}
    {done && approved && done.fix !== approved.fix && <details className="shared-steps">
      <summary>View reusable steps from this review</summary>
      <p lang={approved.language}>{approved.fix}</p>
    </details>}
    {showEscalate && <Dialog title="Escalate to a specialist" close={() => setShowEscalate(false)}>
      <p>The ticket stays open for manual review. A specialist can edit and approve the fix here.</p>
      <label>Review note<textarea rows={4} value={reason} maxLength={500} placeholder="What should the specialist check?" onChange={e => setReason(e.target.value)}/></label>
      <div className="modal-actions"><button className="secondary" onClick={() => setShowEscalate(false)}>Cancel</button>
        <button disabled={!reason.trim()} className="primary" onClick={() => {
          update(escalate(state, ticket, reason), 'Ticket escalated for review')
          setEditing(true)
          setShowEscalate(false)
        }}>Escalate ticket</button></div>
    </Dialog>}
  </>
}

function Context({ state, ticket, openTicket, decision, matches }: TicketProps) {
  const { memory, article, language, reason, review } = decision
  const done = state.resolved[ticket.id]
  const saved = done?.createdId ? state.memories.find(item => item.id === done.createdId) : undefined
  const source = saved ?? review ?? memory
  const status = source && memoryStatus(source)
  const hold = reason ?? (status && status !== 'active' ? status : undefined)
  const originalHold = reason ?? done?.heldFor
  const reused = done ? done.reused : Boolean(memory)
  const translated = memory && memory.language !== language && reused
  const replyOrigin = done?.check?.independent ? 'Retrieved from ' + done.check.sourceAgent + ' on #' + done.check.sourceId
    : done?.check?.generated ? (done.check.edited ? 'Reviewer changed the model draft' : 'Reviewer accepted the model draft')
    : saved?.lesson ? 'A specialist defined a new issue' : memory
    ? reused ? ticket.agent + ' reused the shared fix' : 'A reviewer adapted the shared fix'
    : originalHold ? 'A reviewer supplied a replacement' : article ? ticket.agent + ' reviewed the guide' : 'A reviewer supplied a one-time reply'
  const timeline = [
    [Search, 'Checked workspace', 'Shared fixes and help center'],
    [originalHold ? ShieldAlert : memory ? Layers3 : FileText,
      originalHold ? 'Reuse paused' : memory ? 'Found an approved fix' : saved?.lesson ? 'New issue' : article ? 'Found a guide' : 'No clear match',
      originalHold ? holds[originalHold][0] : memory ? 'Learned by ' + memory.agent + ' on #' + memory.sourceId : article?.category ?? 'A specialist is needed'],
    ...(translated ? [[Languages, 'Approved translation', languageNames[memory.language] + ' → ' + languageNames[language]] as const] : []),
    ...(state.escalations[ticket.id] ? [[UserRound, 'Escalated for review', 'Specialist requested'] as const] : []),
    ...(decision.fix ? [[ClipboardCheck, done?.escalated ? 'Specialist reply' : 'Prepared reply', replyOrigin] as const] : []),
    [done ? CircleCheck : CircleDashed, done ? 'Approved and resolved' : 'Awaiting approval',
      done ? saved ? (saved.fix === done.fix ? 'Shared for review' : 'Reusable steps saved separately')
        : reused ? 'Reused approved fix' : 'Resolved privately' : 'Human review required'],
  ] as const

  return <>
    <section className="source-box">
      <div className="source-title row between"><b>Workspace memory</b>
        <span className={'status ' + (hold ? 'pending' : source ? 'good' : 'muted')}>
          {hold ? holds[hold][0] : saved ? 'Saved' : memory ? <><Check size={13} strokeWidth={2.7}/>Match</> : 'No match'}
        </span>
      </div>
      {memory && !saved && <>
        <Handoff from={memory.agent} to={ticket.agent}/>
        <button className="source-detail" onClick={() => openTicket(memory.sourceId)}>
          <strong>{article?.title}</strong>
          <span className="row">Source ticket #{memory.sourceId}<ArrowUpRight size={14}/></span>
        </button>
      </>}
      {hold ? <p>{done ? 'This version is no longer used in new drafts. The approved reply stays on record.' : holds[hold][1]}</p>
        : saved ? <p>{saved.lesson && <><strong>{saved.lesson.title}</strong><br/></>}{ticket.agent} learned this fix after review. Other agents can now reuse it.</p>
        : !memory && <p>No approved fix was found for this issue.</p>}
      {source && <a className="source-review row between" href={'#memory/' + source.id}>
        <span className="row"><ShieldCheck size={15}/>{hold === 'conflict' ? 'Compare fixes' : hold === 'translation' ? 'Review translations' : 'Review memory'}</span>
        <ArrowUpRight size={14}/>
      </a>}
    </section>
    {done && matches.length > 1 && <RelatedTickets matches={matches} openTicket={openTicket}/>}
    {article && <details className="knowledge">
      <summary className="row"><BookOpen size={17}/><span>{article.category === 'Specialist' ? 'Matching conditions' : 'Knowledge base'}</span><span className="number">1</span><ChevronDown size={15}/></summary>
      <div><b>{article.title}</b><p>{article.excerpt}</p><small>{article.category === 'Specialist' ? 'Specialist review' : 'Orbit help center · ' + article.category}</small></div>
    </details>}
    <section className="trace">
      <h3 className="row"><History size={17}/>Decision trace</h3>
      <ol>{timeline.map(([Icon, title, info], i) =>
        <li key={title} className={i === timeline.length - 1 && !done ? 'current' : ''}>
          <span className="trace-icon"><Icon size={14}/></span>
          <div><b>{title}</b><small>{info}</small></div>
        </li>)}</ol>
    </section>
  </>
}
