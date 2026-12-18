import { useRef, useState } from 'react'
import { Download, FileUp, Play, ChartColumn, ChevronDown, RotateCcw } from 'lucide-react'
import { tickets } from './data.ts'
import { benchmark, localStore, type Report, type Sample } from './benchmark.ts'
import { parseReport, summarize } from './reports.ts'
import type { Actions } from './main.tsx'

let lastRun: { report: Report; imported: boolean } | undefined

function time(ms: number) {
  return (ms === 0 ? '0' : ms < 0.001 ? '<0.001' : ms.toFixed(ms < 1 ? 3 : 1)) + ' ms'
}

function Results({ report, imported }: { report: Report; imported: boolean }) {
  const all = summarize(report.samples)
  const first = summarize(report.samples.filter(s => s.phase === 'first'))
  const repeat = summarize(report.samples.filter(s => s.phase === 'repeat'))
  const [selected, setSelected] = useState<Sample | null>(null)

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
      <div><small>Verified reuses</small><strong>{all.reused} / {repeat.count}</strong></div>
      <div><small>Cross-agent reuses</small><strong>{all.crossAgent}</strong></div>
    </div>
    <section className="comparison">
      <div className="row between"><h2>Average per ticket</h2><div className="row legend"><span>First ({first.count})</span><span>Repeat ({repeat.count})</span></div></div>
      {([
        ['Context tokens', 'avgTokens'], ['Workflow steps', 'avgSteps'], ['Processing time', 'avgMs'],
      ] as const).map(([label, field]) => <div className="bar-row" key={label}>
        <b>{label}</b>
        <div>{[first, repeat].map((group, index) => <div className="row" key={index}>
          <div className="bar-track"><div style={{ width: 100 * group[field] / (Math.max(first[field], repeat[field]) || 1) + '%' }}/></div>
          <span>{field === 'avgMs' ? time(group[field]) : group[field].toFixed(1)}</span>
        </div>)}</div>
      </div>)}
      <p className="fine">Tokens measure the prepared support context using o200k_base. No model is billed. Timing includes retrieval and any save, with simulated approval. Short browser timings can round to zero.</p>
    </section>
    <div className="run-list">
      <h2>Ticket traces</h2>
      {report.samples.map(sample => <div key={sample.ticketId}>
        <button className="run-item row" aria-expanded={sample === selected} onClick={() => setSelected(sample === selected ? null : sample)}>
          <span>#{sample.ticketId}</span>
          <b>{tickets.find(t => t.id === sample.ticketId)?.subject}</b>
          <span className={'status ' + (sample.sourceId ? 'good' : 'muted')}>
            {sample.sourceId ? 'Reused #' + sample.sourceId : sample.phase === 'first' ? 'First' : 'Miss'}
          </span><ChevronDown size={15}/>
        </button>
        {sample === selected && <div className="sample">
          <b>{sample.sourceAgent ? sample.sourceAgent + ' → ' : ''}{sample.agent} · {sample.correct ? 'Expected answer' : 'Unexpected answer'}</b>
          <p>{sample.steps.join(' → ')}</p>
          <small>{sample.tokens} tokens · {sample.steps.length} steps · {time(sample.elapsedMs)}</small>
        </div>}
      </div>)}
    </div>
  </>
}

export function Insights({ state }: Actions) {
  const [run, setRun] = useState(lastRun)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const upload = useRef<HTMLInputElement>(null)

  async function simulate() {
    setError('')
    setBusy(true)
    const store = localStore()
    try {
      const { encode } = await import('gpt-tokenizer/encoding/o200k_base')
      const samples = await benchmark(store, [...tickets].reverse(), crypto.randomUUID(), value => encode(value).length)
      lastRun = { report: { mode: 'local', samples }, imported: false }
      setRun(lastRun)
    } catch {
      setError('Could not load the local benchmark. Reload the page and try again.')
    } finally {
      await store.close()
      setBusy(false)
    }
  }

  async function read(file: File) {
    setError('')
    try {
      if (file.size > 256 * 1024) throw new Error()
      lastRun = { report: parseReport(await file.text()), imported: true }
      setRun(lastRun)
    } catch { setError('Select a valid SolveOnce JSON report with 2 or 36 synthetic tickets (up to 256 KB).') }
  }

  return <main className="page"><div className="page-inner analytics">
    <div className="page-intro">
      <h1>Insights</h1>
      <p>Compare first and repeat resolutions on the same 12 issue families.</p>
    </div>
    <div className="row run-actions">
      <button className="primary" disabled={busy} onClick={simulate}>
        {run ? <RotateCcw size={16}/> : <Play size={16}/>}{busy ? 'Running…' : 'Run local benchmark'}</button>
      <button className="secondary" disabled={busy} onClick={() => upload.current?.click()}><FileUp size={16}/>Import report</button>
      <input hidden type="file" accept=".json" ref={upload} onChange={event => {
        const file = event.currentTarget.files?.[0]
        if (file) void read(file)
        event.currentTarget.value = ''
      }}/>
    </div>
    {error && <p className="caution" role="alert">{error}</p>}
    {run ? <Results key={JSON.stringify(run.report).slice(0, 200)} {...run}/> :
      <section className="empty-run">
        <ChartColumn size={32}/><h2>Replay 36 synthetic tickets</h2>
        <p>Start with empty memory. Two agents work through 12 new issues and 24 repeats. A fix counts as reused only if the search returns the original approved record.</p>
        <small>Your {Object.keys(state.resolved).length} reviewed inbox tickets stay unchanged.</small>
      </section>}
  </div></main>
}
