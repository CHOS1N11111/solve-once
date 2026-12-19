import { duration as time } from './ui.tsx'
import { RecoveryStudy } from './RecoveryStudy.tsx'
import { useEffect, useRef, useState } from 'react'
import { Download, FileUp, Play, ChartColumn, ChevronDown } from 'lucide-react'
import { tickets } from './data.ts'
import { benchmark, localStore, type Report, type Sample } from './benchmark.ts'
import { contextCounter } from './contextTokens.ts'
import { inboxStats, pairedSummary, parseReport, summarize } from './reports.ts'
import { MemoryChecks } from './MemoryChecks.tsx'
import { RunReplay } from './RunReplay.tsx'
import { parseRunReport, type RunReport } from './runReport.ts'
import { parseTransferReport, type TransferReport } from './transferReport.ts'
import type { Actions } from './main.tsx'

type SavedRun =
  | { kind: 'benchmark'; report: Report; imported: boolean; version: number }
  | { kind: 'session'; report: RunReport; version: number; bundled?: boolean }
let runVersion = 0

function loadRecording(): SavedRun | undefined {
  const recording = document.querySelector('script#recorded-run[type="application/json"]')?.textContent
  if (!recording) return
  try { return { kind: 'session', report: parseRunReport(recording), version: ++runVersion, bundled: true } }
  catch { return }
}

const recording = loadRecording()
let lastRun = recording

const sections = ['Overview', 'Transfer test', 'Memory checks', 'Inbox reviews'] as const
type Section = typeof sections[number]
let lastTransfer: TransferReport | undefined
let lastSection: Section = 'Overview'

function Results({ report, imported }: { report: Report; imported: boolean }) {
  const all = summarize(report.samples)
  const repeats = report.samples.filter(sample => sample.phase === 'repeat')
  const [scope, setScope] = useState<'repeat' | 'all' | 'phase'>(report.samples[0].baseline ? repeats.length ? 'repeat' : 'all' : 'phase')
  const paired = pairedSummary(scope === 'repeat' ? repeats : report.samples)
  const phase = scope === 'phase'
  const left = phase ? summarize(report.samples.filter(s => s.phase === 'first')) : paired.baseline
  const right = phase ? summarize(repeats) : paired.shared
  const difference = left.avgTokens ? 100 * (right.avgTokens - left.avgTokens) / left.avgTokens : undefined

  function download() {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }))
    link.download = 'solve-once-' + report.mode + '.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }

  return <>
    <div className="run-title row between"><span className="row"><span className="dot"/>
      {imported ? 'Imported · self-reported · ' : 'Browser run · '}{report.mode === 'meko' ? 'Meko' : 'Local simulation'}
    </span><button className="text-button" onClick={download}><Download size={15}/>Export JSON</button></div>
    <div className="summaries">
      <div><small>Expected answers</small><strong>{all.correct} / {all.count}</strong></div>
      <div><small>Verified reuses</small><strong>{all.reused} / {repeats.length}</strong></div>
      <div><small>Cross-agent reuses</small><strong>{all.crossAgent}</strong></div>
    </div>
    <section className="comparison">
      <div className="row between compare-heading"><h2>{phase ? 'First vs. repeat' : 'Workflow comparison'}</h2>
        {paired.count > 0 && <div className="row scope" aria-label="Comparison">
          <button aria-pressed={scope === 'repeat'} disabled={!repeats.length} onClick={() => setScope('repeat')}>Repeats ({repeats.length})</button>
          <button aria-pressed={scope === 'all'} onClick={() => setScope('all')}>All ({all.count})</button>
          <button aria-pressed={phase} onClick={() => setScope('phase')}>By phase</button>
        </div>}
      </div>
      {!phase && <div className="pair-results">
        <div><small>Context per ticket</small><b>{difference === undefined ? 'No baseline tokens' :
          difference === 0 ? 'No change' : Math.abs(difference).toFixed(1) + '% ' + (difference < 0 ? 'less' : 'more')}</b></div>
        <div><small>Expected answers</small><b>{left.correct}/{paired.count} → {right.correct}/{paired.count}</b></div>
        <div><small>Simulated reviews saved</small><b>{paired.reviewsAvoided}</b></div>
      </div>}
      <div className="row between compare-legend"><b>Average per ticket</b>
        <div className="row legend"><span>{phase ? 'First (' + (all.count - repeats.length) + ')' : 'Guide only'}</span>
          <span>{phase ? 'Repeat (' + repeats.length + ')' : 'Shared memory'}</span></div>
      </div>
      {([
        ['Context tokens', 'avgTokens'], ['Workflow steps', 'avgSteps'], ['Processing time', 'avgMs'],
      ] as const).map(([label, field]) => <div className="bar-row" key={label}>
        <b>{label}</b>
        <div>{[left, right].map((group, index) => <div className="row" key={index}>
          <div className="bar-track"><div style={{ width: 100 * group[field] / (Math.max(left[field], right[field]) || 1) + '%' }}/></div>
          <span>{field === 'avgMs' ? time(group[field]) : group[field].toFixed(field === 'avgTokens' ? 2 : 1)}</span>
        </div>)}</div>
      </div>)}
      <details className="insight-method"><summary>Method</summary>
        <p>Context uses o200k_base. The guide and shared workflows run without a model. Time excludes token counting, grading and human review. A browser can round short timings to zero.</p>
        <p>Paired results use identical tickets. Phase averages compare different tickets. Rule checks can reject valid wording.</p>
      </details>
    </section>
  </>
}

function Traces({ report }: { report: Report }) {
  const [selected, setSelected] = useState<Sample | null>(null)
  const [filter, setFilter] = useState('all')
  const visible = report.samples.filter(row => filter === 'all' || (filter === 'miss' && row.phase === 'repeat' && !row.sourceId) ||
    (filter === 'cross' && row.sourceAgent && row.sourceAgent !== row.agent) || (filter === 'failed' && (!row.correct || row.baseline?.correct === false)))
  return <details className="run-list">
      <summary>Ticket traces · {report.samples.length}</summary>
      <div className="trace-filter"><select aria-label="Filter benchmark tickets" value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="all">All tickets</option><option value="cross">Cross-agent</option>
        <option value="miss">Missed repeats</option><option value="failed">Failed checks</option>
      </select></div>
      {!visible.length && <p className="trace-none">No matching tickets.</p>}
      {visible.map(sample => <div key={sample.ticketId}>
        <button className="run-item row" aria-expanded={sample === selected} onClick={() => setSelected(sample === selected ? null : sample)}>
          <span>#{sample.ticketId}</span>
          <b>{tickets.find(t => t.id === sample.ticketId)?.subject}</b>
          <span className={'status ' + (sample.sourceId ? 'good' : 'muted')}>
            {sample.sourceId ? 'Reused #' + sample.sourceId : sample.phase === 'first' ? 'First' : 'Miss'}
          </span><ChevronDown size={15}/>
        </button>
        {sample === selected && <div className="sample">
          {sample.baseline && <div className="trace-baseline">
            <b>Guide only · {sample.baseline.correct ? 'Expected answer' : 'Unexpected answer'}</b>
            <p>{sample.baseline.steps.join(' → ')}</p>
            <small>{sample.baseline.tokens} tokens · {sample.baseline.steps.length} steps · {time(sample.baseline.elapsedMs)}</small>
          </div>}
          <b>Shared memory · {sample.sourceAgent ? sample.sourceAgent + ' → ' : ''}{sample.agent} · {sample.correct ? 'Expected answer' : 'Unexpected answer'}</b>
          <p>{sample.steps.join(' → ')}</p>
          <small>{sample.tokens} tokens · {sample.steps.length} steps · {time(sample.elapsedMs)}</small>
        </div>}
      </div>)}
    </details>
}

export function Insights({ state }: Actions) {
  const stats = inboxStats(state)
  const [run, setRun] = useState(lastRun)
  const [study, setStudy] = useState(lastTransfer)
  const [section, setSection] = useState<Section>(lastSection)
  const show = (name: Section) => { lastSection = name; setSection(name); setError('') }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const upload = useRef<HTMLInputElement>(null)
  const operation = useRef(0)
  useEffect(() => () => { operation.current++ }, [])

  function clearRun() {
    operation.current++
    lastRun = undefined
    setRun(undefined)
    setError('')
    setBusy(false)
  }

  async function simulate() {
    const current = ++operation.current
    setError('')
    setBusy(true)
    const store = localStore()
    try {
      const { default: entries } = await import('virtual:fixture-tokens')
      const samples = await benchmark(store, [...tickets].reverse(), crypto.randomUUID(), contextCounter(entries))
      if (current !== operation.current) return
      lastRun = { kind: 'benchmark', report: { mode: 'local', samples }, imported: false, version: ++runVersion }
      setRun(lastRun)
      show('Overview')
    } catch {
      if (current === operation.current) setError('Could not load the local benchmark. Reload the page and try again.')
    } finally {
      await store.close()
      if (current === operation.current) setBusy(false)
    }
  }

  async function read(file: File) {
    const current = ++operation.current
    setError('')
    setBusy(true)
    try {
      if (file.size > 256 * 1024) throw new Error()
      const raw = await file.text()
      const value: unknown = JSON.parse(raw)
      const format = value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>).format : undefined
      if (current !== operation.current) return
      if (format === 'solve-once/transfer-v1') {
        lastTransfer = parseTransferReport(raw)
        setStudy(lastTransfer)
        show('Transfer test')
        return
      }
      const next: SavedRun = format === 'solve-once/run-v1'
        ? { kind: 'session', report: parseRunReport(raw), version: ++runVersion }
        : { kind: 'benchmark', report: parseReport(raw), imported: true, version: ++runVersion }
      if (current !== operation.current) return
      lastRun = next
      setRun(next)
      show('Overview')
    } catch {
      if (current === operation.current) setError('Choose a valid SolveOnce session, benchmark or transfer report.')
    } finally {
      if (current === operation.current) setBusy(false)
    }
  }

  return <main className="page"><div className="page-inner analytics">
    <div className="insight-top row between">
      <h1>Insights</h1>
      <div className="row run-actions">
        {section === 'Overview' && <>
          {recording && run !== recording && <button className="secondary" disabled={busy} onClick={() => {
            lastRun = recording
            setRun(lastRun)
            setError('')
          }}>Recorded session</button>}
          <button className="primary" disabled={busy} onClick={simulate}>
            <Play size={15}/>{busy ? 'Running…' : 'Run local benchmark'}</button>
        </>}
        {(section === 'Overview' || section === 'Transfer test') &&
          <button className="secondary" disabled={busy} onClick={() => upload.current?.click()}><FileUp size={15}/>Import report</button>}
        <input hidden type="file" accept=".json" ref={upload} onChange={event => {
          const file = event.currentTarget.files?.[0]
          if (file) void read(file)
          event.currentTarget.value = ''
        }}/>
      </div>
    </div>
    <div className="tabs row insight-tabs" role="group" aria-label="Insights views">
      {sections.map(name => <button key={name} aria-pressed={name === section} onClick={() => show(name)}>{name}</button>)}
    </div>
    {error && <p className="caution" role="alert">{error}</p>}
    <div hidden={section !== 'Overview'}>
      {run ? run.kind === 'session'
        ? <RunReplay key={run.version} report={run.report} bundled={run.bundled} clear={clearRun}/>
        : <><Results key={run.version} report={run.report} imported={run.imported}/><Traces key={'traces-' + run.version} report={run.report}/></>
        : <section className="empty-run">
          <ChartColumn size={32}/><h2>36 tickets · 24 repeats</h2>
          <p>Run a local comparison or import a recorded session.</p>
        </section>}
    </div>
    <div hidden={section !== 'Transfer test'}><RecoveryStudy imported={study}/></div>
    <div hidden={section !== 'Memory checks'}><MemoryChecks/></div>
    <div hidden={section !== 'Inbox reviews'}>
      {stats.reviewed ? <section className="inbox-stats">
        <h2>{stats.reviewed} {stats.reviewed === 1 ? 'ticket reviewed' : 'tickets reviewed'}</h2>
        <div className="pair-results">
          <div><small>Used unchanged</small><b>{stats.unchanged} / {stats.offered}</b></div>
          <div><small>Edited</small><b>{stats.edited}</b></div>
          <div><small>Cross-agent</small><b>{stats.crossAgent}</b></div>
          <div><small>Cross-language</small><b>{stats.crossLanguage}</b></div>
        </div>
        <p className="fine">Your local approvals only. Reuse counts unchanged fixes.</p>
      </section> : <p className="empty-run">Review a reply in the <a className="insight-link" href="#inbox">inbox</a> to see your results.</p>}
    </div>
  </div></main>
}
