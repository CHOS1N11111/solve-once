import { articles, tickets, type Ticket } from './data.ts'
import { languageNames } from './languages.ts'
import {
  approveTranslation, day, emptyWorkspace, investigate, markIncorrect, rejectConflict, resolveConflict,
  resolveTicket, reviseMemory, type Decision, type Workspace,
} from './workspace.ts'

export type MemoryCheck = {
  id: string
  group: 'Validity' | 'Conflicts' | 'Languages' | 'Routing'
  label: string
  expected: string
  actual: string
  passed: boolean
}

const now = Date.UTC(2030, 0, 1)
const correction = 'Export one week at a time, verify each row count, then merge with a single header.'
const wrong = 'Ignore the date filter and repeatedly export the entire project.'

// Queries and expected identities are independent of the routing implementation.
const languageFixtures = [
  { issue: 'export-large-project', source: '1048', zh: '\u5bfc\u51fa\u8868\u683c\u5230\u767e\u5206\u4e4b\u4e5d\u5341\u4e5d\u5c31\u5361\u4f4f', es: 'La exportaci\u00f3n del CSV se detiene al 99%.', proof: { zh: ['\u65e5\u671f\u8303\u56f4', '\u4e00\u884c\u8868\u5934'], es: ['intervalos de fechas', 'una sola fila'] } },
  { issue: 'slack-channel-access', source: '1047', zh: 'Slack \u79c1\u6709\u9891\u9053\u6536\u4e0d\u5230\u901a\u77e5', es: 'No llegan notificaciones de Slack al canal privado.', proof: { zh: ['\u9080\u8bf7', '\u6d4b\u8bd5\u901a\u77e5'], es: ['Invita', 'notificaci\u00f3n de prueba'] } },
  { issue: 'invite-existing-account', source: '1046', zh: '\u600e\u6837\u9080\u8bf7\u5df2\u6709\u8d26\u53f7\u7684\u540c\u4e8b\u52a0\u5165\u5de5\u4f5c\u533a', es: 'Quiero invitar a una compa\u00f1era que ya tiene cuenta.', proof: { zh: ['\u73b0\u6709\u8d26\u53f7', '\u5148\u767b\u5f55'], es: ['cuenta existente', 'inicie sesi\u00f3n'] } },
  { issue: 'billing-pending-hold', source: '1045', zh: '\u8d26\u5355\u6709\u4e24\u7b14\u6263\u6b3e\uff0c\u4e00\u7b14\u8fd8\u5728\u5f85\u5904\u7406', es: 'Me cobraron dos veces y uno de los pagos est\u00e1 pendiente.', proof: { zh: ['Pending', 'Settled'], es: ['Pending', 'Settled'] } },
  { issue: 'timezone-due-dates', source: '1044', zh: '\u51fa\u5dee\u4e4b\u540e\u4efb\u52a1\u622a\u6b62\u65f6\u95f4\u548c\u65f6\u533a\u5bf9\u4e0d\u4e0a', es: 'El vencimiento cambia seg\u00fan mi zona horaria.', proof: { zh: ['\u672c\u5730\u65f6\u533a', '\u5230\u671f\u65f6\u95f4'], es: ['zona horaria local', 'hora de vencimiento'] } },
  { issue: 'domain-verification', source: '1043', zh: '\u81ea\u5b9a\u4e49\u57df\u540d\u7684 TXT \u9a8c\u8bc1\u4e00\u76f4\u4e0d\u901a\u8fc7', es: 'No puedo verificar mi dominio despu\u00e9s de a\u00f1adir el registro TXT.', proof: { zh: ['\u4e3b\u673a\u540d', '\u91cd\u590d\u6dfb\u52a0'], es: ['host', 'dominio dos veces'] } },
  { issue: 'search-archived-tasks', source: '1042', zh: '\u641c\u7d22\u4e3a\u4ec0\u4e48\u627e\u4e0d\u5230\u5df2\u5f52\u6863\u7684\u4efb\u52a1', es: 'No encuentro las tareas archivadas en la b\u00fasqueda.', proof: { zh: ['\u5305\u542b\u5df2\u5f52\u6863', '\u5de5\u4f5c\u533a'], es: ['Incluir archivadas', 'espacio de trabajo'] } },
  { issue: 'upload-file-limit', source: '1041', zh: '\u4e0a\u4f20\u7684\u9644\u4ef6\u592a\u5927\u4e86\uff0c\u600e\u6837\u53d1\u7ed9\u56e2\u961f', es: 'No puedo subir el adjunto porque es demasiado grande.', proof: { zh: ['\u5c0f\u4e8e 100 MB', '\u6587\u4ef6\u94fe\u63a5'], es: ['inferior a 100 MB', 'un enlace'] } },
  { issue: 'guest-project-access', source: '1040', zh: '\u8bbf\u5ba2\u5df2\u7ecf\u8fdb\u5165\u5de5\u4f5c\u533a\u5374\u6253\u4e0d\u5f00\u9879\u76ee', es: 'La invitada no puede acceder al proyecto compartido.', proof: { zh: ['\u76f4\u63a5\u6dfb\u52a0', '\u8bc4\u8bba\u8005'], es: ['directamente', 'Comentarista'] } },
  { issue: 'restore-deleted-task', source: '1039', zh: '\u60f3\u6062\u590d\u4e0a\u5468\u5220\u9664\u7684\u4efb\u52a1\uff0c\u8be5\u53bb\u54ea\u91cc\u627e', es: 'Necesito recuperar una tarea eliminada la semana pasada.', proof: { zh: ['\u56de\u6536\u7ad9', '30 \u5929'], es: ['Papelera', '30 d\u00edas'] } },
  { issue: 'two-factor-recovery', source: '1038', zh: '\u9a8c\u8bc1\u5668\u6240\u5728\u7684\u624b\u673a\u4e22\u4e86\uff0c\u4fdd\u5b58\u7684\u6062\u590d\u7801\u600e\u4e48\u7528', es: 'Perd\u00ed el tel\u00e9fono con el autenticador y guard\u00e9 c\u00f3digos de recuperaci\u00f3n.', proof: { zh: ['\u672a\u4f7f\u7528\u8fc7', '\u65b0\u7684\u6062\u590d\u7801'], es: ['no hayas usado', 'nuevos c\u00f3digos'] } },
  { issue: 'calendar-feed-refresh', source: '1037', zh: '\u65e5\u5386\u8ba2\u9605\u8fd8\u663e\u793a\u6628\u5929\u7684\u65e5\u671f\uff0c\u6ca1\u6709\u66f4\u65b0', es: 'La suscripci\u00f3n de mi calendario muestra fechas antiguas.', proof: { zh: ['\u8ba2\u9605\u6e90 URL', '\u5237\u65b0\u95f4\u9694'], es: ['URL', 'intervalo de actualizaci\u00f3n'] } },
]

function query(id: string, text = 'CSV export stuck at 99%'): Ticket {
  return { id, subject: text, message: '', name: 'Check Customer', company: 'Local checks',
    category: 'Other', priority: 'Normal', agent: 'Theo', age: 0 }
}

function source(id: string): Ticket {
  const ticket = tickets.find(entry => entry.id === id)
  if (!ticket) throw new Error(`Missing source ticket #${id}.`)
  return ticket
}

function seed(id = '1048', fix?: string): Workspace {
  const ticket = source(id)
  const article = articles.find(entry => entry.id === languageFixtures.find(fixture => fixture.source === id)?.issue)
  if (!article) throw new Error(`Missing guide for ticket #${id}.`)
  return resolveTicket(emptyWorkspace(), ticket, fix ?? article.fix, true, { now })
}

function describe(result: Decision): string {
  const language = languageNames[result.language]
  const reasons = {
    incorrect: 'the saved answer was marked incorrect',
    expired: 'the review period has expired',
    conflict: 'the approved answers conflict',
    translation: 'no translation has been approved',
    ambiguous: 'the ticket contains multiple issues',
    retired: 'the saved answer was retired',
  }
  if (result.blocked) return `Reuse in ${language} is blocked because ${result.reason ? reasons[result.reason] : 'review is required'}. No saved answer was reused.`
  if (!result.memory) return result.fix ? `A guide answer is available in ${language}. No saved answer was reused.` : `No guide matched the ${language} request.`
  return `The answer uses ${result.memory.id} from ticket #${result.memory.sourceId} in ${language}.`
}

export function memoryChecks(): MemoryCheck[] {
  const checks: MemoryCheck[] = []
  function check(id: string, group: MemoryCheck['group'], label: string, expected: string, run: () => { actual: string; passed: boolean }) {
    try {
      checks.push({ id, group, label, expected, ...run() })
    } catch (error) {
      checks.push({ id, group, label, expected, actual: `The check could not finish. ${error instanceof Error ? error.message : String(error)}`, passed: false })
    }
  }
  function decisionCheck(id: string, group: MemoryCheck['group'], label: string, expected: string, state: Workspace, predicate: (result: Decision) => boolean, at = now, ticket = query(id)) {
    check(id, group, label, expected, () => {
      const result = investigate(ticket, state.memories, at)
      return { actual: describe(result), passed: predicate(result) }
    })
  }

  const approved = seed()
  const withdrawn = markIncorrect(seed('1048', wrong), 'fix-1048', 'The full-history export advice is incorrect.', now)
  decisionCheck('incorrect-blocked', 'Validity', 'Reject an incorrect memory.', 'The incorrect answer is blocked and cannot be reused.', withdrawn,
    result => result.blocked && result.reason === 'incorrect' && !result.memory && !result.fix)
  check('incorrect-reshare', 'Validity', 'Reject resharing the withdrawn answer.', 'The reported mistake cannot be shared again.', () => {
    try {
      resolveTicket(withdrawn, query('reshare'), wrong, true, { now })
      return { actual: 'The withdrawn answer was shared again.', passed: false }
    } catch (error) {
      const actual = error instanceof Error ? error.message : String(error)
      return { actual, passed: actual === 'A reported mistake cannot be shared again. Correct the text first.' }
    }
  })
  const corrected = reviseMemory(withdrawn, 'fix-1048', correction, { now, lifetimeDays: 7 })
  decisionCheck('corrected-version', 'Validity', 'Use only the corrected revision.', 'The answer uses revision-2 from ticket #1048 in English. It contains the corrected weekly export steps.', corrected,
    result => result.memory?.id === 'revision-2' && result.memory.sourceId === '1048' && result.fix === correction && !result.blocked)
  const expires = now + 30 * day
  decisionCheck('expiry-before', 'Validity', 'Remain valid just before expiry.', 'The answer uses fix-1048 from ticket #1048 in English one millisecond before expiry.', approved,
    result => !result.blocked && result.memory?.id === 'fix-1048', expires - 1)
  decisionCheck('expiry-boundary', 'Validity', 'Stop reuse exactly at expiry.', 'The answer is blocked at the exact moment its review period expires.', approved,
    result => result.blocked && result.reason === 'expired' && !result.memory && !result.fix, expires)
  const renewed = reviseMemory(approved, 'fix-1048', approved.memories[0].fix, { now: expires, lifetimeDays: 7 })
  decisionCheck('review-renewal', 'Validity', 'Renew only after explicit review.', 'The answer uses revision-2 from ticket #1048 with a fresh review period of seven days.', renewed,
    result => !result.blocked && result.memory?.id === 'revision-2' && result.memory.reviewedAt === expires && result.memory.expiresAt === expires + 7 * day, expires)

  const conflicting = resolveTicket(approved, query('conflicting'), correction, true, { now })
  decisionCheck('conflict-paused', 'Conflicts', 'Pause competing approved answers.', 'Both answers are blocked while their conflict remains unresolved.', conflicting,
    result => result.blocked && result.reason === 'conflict' && !result.memory && !result.fix)
  check('conflict-rejected', 'Conflicts', 'Reject both incorrect proposals.', 'Both versions are marked incorrect and isolated. Neither answer can be reused.', () => {
    const rejected = rejectConflict(conflicting, 'fix-1048', 'Both proposals are incorrect.')
    const versions = rejected.memories.filter(memory => memory.articleId === 'export-large-project')
    const isolated = versions.length === 2 && versions.every(memory => memory.archived && memory.flag === 'incorrect' && memory.note === 'Both proposals are incorrect.')
    const result = investigate(query('rejected-conflict'), rejected.memories, now)
    return {
      actual: `${isolated ? 'Both versions are marked incorrect and isolated.' : 'The versions were not both isolated.'} ${describe(result)}`,
      passed: isolated && result.blocked && result.reason === 'incorrect' && !result.memory && !result.fix,
    }
  })
  const selected = resolveConflict(conflicting, 'fix-conflicting', { now })
  decisionCheck('conflict-selected', 'Conflicts', 'Reuse the selected revision.', 'The answer uses fix-conflicting from ticket #conflicting in English. The previous fix-1048 version is retired.', selected,
    result => !result.blocked && result.memory?.id === 'fix-conflicting' && result.fix === correction && selected.memories.find(memory => memory.id === 'fix-1048')?.archived === true)
  for (const reversed of [false, true]) {
    const valid = approved.memories[0]
    const versions = [
      { ...valid, id: 'expired-predecessor', sourceId: 'expired-source', expiresAt: now },
      { ...valid, id: 'incorrect-predecessor', sourceId: 'incorrect-source', archived: true, flag: 'incorrect' as const },
      valid,
    ]
    decisionCheck(`skip-invalid-${reversed ? 'reverse' : 'forward'}`, 'Conflicts', `Ignore invalid earlier versions in ${reversed ? 'reverse' : 'forward'} order.`, 'The answer uses fix-1048 from ticket #1048. Expired and incorrect sources are skipped.', { ...approved, memories: reversed ? versions.toReversed() : versions },
      result => !result.blocked && result.memory?.id === 'fix-1048' && result.memory.sourceId === '1048')
  }

  for (const fixture of languageFixtures) {
    for (const language of ['zh', 'es'] as const) {
      const id = `reuse-${language}-${fixture.issue}`
      const title = articles.find(article => article.id === fixture.issue)?.title ?? 'the approved solution'
      check(id, 'Languages', `Reuse the ${languageNames[language]} answer for "${title}".`, `The answer reuses fix-${fixture.source} from ticket #${fixture.source} in ${languageNames[language]}. It contains the approved solution.`, () => {
        const state = seed(fixture.source)
        const ticket = query(id, fixture[language])
        const result = investigate(ticket, state.memories, now)
        const remedy = fixture.proof[language].every(phrase => result.fix.includes(phrase))
        const resolved = result.fix ? resolveTicket(state, ticket, result.fix, true, { now }) : undefined
        const reused = resolved?.resolved[id]
        return {
          actual: `${describe(result)} ${reused?.reused ? 'The resolution records reuse.' : 'The resolution does not record reuse.'} ${remedy ? 'The approved solution is present.' : 'The approved solution is missing.'}`,
          passed: !result.blocked && result.article?.id === fixture.issue && result.language === language && result.memory?.id === `fix-${fixture.source}` && result.memory.sourceId === fixture.source && result.memory.language === 'en' && remedy && reused?.reused === true && reused.usedId === `fix-${fixture.source}` && reused.language === language && resolved?.memories.length === 1,
        }
      })
    }
  }

  const customTranslations: Record<'zh' | 'es', string> = {
    zh: '\u6bcf\u6b21\u5bfc\u51fa\u4e00\u5468\u7684\u6570\u636e\uff0c\u68c0\u67e5\u6bcf\u4e2a\u6587\u4ef6\u7684\u884c\u6570\uff0c\u5408\u5e76\u65f6\u53ea\u4fdd\u7559\u4e00\u884c\u8868\u5934\u3002',
    es: 'Exporta una semana cada vez, verifica el n\u00famero de filas y combina los archivos con un solo encabezado.',
  }
  for (const language of ['zh', 'es'] as const) {
    const ticket = query(`custom-${language}`, languageFixtures[0][language])
    decisionCheck(`custom-blocked-${language}`, 'Languages', `Require approval for a revised ${languageNames[language]} answer.`, 'The revised answer is blocked until its translation is approved. The old translation and English answer are not substituted.', corrected,
      result => result.blocked && result.reason === 'translation' && !result.memory && !result.fix, now, ticket)
    check(`custom-approved-${language}`, 'Languages', `Reuse an explicitly approved ${languageNames[language]} translation.`, `The answer reuses revision-2 from ticket #1048 in ${languageNames[language]}. Its translation matches the approved revision exactly.`, () => {
      const translated = approveTranslation(corrected, 'revision-2', language, customTranslations[language], now)
      const result = investigate(ticket, translated.memories, now)
      const completed = result.fix ? resolveTicket(translated, ticket, result.fix, true, { now }) : undefined
      return { actual: `${describe(result)} The custom translation ${result.fix === customTranslations[language] ? 'matches approval' : 'does not match approval'}.`,
        passed: !result.blocked && result.language === language && result.memory?.id === 'revision-2' && result.fix === customTranslations[language] && completed?.resolved[ticket.id].reused === true }
    })
  }
  decisionCheck('ambiguous-routing', 'Routing', 'Pause a ticket that contains two issues.', 'The ticket is blocked because it contains multiple issues. No answer or memory is selected automatically.', approved,
    result => result.blocked && result.reason === 'ambiguous' && !result.memory && !result.fix, now, query('ambiguous', 'CSV stuck at 99%; Slack notifications stopped.'))
  decisionCheck('unknown-routing', 'Routing', 'Leave an unsupported request unmatched.', 'No guide matches the English request. No saved answer is reused.', approved,
    result => !result.blocked && !result.article && !result.memory && !result.fix, now, query('unknown', 'Please help with my account.'))
  decisionCheck('substring-routing', 'Routing', 'Reject keyword fragments.', 'No guide matches the English fragments CSVish and stuckness.', approved,
    result => !result.article && !result.memory && !result.fix, now, query('fragments', 'CSVish has stuckness at 999 percent.'))
  return checks
}
