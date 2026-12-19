import { articles, type Article } from './data.ts'
import { deniedTerm } from './negation.ts'

export type Language = 'en' | 'zh' | 'es'

export const languageNames: Record<Language, string> = {
  en: 'English',
  zh: 'Chinese',
  es: 'Spanish',
}

function normalize(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim()
}

function contains(text: string, term: string): boolean {
  const normalized = normalize(term)
  if (/[\u3400-\u9fff]/u.test(normalized)) return text.includes(normalized)
  const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?<![a-z0-9_])${escaped}(?![a-z0-9_])`, 'u').test(text)
}

export function detectLanguage(text: string): Language {
  const normalized = normalize(text)
  const requested: { at: number; language: Language }[] = []
  const names: Record<string, Language> = {
    english: 'en', chinese: 'zh', spanish: 'es', ingles: 'en', chino: 'zh', espanol: 'es',
    '\u82f1\u6587': 'en', '\u82f1\u8bed': 'en', '\u4e2d\u6587': 'zh', '\u6c49\u8bed': 'zh', '\u897f\u73ed\u7259\u8bed': 'es', '\u897f\u8bed': 'es',
  }
  const patterns = [
    /\b(?:reply|respond|answer|explain)(?:\s+(?:to me|me|this|please))?\s+in\s+(english|chinese|spanish)\b/g,
    /\b(?:use)\s+(english|chinese|spanish)\s+(?:to\s+(?:reply|respond|answer)|for\s+(?:the|your)\s+(?:reply|response|answer))\b/g,
    /\b(?:responde|responda|respondeme|respondas|contesta|conteste|contestame|contestes)\s+(?:por favor\s+)?en\s+(ingles|chino|espanol)\b/g,
    /(?:\u4f7f\u7528|\u7528)(\u82f1\u6587|\u82f1\u8bed|\u4e2d\u6587|\u6c49\u8bed|\u897f\u73ed\u7259\u8bed|\u897f\u8bed)(?:\u56de\u590d|\u56de\u7b54|\u7b54\u590d|\u89e3\u91ca)/g,
  ]
  for (const pattern of patterns) {
    for (const match of normalized.matchAll(pattern)) {
      const before = normalized.slice(0, match.index)
      if (/(?:\b(?:do not|don't|never|not|no(?: me)?|no quiero que)\s*|(?:\u4e0d\u8981|\u522b|\u4e0d\u7528|\u4e0d\u5e0c\u671b)\s*)$/.test(before)) continue
      requested.push({ at: match.index, language: names[match[1]] })
    }
  }
  if (requested.length) return requested.sort((left, right) => right.at - left.at)[0].language
  if (/[\u3400-\u9fff]/u.test(text)) return 'zh'
  const strong = ['hola', 'ayuda', 'necesito', 'quiero', 'exportar', 'exportacion', 'notificaciones', 'alertas', 'avisos', 'invitar', 'invitacion', 'cobro', 'cobraron', 'cobrado', 'dominio', 'archivadas', 'archivados', 'contrasena', 'autenticador', 'calendario', 'invitado', 'invitada', 'invitados', 'invitadas', 'adjunto', 'eliminada', 'eliminado', 'recuperar', 'restaurar', 'suscripcion', 'horaria', 'horario']
  if (strong.some((term) => contains(normalized, term))) return 'es'
  const words = ['el', 'la', 'los', 'las', 'una', 'un', 'del', 'para', 'por', 'pero', 'como', 'puedo', 'tengo', 'mi', 'mis', 'que', 'esta', 'estan', 'se', 'al', 'estoy', 'invitando', 'veo', 'duplicado', 'pagos', 'ya', 'quien']
  return words.filter((term) => contains(normalized, term)).length >= 2 ? 'es' : 'en'
}

// Each group needs one matching term. Languages can be combined in one request.
const localizedTerms: Record<string, string[][]> = {
  'export-large-project': [
    ['\u5bfc\u51fa', '\u8868\u683c\u5bfc\u51fa', 'exportar', 'exportacion', 'exportando', 'exporto'],
    ['\u5361\u4f4f', '\u5361\u5728', '\u5361\u987f', '\u505c\u5728', '\u767e\u5206\u4e4b\u4e5d\u5341\u4e5d', '\u65e0\u6cd5\u5b8c\u6210', 'atasca', 'atascado', 'atascada', 'bloqueado', 'bloqueada', 'detiene', 'detenido', 'no termina', 'no avanza'],
  ],
  'slack-channel-access': [
    [],
    ['\u901a\u77e5', '\u63d0\u9192', '\u6536\u4e0d\u5230\u6d88\u606f', 'notificaciones', 'notificacion', 'avisos', 'alertas'],
  ],
  'invite-existing-account': [
    ['\u9080\u8bf7', 'invitar', 'invitacion', 'invitando'],
    ['\u5df2\u6709\u8d26\u53f7', '\u5df2\u6709\u8d26\u6237', '\u5df2\u7ecf\u6709\u8d26\u53f7', '\u5df2\u7ecf\u6709\u8d26\u6237', '\u73b0\u6709\u8d26\u53f7', '\u73b0\u6709\u8d26\u6237', '\u539f\u6709\u8d26\u53f7', '\u539f\u6709\u8d26\u6237', 'ya tiene cuenta', 'ya tiene una cuenta', 'ya tiene su cuenta', 'ya usa orbit', 'ya utiliza orbit', 'ya pertenece a otro espacio', 'cuenta existente', 'cuenta actual', 'otra cuenta', 'otra organizacion', 'otro espacio'],
  ],
  'billing-pending-hold': [
    ['\u6263\u6b3e', '\u6536\u8d39', '\u4ed8\u6b3e', '\u652f\u4ed8', '\u8d26\u5355', 'cobro', 'cobraron', 'cobrado', 'cargaron', 'cargo', 'cargos', 'pago', 'pagos'],
    ['\u91cd\u590d', '\u4e24\u6b21', '\u4e24\u7b14', '\u4e8c\u6b21', 'duplicado', 'duplicados', 'duplicada', 'dos veces', 'dos cargos', 'dos pagos', 'dos cobros'],
  ],
  'timezone-due-dates': [
    ['\u5230\u671f', '\u622a\u6b62', '\u671f\u9650', 'vencimiento', 'vence', 'fecha limite', 'plazo', 'entrega'],
    ['\u65f6\u533a', 'zona horaria', 'zonas horarias', 'huso horario'],
  ],
  'domain-verification': [
    ['\u57df\u540d', 'dominio'],
    ['\u9a8c\u8bc1', '\u6821\u9a8c', 'verificar', 'verificacion', 'verifica', 'verificado', 'validar'],
  ],
  'search-archived-tasks': [
    ['\u641c\u7d22', '\u67e5\u627e', '\u641c\u4e0d\u5230', '\u627e\u4e0d\u5230', 'buscar', 'busqueda', 'busco', 'encontrar', 'encuentro'],
    ['\u5f52\u6863', '\u5b58\u6863', 'archivadas', 'archivados', 'archivada', 'archivado'],
  ],
  'upload-file-limit': [
    ['\u4e0a\u4f20', '\u9644\u4ef6', 'subir', 'subida', 'cargar', 'adjunto', 'adjuntos', 'archivo adjunto'],
    ['\u592a\u5927', '\u8fc7\u5927', '\u8d85\u5927', '\u8d85\u8fc7\u9650\u5236', '\u8d85\u51fa\u5927\u5c0f\u9650\u5236', '100\u5146', '\u4e00\u767e\u5146', '100 \u767e\u4e07\u5b57\u8282', 'demasiado grande', 'demasiado grandes', 'supera el limite', 'excede el limite'],
  ],
  'guest-project-access': [
    ['\u8bbf\u5ba2', '\u6765\u5bbe', 'invitado', 'invitada', 'invitados', 'invitadas'],
    ['\u9879\u76ee', 'proyecto', 'proyectos'],
  ],
  'restore-deleted-task': [
    ['\u5220\u9664', '\u56de\u6536\u7ad9', 'eliminada', 'eliminado', 'elimine', 'borrada', 'borrado', 'borre', 'papelera'],
    ['\u6062\u590d', '\u627e\u56de', '\u64a4\u9500', '\u8fd8\u539f', 'restaurar', 'recuperar', 'deshacer', 'recuperacion'],
  ],
  'two-factor-recovery': [
    ['\u9a8c\u8bc1\u5668', '\u8eab\u4efd\u9a8c\u8bc1\u5668', '\u53cc\u91cd\u9a8c\u8bc1', '\u4e24\u6b65\u9a8c\u8bc1', '\u4e8c\u6b21\u9a8c\u8bc1', 'autenticador', 'autenticacion de dos factores', 'doble factor'],
    ['\u4e22\u5931', '\u4e22\u4e86', '\u5f04\u4e22', '\u65b0\u624b\u673a', '\u6362\u624b\u673a', '\u6062\u590d\u7801', '\u5907\u7528\u7801', 'perdi', 'perdido', 'perdida', 'telefono nuevo', 'nuevo telefono', 'recuperacion'],
  ],
  'calendar-feed-refresh': [
    ['\u65e5\u5386', 'calendario'],
    ['\u8ba2\u9605', '\u8ba2\u9605\u6e90', 'suscripcion', 'suscrito', 'suscrita', 'suscribir', 'fuente', 'feed'],
  ],
}

export function findIssues(text: string): Article[] {
  const normalized = normalize(text)
  const oversized = [...normalized.matchAll(/(?<![a-z0-9_.,+-])(\d+(?:[.,]\d+)?)\s*(mb|gb)(?![a-z0-9_])/g)]
    .some((size) => Number(size[1].replace(',', '.')) * (size[2] === 'gb' ? 1000 : 1) > 100)
  const notificationText = normalize(normalized.replace(/\b(?:(?:de|from|in)\s+)?slack\b/g, ' '))
  const notificationsWork = /\b(?:notifications?|alerts?)\s+(?:(?:are|is|still|all|working|work|functioning|function|arrive|arriving|now)\s+)*(?:fine|normally|normal|correctly|ok|okay|not missing|not broken)\b|(?:\u901a\u77e5|\u63d0\u9192)(?:\u4e00\u76f4|\u90fd|\u662f|\u4ecd\u7136|\u4ecd|\u73b0\u5728|\u76ee\u524d|\s)*(?:\u6b63\u5e38|\u6ca1\u95ee\u9898|\u6ca1\u6709\u95ee\u9898)|\b(?:notificaciones|avisos|alertas)\s+(?:siguen\s+)?(?:funcionan|funciona|llegan|llega)\s+(?:bien|normalmente|correctamente|con normalidad)\b/.test(notificationText)
  const notificationsFail = /\b(?:notifications?|alerts?)\s+(?:(?:are|is|have|has|were|was|still|suddenly|all)\s+)*(?:missing|stopped|disappeared|broken|not arriving|not working)\b|(?:\u6536\u4e0d\u5230|\u6ca1\u6709\u6536\u5230|\u672a\u6536\u5230|\u505c\u6b62\u53d1\u9001)(?:\u901a\u77e5|\u63d0\u9192)|(?:\u901a\u77e5|\u63d0\u9192)(?:\u505c\u6b62|\u4e22\u5931|\u6d88\u5931|\u4e0d\u5de5\u4f5c|\u6ca1\u6709\u4e86|\u4e0d\u6b63\u5e38|\u672a\u53d1\u9001|\u4e0d\u53d1\u9001|\u6536\u4e0d\u5230)|\b(?:notificaciones|avisos|alertas)\s+no\s+(?:llegan|funcionan)\b/.test(notificationText)
  const noAccount = /\b(?:without|no)\s+(?:(?:an?|any|existing|orbit)\s+)*account\b|\b(?:does not|doesn't|do not|don't)\s+have\s+(?:(?:an?|any|existing|orbit)\s+)*account\b|(?:\u6ca1\u6709|\u8fd8\u6ca1|\u5c1a\u672a)(?:\u6ce8\u518c|\u73b0\u6709|\u5df2\u6709)?(?:\u8d26\u53f7|\u8d26\u6237)|\b(?:no\s+(?:tiene|tienen|tengo|tenemos)|sin)\s+(?:(?:una|ninguna|su|otra)\s+)?cuenta\b/.test(normalized)
  return articles.filter(article => {
    if (article.id === 'slack-channel-access' && notificationsWork && !notificationsFail) return false
    if (article.id === 'invite-existing-account' && noAccount) return false
    const groups = article.terms.map((group, index) => [...group, ...(localizedTerms[article.id]?.[index] ?? [])])
    if (!groups.every((group, index) =>
      (article.id === 'upload-file-limit' && index === 1 && oversized) || group.some(term => contains(normalized, term)))) return false
    // Only inspect terms that actually selected this issue. Most queue entries
    // match one issue, so unrelated guide aliases never run the denial parser.
    return !groups.some(group => group.some(term => contains(normalized, term)
      && deniedTerm(text, term, false, article.id !== 'slack-channel-access' || !notificationsFail)))
  })
}

// These translations apply only to the bundled guide text, never a custom revision.
const fixes: Record<string, Record<'zh' | 'es', string>> = {
  'export-large-project': {
    zh: '\u4f7f\u7528\u4efb\u52a1\u65e5\u671f\u7b5b\u9009\u5668\uff0c\u6309\u8f83\u5c0f\u7684\u65e5\u671f\u8303\u56f4\u5bfc\u51fa\u9879\u76ee\u3002\u5206\u522b\u4e0b\u8f7d\u6bcf\u4e2a\u8303\u56f4\uff0c\u518d\u5408\u5e76 CSV \u6587\u4ef6\uff0c\u53ea\u4fdd\u7559\u4e00\u884c\u8868\u5934\u3002',
    es: 'Exporta el proyecto en intervalos de fechas m\u00e1s peque\u00f1os con el filtro de fecha de las tareas. Descarga cada intervalo por separado y combina los archivos CSV conservando una sola fila de encabezados.',
  },
  'slack-channel-access': {
    zh: '\u5c06 Orbit \u5e94\u7528\u9080\u8bf7\u5230\u53d7\u5f71\u54cd\u7684 Slack \u9891\u9053\u3002\u5728\u8bbe\u7f6e \u2192 \u96c6\u6210\u4e2d\u91cd\u65b0\u8fde\u63a5\u8be5\u9891\u9053\uff0c\u7136\u540e\u53d1\u9001\u4e00\u6761\u6d4b\u8bd5\u901a\u77e5\u3002',
    es: 'Invita a la aplicaci\u00f3n Orbit al canal de Slack afectado. Vuelve a conectar ese canal en Configuraci\u00f3n \u2192 Integraciones y env\u00eda una notificaci\u00f3n de prueba.',
  },
  'invite-existing-account': {
    zh: '\u5728\u8bbe\u7f6e \u2192 \u6210\u5458\u4e2d\uff0c\u4f7f\u7528\u540c\u4e8b\u73b0\u6709\u8d26\u53f7\u7684\u90ae\u7bb1\u5730\u5740\u53d1\u9001\u5de5\u4f5c\u533a\u9080\u8bf7\u3002\u8bf7\u540c\u4e8b\u5148\u767b\u5f55\u8be5\u8d26\u53f7\uff0c\u518d\u6253\u5f00\u9080\u8bf7\u3002',
    es: 'Env\u00eda una invitaci\u00f3n al espacio de trabajo desde Configuraci\u00f3n \u2192 Miembros usando la direcci\u00f3n de la cuenta existente de tu compa\u00f1ero. P\u00eddele que inicie sesi\u00f3n en esa cuenta antes de abrir la invitaci\u00f3n.',
  },
  'billing-pending-hold': {
    zh: '\u6bd4\u8f83\u6c99\u76d2\u8d26\u5355\u4e2d\u4e24\u7b14\u4ea4\u6613\u7684\u72b6\u6001\u3002\u5982\u679c\u4e00\u7b14\u4e3a Pending\uff08\u5f85\u5904\u7406\uff09\uff0c\u53e6\u4e00\u7b14\u4e3a Settled\uff08\u5df2\u7ed3\u7b97\uff09\uff0c\u4ee5\u5df2\u7ed3\u7b97\u7684\u6761\u76ee\u4f5c\u4e3a\u4ed8\u6b3e\u8bb0\u5f55\u3002\u5982\u679c\u4e24\u7b14\u5747\u5df2\u7ed3\u7b97\uff0c\u8bf7\u62a5\u544a\u4e24\u4e2a\u4ea4\u6613 ID\u3002',
    es: 'Compara los dos estados en la factura del entorno de pruebas. Si uno es Pending (pendiente) y el otro Settled (liquidado), usa el asiento liquidado como registro del pago. Si ambos est\u00e1n liquidados, informa de los dos identificadores de transacci\u00f3n.',
  },
  'timezone-due-dates': {
    zh: '\u5728\u4e2a\u4eba\u8d44\u6599 \u2192 \u504f\u597d\u8bbe\u7f6e\u4e2d\u8bbe\u7f6e\u672c\u5730\u65f6\u533a\uff0c\u7136\u540e\u5237\u65b0\u4efb\u52a1\u3002\u5728\u4e3a\u5176\u4ed6\u6210\u5458\u4fee\u6539\u622a\u6b62\u65e5\u671f\u4e4b\u524d\uff0c\u5148\u68c0\u67e5\u4efb\u52a1\u660e\u786e\u8bbe\u7f6e\u7684\u5230\u671f\u65f6\u95f4\u3002',
    es: 'Configura tu zona horaria local en Perfil \u2192 Preferencias y actualiza la tarea. Comprueba la hora de vencimiento expl\u00edcita de la tarea antes de cambiar su fecha l\u00edmite para los dem\u00e1s miembros.',
  },
  'domain-verification': {
    zh: '\u5c06\u8bbe\u7f6e \u2192 \u57df\u540d\u4e2d\u663e\u793a\u7684 TXT \u4e3b\u673a\u540d\u548c\u503c\u590d\u5236\u5230 DNS \u670d\u52a1\u5546\uff0c\u907f\u514d\u91cd\u590d\u6dfb\u52a0\u57df\u540d\u3002\u7b49\u5f85\u8bb0\u5f55\u4f20\u64ad\u540e\uff0c\u518d\u6b21\u9009\u62e9\u9a8c\u8bc1\u3002',
    es: 'Copia el host y el valor TXT de Configuraci\u00f3n \u2192 Dominios en tu proveedor de DNS sin a\u00f1adir el dominio dos veces. Espera a que se propague el registro y vuelve a seleccionar Verificar.',
  },
  'search-archived-tasks': {
    zh: '\u5728\u641c\u7d22\u7b5b\u9009\u5668\u4e2d\u542f\u7528\u5305\u542b\u5df2\u5f52\u6863\uff0c\u7136\u540e\u91cd\u65b0\u641c\u7d22\u3002\u5982\u679c\u4efb\u52a1\u4ecd\u672a\u51fa\u73b0\uff0c\u8bf7\u9009\u62e9\u76f8\u5173\u5de5\u4f5c\u533a\u3002',
    es: 'Activa Incluir archivadas en los filtros de b\u00fasqueda y repite la b\u00fasqueda. Selecciona el espacio de trabajo correspondiente si la tarea sigue sin aparecer.',
  },
  'upload-file-limit': {
    zh: '\u538b\u7f29\u6216\u62c6\u5206\u6587\u4ef6\uff0c\u4f7f\u6bcf\u4e2a\u9644\u4ef6\u90fd\u5c0f\u4e8e 100 MB\u3002\u5982\u9700\u5206\u4eab\u66f4\u5927\u7684\u539f\u59cb\u6587\u4ef6\uff0c\u8bf7\u5728\u4efb\u52a1\u4e2d\u6dfb\u52a0\u56e2\u961f\u6587\u4ef6\u5b58\u50a8\u4e2d\u7684\u6587\u4ef6\u94fe\u63a5\u3002',
    es: 'Comprime o divide el archivo para que cada adjunto sea inferior a 100 MB. Para compartir un original m\u00e1s grande, a\u00f1ade a la tarea un enlace al archivo en el almacenamiento de tu equipo.',
  },
  'guest-project-access': {
    zh: '\u6253\u5f00\u9879\u76ee\u7684\u5171\u4eab\u83dc\u5355\uff0c\u76f4\u63a5\u6dfb\u52a0\u8be5\u8bbf\u5ba2\u3002\u9009\u62e9\u67e5\u770b\u8005\u6216\u8bc4\u8bba\u8005\u6743\u9650\uff0c\u7136\u540e\u8bf7\u8bbf\u5ba2\u91cd\u65b0\u6253\u5f00\u9879\u76ee\u94fe\u63a5\u3002',
    es: 'Abre el men\u00fa Compartir del proyecto y a\u00f1ade al invitado directamente. Elige Lector o Comentarista y p\u00eddele que vuelva a abrir el enlace del proyecto.',
  },
  'restore-deleted-task': {
    zh: '\u6253\u5f00\u5de5\u4f5c\u533a \u2192 \u56de\u6536\u7ad9\uff0c\u9009\u62e9\u5df2\u5220\u9664\u7684\u4efb\u52a1\u3002\u5728\u5220\u9664\u540e\u7684 30 \u5929\u5185\u9009\u62e9\u6062\u590d\uff0c\u5c06\u4efb\u52a1\u653e\u56de\u539f\u9879\u76ee\u3002',
    es: 'Abre Espacio de trabajo \u2192 Papelera y selecciona la tarea eliminada. Elige Restaurar antes de que pasen 30 d\u00edas desde la eliminaci\u00f3n para devolverla a su proyecto original.',
  },
  'two-factor-recovery': {
    zh: '\u5728\u767b\u5f55\u754c\u9762\u9009\u62e9\u4f7f\u7528\u6062\u590d\u7801\uff0c\u8f93\u5165\u4e00\u4e2a\u5df2\u4fdd\u5b58\u4e14\u672a\u4f7f\u7528\u8fc7\u7684\u6062\u590d\u7801\u3002\u767b\u5f55\u540e\uff0c\u5728\u8d26\u53f7 \u2192 \u5b89\u5168\u4e2d\u66f4\u6362\u9a8c\u8bc1\u5668\uff0c\u5e76\u4fdd\u5b58\u65b0\u7684\u6062\u590d\u7801\u3002',
    es: 'Selecciona Usar un c\u00f3digo de recuperaci\u00f3n en la pantalla de inicio de sesi\u00f3n e introduce un c\u00f3digo guardado que no hayas usado. Tras iniciar sesi\u00f3n, sustituye el autenticador en Cuenta \u2192 Seguridad y guarda los nuevos c\u00f3digos de recuperaci\u00f3n.',
  },
  'calendar-feed-refresh': {
    zh: '\u5728\u65e5\u5386\u5e94\u7528\u4e2d\u5237\u65b0\u8ba2\u9605\uff0c\u5e76\u786e\u8ba4\u4f7f\u7528\u4e86 Orbit \u7684\u65e5\u5386\u8ba2\u9605\u6e90 URL\u3002\u7b49\u5f85\u65e5\u5386\u670d\u52a1\u5546\u7684\u5237\u65b0\u95f4\u9694\u7ed3\u675f\u540e\uff0c\u518d\u68c0\u67e5\u6700\u8fd1\u4fee\u6539\u7684\u4efb\u52a1\u3002',
    es: 'Actualiza la suscripci\u00f3n en tu aplicaci\u00f3n de calendario y confirma que usaste la URL de la fuente de calendario de Orbit. Espera a que transcurra el intervalo de actualizaci\u00f3n del proveedor antes de volver a comprobar una tarea modificada recientemente.',
  },
}

const bundledFixes = new Map(articles.map((article) => [article.id, article.fix]))

export function guideFix(article: Article, lang: Language): string {
  if (lang === 'en') return article.fix
  return bundledFixes.get(article.id) === article.fix ? fixes[article.id]?.[lang] ?? article.fix : article.fix
}

export function greeting(name: string, lang: Language): string {
  if (lang === 'zh') return `\u4f60\u597d\uff0c${name}\u3002`
  if (lang === 'es') return `Hola, ${name}.`
  return `Hi ${name},`
}
