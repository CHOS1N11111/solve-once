import { useState } from 'react'
import { CircleCheck, WandSparkles } from 'lucide-react'
import type { Ticket } from './data.ts'
import { boardExample, lessonMatches, validLesson, type Lesson } from './learning.ts'
import { useAssistant } from './Assistant.tsx'
import { Dialog } from './ui.tsx'
import type { Proposal } from './suggestion.ts'

type Props = {
  ticket: Ticket
  draft: string
  disabled: boolean
  lesson?: Lesson
  onChange: (value?: Lesson, example?: string, examples?: Proposal['examples']) => void
}

export function TeachFix({ ticket, draft, lesson, onChange, disabled }: Props) {
  const { connection, run } = useAssistant()
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState('')
  const example = ticket.subject === boardExample.subject && ticket.message === boardExample.message && !draft.trim()
  const blank = lesson && !lesson.title && !lesson.conditions.join('') && !lesson.exclusions.join('')
  const valid = validLesson(lesson)
  const matches = lesson && lessonMatches(lesson, ticket.subject + ' ' + ticket.message)
  async function suggest() {
    setConfirm(false)
    setError('')
    const { id, agent, subject, message } = ticket
    const response = await run({ action: 'suggest', ticket: { id, agent, subject, message } })
    if (response.result?.action !== 'suggest') {
      setError(response.error || 'Enter the rules manually.')
      return
    }
    const { proposal } = response.result
    onChange(proposal.lesson, undefined, proposal.examples)
  }
  return <section className="teach-fix">
    <div className="row between">
      <label className="row checkbox">
        <input type="checkbox" disabled={disabled} checked={!!lesson} onChange={event => onChange(event.target.checked
          ? { title: '', conditions: [], exclusions: [] } : undefined)}/>
        Teach this fix
      </label>
      {example && <button className="text-button" disabled={disabled} onClick={() => onChange(boardExample.lesson, boardExample.fix)}>
        <WandSparkles size={14}/>Use specialist example
      </button>}
      {blank && draft.trim() && connection && !connection.stopped &&
        <button type="button" className="text-button" disabled={disabled}
          onClick={() => connection.model ? setConfirm(true) : void suggest()}>
          <WandSparkles size={14}/>{disabled ? 'Checking…' : 'Suggest rules'}
        </button>}
    </div>
    {confirm && <Dialog title="Suggest matching rules?" close={() => setConfirm(false)}>
      <p>One model request will use only this subject and message.</p>
      <p className="review-preview"><b>{ticket.subject}</b>{'\n'}{ticket.message}</p>
      <div className="modal-actions"><button className="secondary" onClick={() => setConfirm(false)}>Cancel</button>
        <button className="primary" disabled={disabled} onClick={suggest}>Suggest rules</button></div>
    </Dialog>}
    {blank && error && <p className="caution" role="alert">{error}</p>}
    {lesson && <div className="lesson-fields">
      <label>Issue title<input disabled={disabled} placeholder="Describe the issue without customer details" value={lesson.title} maxLength={90}
        onChange={event => onChange({ ...lesson, title: event.target.value })}/></label>
      <label>Required conditions
        <small>Match all 2–5 lines. Use | for alternatives.</small>
        <textarea disabled={disabled} rows={Math.max(2, lesson.conditions.length)} maxLength={504} spellCheck={false}
          placeholder={'board | kanban\nfreezes | frozen | hangs'} value={lesson.conditions.join('\n')}
          onChange={event => onChange({ ...lesson, conditions: event.target.value.split('\n') })}/>
      </label>
      <label>Exclusions (optional)
        <textarea disabled={disabled} rows={2} maxLength={504} spellCheck={false} placeholder="One per line"
          value={lesson.exclusions.join('\n')} onChange={event => onChange({
            ...lesson, exclusions: event.target.value ? event.target.value.split('\n') : [],
          })}/>
      </label>
      {!blank && <small className={matches ? 'row lesson-pass' : 'lesson-hint'} role="status">
        {matches ? <><CircleCheck size={15}/>Matches this ticket</>
          : !valid ? 'Use a title and distinct conditions with no blank lines.'
          : 'Check conditions and exclusions against this ticket.'}
      </small>}
    </div>}
  </section>
}
