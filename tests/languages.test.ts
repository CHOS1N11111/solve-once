import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { articles, expected, tickets } from '../src/data.ts'
import { detectLanguage, findIssues, greeting, guideFix, languageNames } from '../src/languages.ts'

for (const ticket of tickets) {
  test(`matches English fixture ${ticket.id}`, () => {
    assert.deepEqual(findIssues(`${ticket.subject}\n${ticket.message}`).map((article) => article.id), [expected[ticket.id]])
    assert.equal(detectLanguage(`${ticket.subject}\n${ticket.message}`), 'en')
  })
}

const examples: Record<string, { zh: string[]; es: string[] }> = {
  'export-large-project': {
    zh: ['\u5bfc\u51fa CSV \u5361\u5728 99%', '\u5bfc\u51fa\u8868\u683c\u5230\u767e\u5206\u4e4b\u4e5d\u5341\u4e5d\u5c31\u5361\u4f4f', '\u5927\u578b\u9879\u76ee\u5bfc\u51fa\u4e00\u76f4\u5361\u987f'],
    es: ['La exportaci\u00f3n CSV se queda al 99%.', 'Exportar el proyecto se atasca.', 'El CSV est\u00e1 bloqueado al exportar.'],
  },
  'slack-channel-access': {
    zh: ['Slack \u79c1\u6709\u9891\u9053\u6536\u4e0d\u5230\u901a\u77e5', 'Slack \u7684\u63d0\u9192\u6ca1\u6709\u4e86', 'Slack \u901a\u77e5\u505c\u6b62\u53d1\u9001'],
    es: ['Slack no env\u00eda notificaciones al canal privado.', 'No llegan alertas de Slack.', 'Slack dej\u00f3 de enviar avisos.'],
  },
  'invite-existing-account': {
    zh: ['\u5982\u4f55\u9080\u8bf7\u5df2\u7ecf\u6709\u8d26\u53f7\u7684\u540c\u4e8b', '\u9080\u8bf7\u4f7f\u7528\u73b0\u6709\u8d26\u53f7\u7684\u6210\u5458', '\u540c\u4e8b\u5df2\u6709\u8d26\u6237\uff0c\u5982\u4f55\u9080\u8bf7\u52a0\u5165\u5de5\u4f5c\u533a'],
    es: ['Quiero invitar a alguien que ya tiene cuenta.', 'La invitaci\u00f3n es para una cuenta existente.', 'Estoy invitando a quien ya usa Orbit.'],
  },
  'billing-pending-hold': {
    zh: ['\u8d26\u5355\u91cd\u590d\u6263\u6b3e', '\u540c\u4e00\u7b14\u8d39\u7528\u6263\u6b3e\u4e24\u6b21', '\u4ed8\u6b3e\u8bb0\u5f55\u51fa\u73b0\u4e24\u7b14'],
    es: ['Me cobraron dos veces.', 'Veo un cargo duplicado.', 'Hay dos pagos para la misma factura.'],
  },
  'timezone-due-dates': {
    zh: ['\u4efb\u52a1\u622a\u6b62\u65f6\u95f4\u548c\u65f6\u533a\u6709\u5173\u5417', '\u5230\u671f\u65f6\u95f4\u56e0\u4e3a\u65f6\u533a\u663e\u793a\u4e0d\u540c', '\u65f6\u533a\u5f71\u54cd\u4efb\u52a1\u671f\u9650'],
    es: ['El vencimiento cambia con la zona horaria.', 'La fecha l\u00edmite usa otro huso horario.', 'El plazo depende de las zonas horarias.'],
  },
  'domain-verification': {
    zh: ['\u81ea\u5b9a\u4e49\u57df\u540d TXT \u9a8c\u8bc1\u5931\u8d25', '\u57df\u540d\u4e00\u76f4\u65e0\u6cd5\u9a8c\u8bc1', '\u57df\u540d\u6821\u9a8c\u6ca1\u6709\u901a\u8fc7'],
    es: ['No puedo verificar mi dominio.', 'La verificaci\u00f3n del dominio falla con TXT.', 'No se verifica el dominio personalizado.'],
  },
  'search-archived-tasks': {
    zh: ['\u641c\u7d22\u4e0d\u5230\u5f52\u6863\u4efb\u52a1', '\u67e5\u627e\u5b58\u6863\u5de5\u4f5c', '\u5df2\u5f52\u6863\u7684\u4efb\u52a1\u627e\u4e0d\u5230'],
    es: ['No encuentro tareas archivadas.', 'Quiero buscar los proyectos archivados.', 'La b\u00fasqueda no incluye una tarea archivada.'],
  },
  'upload-file-limit': {
    zh: ['\u4e0a\u4f20\u7684\u9644\u4ef6\u592a\u5927', '\u4e0a\u4f20\u6587\u4ef6\u8d85\u8fc7 100MB', '\u9644\u4ef6\u8fc7\u5927\u8be5\u600e\u4e48\u529e'],
    es: ['No puedo subir un archivo demasiado grande.', 'El adjunto supera el l\u00edmite.', 'La subida falla por el l\u00edmite de 100 MB.'],
  },
  'guest-project-access': {
    zh: ['\u8bbf\u5ba2\u65e0\u6cd5\u8bbf\u95ee\u9879\u76ee', '\u6765\u5bbe\u6253\u4e0d\u5f00\u9879\u76ee\u94fe\u63a5', '\u5982\u4f55\u7ed9\u8bbf\u5ba2\u9879\u76ee\u6743\u9650'],
    es: ['El invitado no puede abrir el proyecto.', 'La invitada no tiene acceso al proyecto.', 'Los invitados no ven los proyectos.'],
  },
  'restore-deleted-task': {
    zh: ['\u6062\u590d\u5df2\u5220\u9664\u4efb\u52a1', '\u56de\u6536\u7ad9\u91cc\u7684\u4efb\u52a1\u600e\u4e48\u627e\u56de', '\u64a4\u9500\u5220\u9664\u4efb\u52a1'],
    es: ['Necesito recuperar una tarea eliminada.', 'Quiero restaurar una tarea que borr\u00e9.', 'C\u00f3mo deshacer lo que elimin\u00e9.'],
  },
  'two-factor-recovery': {
    zh: ['\u9a8c\u8bc1\u5668\u624b\u673a\u4e22\u4e86\uff0c\u5982\u4f55\u4f7f\u7528\u6062\u590d\u7801', '\u6362\u624b\u673a\u540e\u53cc\u91cd\u9a8c\u8bc1\u65e0\u6cd5\u4f7f\u7528', '\u4e24\u6b65\u9a8c\u8bc1\u7684\u5907\u7528\u7801\u600e\u4e48\u7528'],
    es: ['Perd\u00ed el tel\u00e9fono con el autenticador.', 'Tengo un nuevo tel\u00e9fono y no puedo usar 2FA.', 'Necesito un c\u00f3digo de recuperaci\u00f3n del autenticador.'],
  },
  'calendar-feed-refresh': {
    zh: ['\u65e5\u5386\u8ba2\u9605\u6ca1\u6709\u5237\u65b0', '\u65e5\u5386\u8ba2\u9605\u6e90\u4ecd\u663e\u793a\u65e7\u65e5\u671f', '\u5982\u4f55\u66f4\u65b0\u65e5\u5386\u8ba2\u9605'],
    es: ['La suscripci\u00f3n del calendario no se actualiza.', 'Mi calendario suscrito muestra fechas antiguas.', 'La fuente del calendario sigue igual.'],
  },
}

for (const article of articles) {
  for (const lang of ['zh', 'es'] as const) {
    test(`matches ${lang} variants for ${article.id}`, () => {
      for (const example of examples[article.id][lang]) {
        assert.deepEqual(findIssues(example).map((entry) => entry.id), [article.id], example)
        assert.equal(detectLanguage(example), lang, example)
      }
    })
  }
  test(`localizes the bundled fix for ${article.id}`, () => {
    assert.equal(guideFix(article, 'en'), article.fix)
    for (const lang of ['zh', 'es'] as const) {
      const fix = guideFix(article, lang)
      assert.notEqual(fix, article.fix)
      assert.equal(detectLanguage(fix), lang)
      assert.ok(fix.length > 25)
    }
  })
}

test('retains all issues and deduplicates repeated references', () => {
  assert.deepEqual(findIssues('\u5bfc\u51fa CSV \u5361\u5728 99%\uff0cSlack \u79c1\u6709\u9891\u9053\u6536\u4e0d\u5230\u901a\u77e5\u3002Export stuck at 99%; Slack alerts missing.').map((article) => article.id), ['export-large-project', 'slack-channel-access'])
  assert.deepEqual(findIssues('Necesito recuperar una tarea eliminada y buscar tareas archivadas.').map((article) => article.id), ['search-archived-tasks', 'restore-deleted-task'])
})

test('combines language terms within an issue', () => {
  assert.deepEqual(findIssues('\u5bfc\u51fa CSV is stuck.').map((article) => article.id), ['export-large-project'])
  assert.deepEqual(findIssues('Slack \u901a\u77e5 no llegan.').map((article) => article.id), ['slack-channel-access'])
  assert.deepEqual(findIssues('Quiero restore una tarea eliminada.').map((article) => article.id), ['restore-deleted-task'])
})

test('requires complete groups and complete Latin words', () => {
  for (const text of ['', 'Help please.', 'I am stuck.', 'CSVish stuck at 99%', 'CSV stuckness', 'CSV 199%', 'Slack notificationsish', 'domain verifyish', 'due timezoneish', 'guest projectsomething', 'search archiveology', 'upload 100mbish', '2factor recovery', 'calendario suscripcionista', 'dominios verificar', '\u9080\u8bf7\u540c\u4e8b', '\u641c\u7d22\u4efb\u52a1', '\u6062\u590d\u6b63\u5e38', '\u4e0a\u4f20\u6587\u4ef6', '\u5bfc\u51fa\u8868\u683c', 'Necesito ayuda.', 'Un problema con mi cuenta.']) {
    assert.deepEqual(findIssues(text), [], text)
  }
})

test('matches phrases without splitting them into unrelated words', () => {
  assert.deepEqual(findIssues('The due time zone setting is wrong.').map((article) => article.id), ['timezone-due-dates'])
  assert.deepEqual(findIssues('The deadline is wrong; time flies in this zone.'), [])
  assert.deepEqual(findIssues('upload is too slow; the room is large'), [])
})

test('does not interpret ordinary Spanish files as archived tasks', () => {
  for (const text of ['Quiero buscar un archivo adjunto.', 'No encuentro mi archivo adjunto.', 'Busco un archivo de mi proyecto.']) {
    assert.deepEqual(findIssues(text), [], text)
  }
  assert.deepEqual(findIssues('No encuentro una tarea archivada.').map(article => article.id), ['search-archived-tasks'])
})

test('requires existing-account evidence for Chinese invitations', () => {
  for (const text of ['\u9080\u8bf7\u5df2\u7ecf\u53d1\u9001\uff0c\u4f46\u540c\u4e8b\u6536\u4e0d\u5230\u90ae\u4ef6', '\u5df2\u6709\u9080\u8bf7\u90ae\u4ef6\u4f46\u65e0\u6cd5\u6253\u5f00', '\u9080\u8bf7\u6ca1\u6709\u8d26\u53f7\u7684\u540c\u4e8b', '\u73b0\u6709\u9080\u8bf7\u5931\u6548\u4e86']) {
    assert.deepEqual(findIssues(text), [], text)
  }
  assert.deepEqual(findIssues('\u9080\u8bf7\u5df2\u7ecf\u6709\u8d26\u53f7\u7684\u540c\u4e8b').map(article => article.id), ['invite-existing-account'])
})

test('recognizes explicit oversize evidence while leaving ordinary uploads unmatched', () => {
  for (const text of ['\u4e0a\u4f20 120MB \u7684\u9644\u4ef6\u63d0\u793a\u8d85\u51fa\u5927\u5c0f\u9650\u5236', 'No puedo cargar un archivo adjunto de 120 MB.', 'Upload failed for a 146 MB attachment.', 'No puedo subir el adjunto de 0,12 GB.', '\u4e0a\u4f20\u9644\u4ef6\u63d0\u793a\u8d85\u51fa\u5927\u5c0f\u9650\u5236']) {
    assert.deepEqual(findIssues(text).map(article => article.id), ['upload-file-limit'], text)
  }
  for (const text of ['Upload the attachment.', 'Upload a 99 MB attachment.', 'Upload a 0.09 GB file.', 'Upload a 120 KB file.', 'Upload a 120 MBish file.', 'Upload a -120 MB file.', 'Please inspect this 120 MB file.', '\u4e0a\u4f20\u9644\u4ef6\u5931\u8d25', 'No puedo cargar el archivo adjunto.']) {
    assert.deepEqual(findIssues(text), [], text)
  }
})

test('does not substitute a bundled translation for a custom revision', () => {
  const revised = { ...articles[0], fix: 'A custom solution approved by the operator.' }
  const unknown = { ...articles[0], id: 'custom-guide' }
  for (const lang of ['en', 'zh', 'es'] as const) {
    assert.equal(guideFix(revised, lang), revised.fix)
    assert.equal(guideFix(unknown, lang), unknown.fix)
  }
})

test('localizes names and punctuated greetings', () => {
  assert.deepEqual(languageNames, { en: 'English', zh: 'Chinese', es: 'Spanish' })
  assert.equal(greeting('Maya', 'en'), 'Hi Maya,')
  assert.equal(greeting('Maya', 'zh'), '\u4f60\u597d\uff0cMaya\u3002')
  assert.equal(greeting('Maya', 'es'), 'Hola, Maya.')
  assert.equal(detectLanguage('Hello, I need help.'), 'en')
  assert.equal(detectLanguage('Hola'), 'es')
  assert.equal(detectLanguage('\u4f60\u597d'), 'zh')
  assert.equal(detectLanguage(''), 'en')
})

test('keeps localized source and tests ASCII only', () => {
  for (const path of ['../src/languages.ts', './languages.test.ts']) {
    assert.equal(/[^\x00-\x7f]/.test(readFileSync(new URL(path, import.meta.url), 'utf8')), false)
  }
})
