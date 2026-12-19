import { useId, useState } from 'react'
import { memoryChecks, type MemoryCheck } from './checks.ts'
import './checks.css'

const groups: MemoryCheck['group'][] = ['Validity', 'Conflicts', 'Languages', 'Routing']

export function MemoryChecks() {
  const heading = useId()
  const [checks, setChecks] = useState<MemoryCheck[] | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  const passed = checks?.filter(check => check.passed).length ?? 0

  function run() {
    setError('')
    try {
      setChecks(memoryChecks())
      setAttempt(value => value + 1)
    } catch {
      setChecks(null)
      setError('Checks could not finish. Try again.')
    }
  }

  return <section className="memory-checks" aria-labelledby={heading}>
    <div className="memory-checks-heading">
      <div><h2 id={heading} className="memory-checks-label">Memory checks</h2>
        <p>Test memory rules locally.</p>
      </div>
      <button className="secondary memory-checks-run" onClick={run}>Run checks</button>
    </div>
    <div className="memory-checks-announcement" role="status" aria-live="polite">
      {checks && <p className={'memory-checks-total' + (passed !== checks.length ? ' memory-checks-total-failed' : '')}>
        <strong>{passed} / {checks.length} passed</strong>
      </p>}
    </div>
    {error && <p className="memory-checks-error" role="alert">{error}</p>}
    {checks ? <div className="memory-checks-groups">{groups.map(group => {
      const entries = checks.filter(check => check.group === group)
      const successes = entries.filter(check => check.passed).length
      const failed = successes !== entries.length
      return <details className={'memory-checks-group' + (failed ? ' memory-checks-group-failed' : '')}
        key={`${attempt}-${group}`}>
        <summary><span className="memory-checks-group-name">{group}</span>
          {failed && <span className="memory-checks-group-count">{entries.length - successes} failed</span>}
        </summary>
        <ul className="memory-checks-list">{entries.map(check => <li key={check.id}
          className={'memory-checks-item' + (!check.passed ? ' memory-checks-item-failed' : '')}>
          <div className="memory-checks-item-heading"><h3>{check.label}</h3>
            <span className="memory-checks-result">{check.passed ? 'Passed' : 'Failed'}</span>
          </div>
          <dl className="memory-checks-evidence"><div><dt>Expected</dt><dd>{check.expected}</dd></div>
            <div><dt>Actual</dt><dd>{check.actual}</dd></div></dl>
        </li>)}</ul>
      </details>
    })}</div> : <ul className="memory-checks-categories" aria-label="Check categories">{groups.map(group => <li key={group}>{group}</li>)}</ul>}
  </section>
}
