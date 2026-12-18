import assert from 'node:assert/strict'
import test from 'node:test'
import { detectLanguage, findIssues, type Language } from '../src/languages.ts'
import { initialWorkspace, investigate, newTicket } from '../src/workspace.ts'

const requests: [string, Language][] = [
  ['CSV export stuck at 99% for project \u661f\u6cb3. Please reply in English.', 'en'],
  ['CSV export stuck at 99% for project \u661f\u6cb3. Please respond in Spanish.', 'es'],
  ['CSV export stuck at 99%. Please answer in Chinese.', 'zh'],
  ['CSV export stuck at 99%. Use Spanish for your reply.', 'es'],
  ['CSV export stuck at 99%. Use English to respond.', 'en'],
  ['\u5bfc\u51fa CSV \u5361\u4f4f\uff0c\u8bf7\u7528\u82f1\u6587\u56de\u590d\u3002', 'en'],
  ['CSV export stuck at 99%. \u8bf7\u7528\u4e2d\u6587\u56de\u7b54\u3002', 'zh'],
  ['\u5bfc\u51fa CSV \u5361\u4f4f\uff0c\u8bf7\u4f7f\u7528\u897f\u73ed\u7259\u8bed\u7b54\u590d\u3002', 'es'],
  ['La exportaci\u00f3n CSV se detiene al 99%. Por favor, responde en ingl\u00e9s.', 'en'],
  ['CSV export stuck at 99%. Contesta en chino.', 'zh'],
  ['CSV export stuck at 99% for project \u661f\u6cb3. Responde en espa\u00f1ol.', 'es'],
  ["Do not reply in Chinese. Please reply in English.", 'en'],
  ["Please reply in English. Don't reply in Spanish.", 'en'],
  ['Please answer in Chinese. No respondas en espa\u00f1ol.', 'zh'],
  ['No me respondas en chino. Responde en ingl\u00e9s.', 'en'],
  ['\u4e0d\u8981\u7528\u4e2d\u6587\u56de\u590d\uff0c\u8bf7\u7528\u82f1\u6587\u56de\u590d\u3002', 'en'],
  ['Please reply in English. \u8bf7\u4e0d\u8981\u4f7f\u7528\u897f\u8bed\u56de\u590d\u3002', 'en'],
  ['Please reply in English. Actually, respond in Spanish.', 'es'],
]

for (const [index, [text, language]] of requests.entries()) {
  test(`honors the explicit reply language in request ${index + 1}`, () => {
    assert.equal(detectLanguage(text), language)
  })
}

test('keeps language detection unchanged when no reply language is requested', () => {
  assert.equal(detectLanguage('CSV export is stuck at 99%.'), 'en')
  assert.equal(detectLanguage('\u5bfc\u51fa CSV \u5361\u5728 99%\u3002'), 'zh')
  assert.equal(detectLanguage('La exportaci\u00f3n CSV se detiene al 99%.'), 'es')
})

test('does not route a healthy Slack integration or ordinary attachment access issue to notification repair', () => {
  for (const text of [
    'Slack \u6d88\u606f\u91cc\u7684\u9644\u4ef6\u6253\u4e0d\u5f00\uff0c\u901a\u77e5\u662f\u6b63\u5e38\u7684\u3002',
    'Slack \u6d88\u606f\u91cc\u7684\u9644\u4ef6\u6253\u4e0d\u5f00\u3002',
    'Slack \u901a\u77e5\u6ca1\u95ee\u9898\uff0c\u4f46\u9644\u4ef6\u94fe\u63a5\u6253\u4e0d\u5f00\u3002',
    'Slack notifications are working normally. An attachment will not open.',
    'Slack alerts are fine, but an attachment link is broken.',
    'Slack notifications are not missing. My attachment will not open.',
    'Las notificaciones de Slack funcionan bien. No puedo abrir un adjunto.',
    'Slack notificaciones funcionan normalmente. No puedo abrir un archivo.',
    'Las alertas de Slack llegan correctamente, pero el adjunto no abre.',
  ]) assert.deepEqual(findIssues(text), [], text)
})

test('still recognizes broken Slack notifications and private channels across languages', () => {
  for (const text of [
    'Slack notifications stopped after the channel became private.',
    'No Slack alerts in a private channel.',
    'Slack \u79c1\u6709\u9891\u9053\u6536\u4e0d\u5230\u901a\u77e5\u3002',
    'Slack \u901a\u77e5\u4e0d\u6b63\u5e38\u3002',
    'Slack \u79c1\u6709\u9891\u9053\u6536\u4e0d\u5230\u6d88\u606f\u3002',
    'Las notificaciones de Slack no llegan al canal privado.',
    'No llegan alertas de Slack.',
    'Slack notifications work normally in public channels, but Slack alerts are missing in private channels.',
    'Slack \u901a\u77e5\u5728\u516c\u6709\u9891\u9053\u6b63\u5e38\uff0c\u4f46\u79c1\u6709\u9891\u9053\u6536\u4e0d\u5230\u901a\u77e5\u3002',
  ]) assert.deepEqual(findIssues(text).map(article => article.id), ['slack-channel-access'], text)
})

test('Spanish invitation status alone does not establish an existing account', () => {
  for (const text of [
    'Quiero invitar a Ana que ya tiene la invitaci\u00f3n, pero no puede abrirla.',
    'La invitaci\u00f3n ya tiene un enlace, pero no funciona.',
    'Quiero invitar a alguien que ya usa Slack.',
    'Tengo una invitaci\u00f3n existente que no abre.',
    'Quiero invitar a alguien sin una cuenta existente.',
    'Quiero invitar a Ana que no tiene una cuenta existente.',
    'Invite a teammate who does not have an existing account.',
    '\u9080\u8bf7\u6ca1\u6709\u73b0\u6709\u8d26\u53f7\u7684\u540c\u4e8b\u3002',
  ]) assert.deepEqual(findIssues(text), [], text)
})

test('retains existing-account invitation evidence across all three languages', () => {
  for (const text of [
    'Invite a teammate who already has an existing account.',
    '\u9080\u8bf7\u5df2\u7ecf\u6709\u8d26\u53f7\u7684\u540c\u4e8b\u3002',
    'Quiero invitar a alguien que ya tiene cuenta.',
    'Quiero invitar a Ana que ya tiene una cuenta.',
    'La invitaci\u00f3n es para una cuenta existente.',
    'Estoy invitando a quien ya usa Orbit.',
    'Quiero invitar a quien ya pertenece a otro espacio.',
  ]) assert.deepEqual(findIssues(text).map(article => article.id), ['invite-existing-account'], text)
})

test('mixed-language issues keep their routes and all distinct supported issues', () => {
  assert.deepEqual(findIssues('CSV \u5bfc\u51fa stuck at 99%. Please reply in English.').map(article => article.id), ['export-large-project'])
  assert.deepEqual(findIssues('Quiero invitar a quien \u5df2\u6709\u8d26\u53f7. Reply in Spanish.').map(article => article.id), ['invite-existing-account'])
  assert.deepEqual(findIssues('Slack notifications are fine. CSV \u5bfc\u51fa\u5361\u4f4f\u3002').map(article => article.id), ['export-large-project'])
  assert.deepEqual(findIssues('Slack \u901a\u77e5\u6536\u4e0d\u5230\uff0cCSV export stuck at 99%.').map(article => article.id), ['export-large-project', 'slack-channel-access'])
})

test('workspace reuse follows the requested response language despite a Chinese project name', () => {
  const now = Date.UTC(2030, 0, 1)
  const state = initialWorkspace(now)
  for (const language of ['English', 'Spanish', 'Chinese'] as const) {
    const ticket = newTicket(state, 'CSV export stuck at 99% for project \u661f\u6cb3.', `Please reply in ${language}.`)
    const decision = investigate(ticket, state.memories, now)
    assert.equal(decision.blocked, false)
    assert.equal(decision.memory?.sourceId, '1024')
    assert.equal(decision.language, ({ English: 'en', Spanish: 'es', Chinese: 'zh' } as const)[language])
    assert.equal(decision.fix, language === 'English' ? decision.memory?.fix : decision.memory?.translations[language === 'Spanish' ? 'es' : 'zh'])
  }
})
