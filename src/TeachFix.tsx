import { CircleCheck, WandSparkles } from 'lucide-react'
import type { Ticket } from './data.ts'
import { boardExample, lessonMatches, validLesson, type Lesson } from './learning.ts'

type Props = {
  ticket: Ticket
  draft: string
  disabled: boolean
  lesson?: Lesson
  onChange: (value?: Lesson, example?: string) => void
}

export function TeachFix({ ticket, draft, lesson, onChange, disabled }: Props) {
  const example = ticket.subject === boardExample.subject && ticket.message === boardExample.message && !draft.trim()
  const valid = validLesson(lesson)
  const matches = lesson && lessonMatches(lesson, ticket.subject + ' ' + ticket.message)
  return <section className="teach-fix">
    <div className="row between">
      <label className="row checkbox">
        <input type="checkbox" disabled={disabled} checked={!!lesson} onChange={event => onChange(event.target.checked
          ? { title: '', conditions: [], exclusions: [] } : undefined)}/>
        Teach the team a new issue
      </label>
      {example && <button className="text-button" disabled={disabled} onClick={() => onChange(boardExample.lesson, boardExample.fix)}>
        <WandSparkles size={14}/>Use specialist example
      </button>}
    </div>
    {lesson && <div className="lesson-fields">
      <label>Issue title<input placeholder="Describe the issue without customer details" value={lesson.title} maxLength={90}
        onChange={event => onChange({ ...lesson, title: event.target.value })}/></label>
      <label>Required conditions
        <small>Enter 2–5 lines. Every line must match. Separate alternatives with |.</small>
        <textarea rows={Math.max(2, lesson.conditions.length)} maxLength={504} spellCheck={false}
          placeholder={'board | kanban\nfreezes | frozen | hangs'} value={lesson.conditions.join('\n')}
          onChange={event => onChange({ ...lesson, conditions: event.target.value.split('\n') })}/>
      </label>
      <label>Exclude if present <small>Optional, one condition per line</small>
        <textarea rows={2} maxLength={504} spellCheck={false} placeholder="offline"
          value={lesson.exclusions.join('\n')} onChange={event => onChange({
            ...lesson, exclusions: event.target.value ? event.target.value.split('\n') : [],
          })}/>
      </label>
      <small className={matches ? 'row lesson-pass' : 'lesson-hint'} role="status">
        {matches ? <><CircleCheck size={15}/>This ticket matches. Approval will save the fix to workspace memory.</>
          : !valid ? 'Add a title and distinct terms, with up to six alternatives per line. Remove empty lines.'
          : 'Check the required terms and exclusions against the customer’s message and subject.'}
      </small>
    </div>}
  </section>
}
