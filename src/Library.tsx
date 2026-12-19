import { useMemo, useState } from 'react'
import { Archive, ArrowUpRight, CalendarClock, Check, ChevronRight, Languages, Pencil, Search, ShieldAlert } from 'lucide-react'
import type { Actions } from './main.tsx'
import { articles, type Ticket } from './data.ts'
import { languageNames, type Language } from './languages.ts'
import {
  approveTranslation, archiveMemory, expireMemory, languages, localized, markIncorrect, memoryStatus,
  rejectConflict, resolveConflict, reuseCount, reviseExclusions, reviseMemory, type Memory, type Workspace,
} from './workspace.ts'
import { Bot, Dialog } from './ui.tsx'
import { PublishFix } from './Assistant.tsx'
import { FixPreview, RelatedTickets } from './FixPreview.tsx'
import { reuseOpportunities } from './opportunities.ts'
import './memory.css'

type LibraryProps = Actions & { lifetimeDays: number; memoryId?: string }
type ReviewProps = LibraryProps & {
  memory: Memory
  matches: Ticket[]
  close: () => void
  finish: (next: Workspace, message: string, tab: Tab) => Promise<void>
}
const tabs = ['Active', 'Needs review', 'History'] as const
type Tab = typeof tabs[number]
const labels = { active: 'Active', expired: 'Expired', incorrect: 'Incorrect', retired: 'Retired', conflict: 'Conflict' }
const date = (time: number) => new Date(time).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const title = (m: Memory) => m.lesson?.title ?? articles.find(item => item.id === m.articleId)?.title ?? 'Shared fix'
const available = (m: Memory) => languages.filter(lang => localized(m, lang))

function group(state: Workspace, memory: Memory): Tab {
  const status = memoryStatus(memory)
  if (status === 'active') return 'Active'
  if (status === 'retired' || (status === 'incorrect' && state.memories.find(m => m.articleId === memory.articleId)?.id !== memory.id)) return 'History'
  return 'Needs review'
}

export function Library(props: LibraryProps) {
  const { state, update, openTicket, memoryId } = props
  const selected = state.memories.find(m => m.id === memoryId)
  const opportunities = useMemo(() => reuseOpportunities(state), [state])
  const [tab, setTab] = useState<Tab>(() => selected ? group(state, selected) : 'Active')
  const [query, setQuery] = useState('')
  const term = query.trim().toLowerCase()
  const conflicts = new Set<string>()
  const cards = state.memories.filter(m => {
    if (memoryStatus(m) !== 'conflict') return true
    if (conflicts.has(m.articleId)) return false
    conflicts.add(m.articleId)
    return true
  })
  const shown = cards.filter(m => {
    if (group(state, m) !== tab) return false
    const versions = memoryStatus(m) === 'conflict' ? competing(state, m) : [m]
    return versions.some(item => [
      title(item), articles.find(a => a.id === item.articleId)?.category, '#' + item.sourceId,
      item.agent, item.fix, item.note, ...Object.values(item.translations),
      ...(item.lesson ? [item.lesson.title, ...item.lesson.conditions, ...item.lesson.exclusions] : []),
    ].join(' ').toLowerCase().includes(term))
  })
  const close = () => location.replace('#memory')
  async function finish(next: Workspace, message: string, nextTab: Tab) {
    if (!await update(next, message)) throw new Error('Review not saved. Check the desk connection and current version before trying again.')
    setTab(nextTab)
    setQuery('')
    close()
  }

  return <main className="page"><div className="page-inner">
    <div className="page-intro"><h1>Shared memory</h1>
    </div>
    <div className="row between library-bar">
      <div className="tabs row" aria-label="Memory status">
        {tabs.map(name => <button key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>
          {name} <span>{cards.filter(m => group(state, m) === name).length}</span>
        </button>)}
      </div>
      <div className="search"><Search size={17}/>
        <input type="search" aria-label="Search shared memory" placeholder="Search memory…" value={query}
          onChange={event => setQuery(event.target.value)}/>
      </div>
    </div>
    <div className="memory-grid">{shown.map(memory => {
      const status = memoryStatus(memory)
      const uses = reuseCount(state, memory)
      const matches = opportunities.get(memory.id)
      const conflict = status === 'conflict'
      return <article className="memory-card" key={memory.id}>
        <div className="row between">
          <span className="row"><Bot name={memory.agent} size={24}/>{memory.agent}</span>
          <span className={'status ' + (tab === 'Active' ? 'good' : tab === 'History' ? 'muted' : 'pending')}>{labels[status]}</span>
        </div>
        <h2>{title(memory)}</h2>
        {conflict ? <p>Reuse is on hold. Compare the proposals from {competing(state, memory).map(m => '#' + m.sourceId).join(' and ')}.</p>
          : <p lang={memory.language}>{memory.fix}</p>}
        {memory.lesson && <details className="scope-preview"><summary>Matching conditions · {memory.lesson.conditions.length} required</summary>
          <LessonDetails memory={memory}/>
        </details>}
        {memory.note && <p className="memory-note">{memory.note}</p>}
        <div className="memory-facts row between">
          <small className="row"><CalendarClock size={14}/>
            {status === 'active' ? 'Expires ' + date(memory.expiresAt) : 'Reviewed ' + date(memory.reviewedAt)}
          </small>
          {!conflict && <small className="row"><Languages size={15}/>{available(memory).map(lang => lang.toUpperCase()).join(' · ')}</small>}
        </div>
        <footer className="row between">
          <button className="text-button" onClick={() => openTicket(memory.sourceId)}>#{memory.sourceId}<ArrowUpRight size={14}/></button>
          {matches?.length ? <button className="text-button row pending-match" onClick={() => openTicket(matches[0].id)}
            title={'Open #' + matches[0].id + ' · ' + matches[0].subject}>{matches.length} open<ArrowUpRight size={13}/></button>
            : !conflict && <small>{uses} {uses === 1 ? 'reuse' : 'reuses'}</small>}
          <a className="text-button" href={'#memory/' + memory.id}>{conflict ? 'Compare fixes' : tab === 'History' ? 'View details' : 'Review fix'}<ChevronRight size={14}/></a>
        </footer>
      </article>
    })}</div>
    {!shown.length && <div className="empty" role="status">
      {term ? 'No fixes match your search.' : tab === 'History' ? 'No earlier versions.' : tab === 'Needs review' ? 'No fixes need review.' : 'No active fixes.'}
    </div>}
    {selected && <Review key={selected.id + memoryStatus(selected)} {...props} memory={selected} matches={opportunities.get(selected.id) ?? []} close={close} finish={finish}/>}
  </div></main>
}

function competing(state: Workspace, memory: Memory) {
  return state.memories.filter(m => m.articleId === memory.articleId && memoryStatus(m) === 'conflict')
}

function LessonDetails({ memory }: { memory: Memory }) {
  if (!memory.lesson) return null
  return <section className="lesson-scope" aria-label="Lesson scope">
    <h4>Applies when</h4>
    <ul>{memory.lesson.conditions.map((condition, index) => <li key={index}>{condition}</li>)}</ul>
    {memory.lesson.exclusions.length > 0 && <>
      <h4>Does not apply when</h4>
      <ul>{memory.lesson.exclusions.map((exclusion, index) => <li key={index}>{exclusion}</li>)}</ul>
    </>}
  </section>
}

const modes = {
  view: 'Review fix', edit: 'Review a revision', withdraw: 'Mark incorrect', retire: 'Retire fix',
  expire: 'Expire now', translate: 'Approve translation', compare: 'Compare fixes', scope: 'Edit exclusions',
}

function Review({ state, memory, lifetimeDays, close, finish, openTicket, matches }: ReviewProps) {
  const status = memoryStatus(memory)
  const history = group(state, memory) === 'History'
  const [mode, setMode] = useState<keyof typeof modes>(status === 'conflict' ? 'compare' : 'view')
  const [text, setText] = useState('')
  const [lang, setLang] = useState<Language>(memory.language)
  const [winningId, setWinningId] = useState('')
  const rejectAll = mode === 'compare' && winningId === 'none'
  const [error, setError] = useState('')
  const preview = useMemo(() => {
    if (mode !== 'scope') return
    try {
      const proposed = reviseExclusions(state, memory.id, text.split('\n'))
      return { proposed, count: reuseOpportunities(proposed).get(proposed.memories[0].id)?.length ?? 0 }
    } catch (cause) {
      return { error: cause instanceof Error ? cause.message : 'Review these exclusions.' }
    }
  }, [mode, text, state, memory.id])
  const expired = status === 'expired'
  const missing = languages.filter(l => !localized(memory, l))
  const translatable = languages.filter(l => l !== memory.language)
  const previousTranslation = localized(memory, lang)
  const replacingTranslation = mode === 'translate' && Boolean(previousTranslation)
  const changed = text.trim() !== memory.fix
  const editing = mode === 'edit' || mode === 'translate' || mode === 'withdraw'
  function change(next: keyof typeof modes) {
    setMode(next)
    setError('')
    const target = next === 'translate' ? lang !== memory.language ? lang : translatable.find(l => missing.includes(l)) ?? translatable[0] : memory.language
    setText(next === 'edit' ? memory.fix : next === 'translate' ? localized(memory, target)
      : next === 'scope' ? memory.lesson?.exclusions.join('\n') ?? '' : '')
    setLang(target)
  }
  const [saving, setSaving] = useState(false)
  async function save() {
    if (saving) return
    setSaving(true)
    const id = memory.id
    try {
      switch (mode) {
        case 'scope': return await finish(reviseExclusions(state, id, text.split('\n')), 'Exclusions updated', 'Active')
        case 'edit': return await finish(reviseMemory(state, id, text, { lifetimeDays }), changed ? 'Correction approved' : 'Fix revalidated', 'Active')
        case 'translate': return await finish(approveTranslation(state, id, lang, text), replacingTranslation ? 'Translation corrected' : 'Translation approved', 'Active')
        case 'withdraw': return await finish(markIncorrect(state, id, text), 'Incorrect fix withdrawn', 'Needs review')
        case 'expire': return await finish(expireMemory(state, id), 'Reuse paused until review', 'Needs review')
        case 'retire': return await finish(archiveMemory(state, id), 'Fix retired', 'History')
        case 'compare':
          if (rejectAll) return await finish(rejectConflict(state, id, text), 'All proposals withdrawn', 'Needs review')
          return await finish(resolveConflict(state, winningId, { lifetimeDays }), 'Selected fix approved', 'Active')
      }
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Unable to apply this change.') }
    finally { setSaving(false) }
  }
  const disabled = saving || (mode === 'scope' && !preview?.proposed) || ((editing || rejectAll) && !text.trim()) || (mode === 'edit' && !expired && !changed)
    || (mode === 'translate' && text.trim() === previousTranslation) || (mode === 'compare' && !winningId)
  return <Dialog title={history ? 'Version history' : replacingTranslation ? 'Correct translation' : modes[mode]} close={close}>
    <section className="memory-review">
      <h3>{title(memory)}</h3>
      {mode === 'compare' ? <>
        <p>Reuse is paused. Approve one proposal and archive the rest, or withdraw all proposals if none are correct.</p>
        {competing(state, memory).map(candidate => <label className="proposal" key={candidate.id}>
          <input type="radio" name="version" checked={winningId === candidate.id} onChange={() => setWinningId(candidate.id)}/>
          <span><strong>#{candidate.sourceId} · {candidate.agent} · {languageNames[candidate.language]}</strong>
            <span lang={candidate.language}>{candidate.fix}</span>
            {candidate.lesson && <>
              <strong>{candidate.lesson.title}</strong>
              <span>Applies when {candidate.lesson.conditions.join(' ')}</span>
              {candidate.lesson.exclusions.length > 0 && <span>Does not apply when {candidate.lesson.exclusions.join(' ')}</span>}
            </>}</span>
        </label>)}
        <label className="proposal">
          <input type="radio" name="version" checked={rejectAll} onChange={() => setWinningId('none')}/>
          <strong>None are correct</strong>
        </label>
        {rejectAll && <label>What went wrong?
          <textarea rows={3} maxLength={500} value={text} onChange={e => setText(e.target.value)}/>
        </label>}
      </> : <>
        <div className="row review-origin">
          <button className="text-button" onClick={() => openTicket(memory.sourceId)}>Source #{memory.sourceId}<ArrowUpRight size={14}/></button>
          <small>{labels[status]} · {date(memory.reviewedAt)}</small>
        </div>
        {memory.note && <p className="caution">{memory.note}</p>}
        {memory.lesson && mode !== 'scope' && <LessonDetails memory={memory}/>}
        {mode === 'view' && <div className="row variant-tabs">{available(memory).map(l =>
          <button key={l} aria-pressed={lang === l} onClick={() => setLang(l)}>{languageNames[l]}</button>)}</div>}
        {mode !== 'edit' && mode !== 'scope' && <p className="review-copy" lang={mode === 'view' ? lang : memory.language}>
          {mode === 'view' ? localized(memory, lang) : memory.fix}</p>}
        {mode === 'view' && <>
          {history ? <p>Kept for past replies. Agents cannot reuse this version.</p> : <>
            {status === 'active' && <small className="row"><CalendarClock size={15}/>Expires {date(memory.expiresAt)}</small>}
            {status === 'active' && <>
              <PublishFix memory={memory}/>
              <FixPreview memory={memory} state={state}/>
              <RelatedTickets matches={matches} openTicket={openTicket}/>
            </>}
            {expired && <p>Reuse stopped on {date(memory.expiresAt)}. Review the steps to renew this fix.</p>}
            {status === 'incorrect' && <p>All versions of this text are blocked. Supply a correction to resume reuse.</p>}
            <div className="review-tools">
              {memory.lesson && status === 'active' && <button className="secondary" onClick={() => change('scope')}>Edit exclusions</button>}
              <button className="secondary" onClick={() => change('edit')}><Pencil size={15}/>{expired ? 'Revalidate fix' : 'Correct fix'}</button>
              {status === 'active' && <button className="secondary" onClick={() => change('translate')}><Languages size={16}/>{missing.length ? 'Add or edit translations' : 'Edit translations'}</button>}
              {status !== 'incorrect' && <>
                <button className="secondary warn" onClick={() => change('withdraw')}><ShieldAlert size={16}/>Mark incorrect</button>
                {status === 'active' && <button className="secondary" onClick={() => change('expire')}><CalendarClock size={15}/>Expire now</button>}
                <button className="secondary" onClick={() => change('retire')}><Archive size={15}/>Retire fix</button>
              </>}
            </div>
          </>}
        </>}
        {mode === 'scope' && <>
          <label>Exclude when present
            <textarea rows={3} placeholder="One condition per line" maxLength={504} value={text}
              onChange={event => { setText(event.target.value); setError('') }}/>
          </label>
          {preview?.proposed ? <>
            <p>Matching open tickets · {matches.length} → {preview.count}</p>
            <FixPreview state={preview.proposed} memory={preview.proposed.memories[0]}/>
          </> : text.trim() !== memory.lesson?.exclusions.join('\n') && <p className="caution">{preview?.error}</p>}
        </>}
        {mode === 'withdraw' && <p>Withdraw this fix and every translation immediately. Already approved replies will stay on record.</p>}
        {mode === 'expire' && <p>Stop reuse in all languages until a reviewer revalidates or corrects this fix.</p>}
        {mode === 'retire' && <p>Move this version to history and stop reuse. A future ticket can supply a replacement.</p>}
        {mode === 'translate' && <>
          <div className="row variant-tabs">{translatable.map(l =>
            <button key={l} aria-pressed={lang === l} onClick={() => { setLang(l); setText(localized(memory, l)); setError('') }}>
              {languageNames[l]} {localized(memory, l) ? '(edit)' : '(add)'}
            </button>)}</div>
          <p className="fine">{replacingTranslation
            ? `Correcting this translation creates a new version. The original ${languageNames[memory.language]} answer and its expiry date stay the same. Earlier replies keep their approved text.`
            : `Approve a translation of the original ${languageNames[memory.language]} answer. Its expiry date stays the same.`}</p>
        </>}
        {editing && <label>{mode === 'withdraw' ? 'What went wrong?' : mode === 'translate' ? languageNames[lang] + ' translation' : languageNames[memory.language] + ' fix'}
          <textarea rows={mode === 'edit' ? 6 : 4} maxLength={mode === 'withdraw' ? 500 : 2000} value={text}
            onChange={e => { setText(e.target.value); setError('') }}/>
        </label>}
        {mode === 'edit' && changed && <p className="fine">A custom revision needs its own approved translations. Previous replies keep the original text.</p>}
      </>}
      {(mode === 'edit' || (mode === 'compare' && !rejectAll)) && <small>Approval starts a new {lifetimeDays}-day review period.</small>}
      {error && <p role="alert" className="caution">{error}</p>}
      {mode !== 'view' && <div className="modal-actions">
        <button className="secondary" disabled={saving} onClick={() => mode === 'compare' ? close() : change('view')}>Cancel</button>
        <button disabled={disabled} onClick={save} className={rejectAll || mode === 'withdraw' || mode === 'retire' ? 'danger' : 'primary'}>
          {mode === 'compare' && !rejectAll && <Check size={15}/>}{mode === 'scope' ? 'Approve changes' : rejectAll ? 'Withdraw all' : mode === 'compare' ? 'Approve selection' :
            mode === 'edit' ? expired && !changed ? 'Revalidate fix' : 'Approve correction' : replacingTranslation ? 'Approve translation correction' : modes[mode]}
        </button>
      </div>}
    </section>
  </Dialog>
}
