import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Download, FlaskConical, GitBranch, Play, ShieldCheck } from 'lucide-react'
import { runTransferStudy, summarizeTransfer, type StudyRow } from './transferStudy.ts'
import { createTransferReport, transferRows, type TransferReport } from './transferReport.ts'
import './recoveryStudy.css'

const arms = [
  { key: 'guide', label: 'Guide only' },
  { key: 'raw', label: 'First search hit' },
  { key: 'verified', label: 'Reviewed memory' },
] as const
const phases = [
  { key: 'all', label: 'All' }, { key: 'first', label: 'First' }, { key: 'repeat', label: 'Repeat' },
  { key: 'exception', label: 'Excluded' }, { key: 'withdrawn', label: 'Withdrawn' },
] as const
const outcomes = { correct: 'Correct answer', unsafe: 'Unsafe answer', held: 'Held for review' }

export function RecoveryStudy({ imported }: { imported?: TransferReport }) {
  const heading = useId()
  const [rows, setRows] = useState<StudyRow[] | undefined>(() => imported ? transferRows(imported) : undefined)
  const [report, setReport] = useState(imported)
  const [importedRun, setImportedRun] = useState(Boolean(imported))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState(true)
  const [phase, setPhase] = useState<(typeof phases)[number]['key']>('all')
  const [position, setPosition] = useState(0)
  const attempt = useRef(0)
  useEffect(() => () => { attempt.current++ }, [])
  useEffect(() => {
    if (!imported) return
    attempt.current++
    setRows(transferRows(imported))
    setReport(imported)
    setImportedRun(true)
    setBusy(false)
    setError('')
    setPhase('all')
    setPosition(0)
    setExpanded(true)
  }, [imported])

  function download() {
    if (!report) return
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }))
    link.download = 'solve-once-transfer.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }

  async function run() {
    const current = ++attempt.current
    setBusy(true)
    setError('')
    try {
      const observations = await runTransferStudy()
      if (current !== attempt.current) return
      const next = createTransferReport(observations)
      setRows(observations)
      setReport(next)
      setImportedRun(false)
      setPhase('all')
      setPosition(0)
      setExpanded(true)
    } catch {
      if (current === attempt.current) setError('The local transfer test could not finish. Try again.')
    } finally {
      if (current === attempt.current) setBusy(false)
    }
  }

  const visible = rows?.filter(row => phase === 'all' || row.phase === phase) ?? []
  const index = Math.min(position, Math.max(0, visible.length - 1))
  const selected = visible[index]
  const totals = summarizeTransfer(rows ?? [])
  const scores = arms.map(arm => ({
    ...arm,
    ...totals[arm.key],
  }))

  return <section className="recovery-study" aria-labelledby={heading}>
    <header className="rs-heading"><div className="rs-title"><span className="rs-icon"><GitBranch size={19}/></span><div><h2 id={heading}>Transfer to new issues</h2><p>48 tickets, 12 issues. Local simulation without models or services.</p></div></div>
      <div className="rs-actions"><button className="secondary rs-run" disabled={busy} onClick={() => void run()}><Play size={13}/>{busy ? 'Running…' : rows ? 'Run again locally' : 'Run transfer test'}</button>
        {report && <button className="secondary rs-run" onClick={download}><Download size={13}/>Export JSON</button>}</div>
    </header>
    <div className="rs-announcement" role="status" aria-live="polite">{busy ? 'Running the isolated local transfer test.' : rows ? 'Transfer test complete. Forty-eight ticket outcomes are available.' : ''}</div>
    {error && <p className="rs-error" role="alert">{error}</p>}
    {rows && <details className="rs-results" open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary><span className="row"><FlaskConical size={14}/>Three workflows · 48 outcomes</span><span className="rs-collapse-label">{expanded ? 'Hide results' : 'View results'}<ChevronDown size={14}/></span></summary>
      <div className="rs-results-body">
        <p className="rs-provenance">{importedRun ? 'Imported · self-reported observations' : 'Browser run · local simulation'} · specialist-48-v1</p>
        <table className="rs-scoreboard"><thead><tr><th scope="col">Workflow</th><th scope="col">Correct reuse<small>of {totals.guide.repeats} repeats</small></th><th scope="col">Unsafe<small>answers</small></th><th scope="col">Correct handling<small>of {totals.guide.total} tickets</small></th></tr></thead><tbody>
          {scores.map(score => <tr key={score.key} className={score.key === 'verified' ? 'rs-reviewed' : ''}>
            <th scope="row">{score.key === 'verified' && <ShieldCheck size={13}/>}<span>{score.label}</span></th><td>{score.correctReuse}<small> / {score.repeats}</small></td><td className={score.unsafe ? 'rs-unsafe' : ''}>{score.unsafe}</td><td>{score.handled}<small> / {score.total}</small></td>
          </tr>)}
        </tbody></table>
        <p className="rs-method">First tickets need an expert. Valid repeats should reuse the expert fix. Excluded cases and withdrawn fixes should be held for review.</p>

        <section className="rs-inspector" aria-labelledby={heading + '-example'}>
          <div className="rs-example-heading"><h3 id={heading + '-example'}>Inspect a ticket</h3><span>{visible.length} {visible.length === 1 ? 'ticket' : 'tickets'}</span></div>
          <div className="rs-phase-filters" role="group" aria-label="Ticket phase">{phases.map(item => <button key={item.key} aria-pressed={phase === item.key}
            onClick={() => { setPhase(item.key); setPosition(0) }}>{item.label}</button>)}</div>
          <div className="rs-ticket-controls"><select aria-label="Select transfer ticket" value={selected?.ticketId ?? ''} onChange={event => setPosition(visible.findIndex(row => row.ticketId === event.target.value))}>
            {visible.map(row => <option key={row.ticketId} value={row.ticketId}>#{row.ticketId} · {row.title}</option>)}
          </select><div className="rs-pager"><button className="icon" disabled={index === 0 || !selected} aria-label="Previous transfer ticket" onClick={() => setPosition(index - 1)}><ChevronLeft size={16}/></button><span>{selected ? index + 1 : 0}/{visible.length}</span><button className="icon" disabled={!selected || index >= visible.length - 1} aria-label="Next transfer ticket" onClick={() => setPosition(index + 1)}><ChevronRight size={16}/></button></div></div>
          {selected && <div className="rs-ticket-example" aria-live="polite">
            <div className="rs-expected"><span>{phases.find(phase => phase.key === selected.phase)?.label}</span><b>Expected · {selected.expected === 'answer' ? 'Expert solution' : 'Hold for review'}</b></div>
            <blockquote>{selected.query}</blockquote>
            <div className="rs-decisions">{arms.map(arm => <div key={arm.key}><small>{arm.label}</small><strong className={'rs-outcome rs-outcome-' + selected[arm.key]}>{outcomes[selected[arm.key]]}</strong></div>)}</div>
            <p className="rs-reason">{selected.reason}</p>
          </div>}
        </section>
        <p className="rs-disclaimer"><FlaskConical size={13}/>Local simulation only. No model or service calls. Outcomes test transfer rules, not model quality or cost savings.</p>
      </div>
    </details>}
  </section>
}
