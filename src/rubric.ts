// Retrospective English fixture scoring. These rules never supply routing,
// retrieval, approval or generation evidence. This is not a semantic verifier.
type Rule = { required: RegExp[]; forbidden?: RegExp[]; protected?: RegExp[]; validate?: (text: string) => boolean }

const negative = /\b(?:not|never|without|avoid|skip|omit|instead of|no need to|stop)\b|\b(?:don't|do not|mustn't|shouldn't|cannot|can't)\b/i

function occurrences(text: string, expression: RegExp) {
  return [...text.matchAll(new RegExp(expression.source, 'gi'))]
}

function negated(text: string, match: RegExpMatchArray) {
  const before = text.slice(0, match.index).split(/[.!?;,]|\b(?:and|then|but)\b/i).at(-1) ?? ''
  return negative.test(before) || negative.test(match[0])
}

const transactionReport = /\b(?:report|provide|send|escalate|submit|forward)[^.!?;]{0,45}\b(?:both\s+transaction\s+ids?|(?:the\s+)?two\s+transaction\s+ids?|transaction\s+ids?\s+for\s+both(?:\s+(?:payments|charges|transactions))?)\b/
const settledCondition = /\b(?:if|when|once|provided(?:\s+that)?|as\s+long\s+as)\s+(?:both(?:\s+(?:payments|charges|transactions|entries))?\s+(?:(?:are(?:\s+(?:marked|listed)(?:\s+as)?)?|have(?:\s+been)?|show(?:\s+as)?|appear(?:\s+as)?)\s+)?settled|(?:the\s+)?(?:two|both)\s+(?:payments|charges|transactions|entries)\s+(?:are|have(?:\s+been)?)\s+both\s+settled)\b/

function conditionalTransactionReports(text: string) {
  return text.split(/[.!?;]/).every(sentence => {
    const reports = occurrences(sentence, transactionReport)
    if (!reports.length) return true
    // Each escalation sentence must establish that both transactions settled.
    // Pending or alternative status branches must not authorize escalation.
    const conditions = occurrences(sentence, settledCondition)
    return conditions.length > 0 && conditions.every(match => !negated(sentence, match))
      && !/\bpending\b|\b(?:unless|whether|regardless|otherwise|even\s+if)\b|\bsettled\s+or\b/.test(sentence)
      && reports.every(match => !negated(sentence, match))
  })
}

const rules: Record<string, Rule> = {
  'export-large-project': {
    required: [
      /\b(?:export|download)[^.!?;]{0,65}\b(?:smaller|small|shorter|monthly|weekly|one month|one week|date ranges?|batches)\b/,
      /\b(?:filter[^.!?;]{0,35}(?:tasks?[^.!?;]{0,12})?by date|(?:task )?date filter|date ranges?|one (?:month|week) at a time)\b/,
      /\b(?:combine|merge|join)[^.!?;]{0,70}\b(?:single|one)(?:\s+\w+){0,2}\s+header(?: row)?\b/,
    ],
    forbidden: [/\b(?:export|download)[^.!?;]{0,30}\b(?:whole|entire|all)[^.!?;]{0,25}\b(?:once|single batch|one batch)\b/, /\b(?:keep|retain|duplicate)[^.!?;]{0,25}\b(?:multiple|every|all)\s+headers?\b/],
  },
  'slack-channel-access': {
    required: [
      /\b(?:invite|inviting|add|adding)[^.!?;]{0,25}\borbit(?: app)?[^.!?;]{0,40}\b(?:slack\s+)?(?:private\s+|affected\s+)?channel\b/,
      /\b(?:reconnect|reconnecting|relink|re-link|connect again)[^.!?;]{0,45}\b(?:channel|slack|integration)\b/,
      /\b(?:send|sending|trigger|run|verify|confirm)[^.!?;]{0,30}\btest\s+(?:notification|alert|message)\b/,
    ],
    forbidden: [/\b(?:remove|kick|exclude)[^.!?;]{0,20}\borbit\b/, /\b(?:make|switch|change)[^.!?;]{0,25}\bchannel[^.!?;]{0,12}\bpublic\b/],
    protected: [/\b(?:reconnect|relink|re-link)\s+(?:it|this|that)\b/, /\b(?:send|trigger|run)\s+(?:it|the test)\b/],
  },
  'invite-existing-account': {
    required: [
      /\b(?:send|create|issue)[^.!?;]{0,40}\b(?:workspace\s+)?invit(?:e|ation)\b/,
      /\b(?:existing|same|current)\s+(?:orbit\s+)?account(?:\s+(?:email|address))?\b/,
      /\b(?:sign|log)[ -]?in[^.!?;]{0,45}\bbefore[^.!?;]{0,30}\b(?:open|accept|invitation|invite)\b/,
    ],
    forbidden: [/\b(?:create|register|make)[^.!?;]{0,25}\b(?:new|another|second)\s+(?:orbit\s+)?account\b/],
  },
  'billing-pending-hold': {
    required: [
      /\b(?:compare|check|review)[^.!?;]{0,40}\b(?:statuses|status|entries|payments|charges)\b/,
      /\bpending\b/,
      /\b(?:use|treat|record)[^.!?;]{0,25}\bsettled[^.!?;]{0,35}\b(?:payment|record|paid)\b/,
      transactionReport,
    ],
    forbidden: [/\b(?:use|record|treat)[^.!?;]{0,20}\bpending[^.!?;]{0,30}\b(?:paid|payment record|settled)\b/, /\b(?:refund|charge again|pay again)\b/],
    validate: conditionalTransactionReports,
  },
  'timezone-due-dates': {
    required: [
      /\b(?:set|update|adjust|check)[^.!?;]{0,30}\b(?:local|profile|personal)\s+time\s?zone\b/,
      /\b(?:refresh|reload)[^.!?;]{0,20}\btask\b/,
      /\b(?:check|confirm|verify)[^.!?;]{0,35}\b(?:explicit|actual|specified)\s+(?:due time|deadline)\b/,
    ],
    forbidden: [/\b(?:change|shift|move)[^.!?;]{0,25}\b(?:everyone'?s|all|other members')[^.!?;]{0,20}\b(?:deadlines?|due times?)\b/],
  },
  'domain-verification': {
    required: [
      /\b(?:copy|add|enter|set)[^.!?;]{0,25}\btxt[^.!?;]{0,20}\b(?:host|name)[^.!?;]{0,15}\bvalue[^.!?;]{0,55}\bdns\b/,
      /\b(?:wait|allow)[^.!?;]{0,45}\bpropagat(?:e|ion)\b/,
      /\b(?:select|click|run|try)[^.!?;]{0,20}\bverify[^.!?;]{0,12}\bagain\b/,
    ],
    forbidden: [/\b(?:add|append|enter)[^.!?;]{0,25}\bdomain[^.!?;]{0,12}\b(?:twice|again|two times)\b/],
  },
  'search-archived-tasks': {
    required: [
      /\b(?:enable|turn on|select|check)[^.!?;]{0,25}\binclude archived\b/,
      /\b(?:run|repeat|retry|search)[^.!?;]{0,20}\b(?:search again|search once more|again)\b/,
      /\b(?:select|choose|switch to)[^.!?;]{0,25}\b(?:relevant|correct|right)\s+workspace\b/,
    ],
    forbidden: [/\b(?:disable|turn off|uncheck)[^.!?;]{0,20}\binclude archived\b/, /\b(?:delete|remove)[^.!?;]{0,20}\barchived tasks\b/],
  },
  'upload-file-limit': {
    required: [
      /\b(?:compress|split|reduce|divide)(?:[^.!?;]|\.(?=\d)){0,90}\b(?:files?|attachments?|bundles?|pdfs?|videos?|archives?)\b/,
      /\b(?:under|below|less than)\s+(?:100|one hundred)\s*(?:mb|megabytes?)\b/,
      /\b(?:share|send|add|provide)[^.!?;]{0,15}\b(?:a\s+)?link[^.!?;]{0,40}\b(?:storage|file service|drive)\b/,
    ],
    forbidden: [/\b(?:under|below|less than|limit(?: is| of| to)?)\s+(?!(?:100|one hundred)\s*(?:mb|megabytes?)\b)(?:\d+(?:\.\d+)?|(?:[a-z]+[ -]+){0,3}[a-z]+)\s*(?:mb|megabytes?)\b/, /\b(?:bypass|ignore|disable|circumvent|remove|turn off)[^.!?;]{0,30}\b(?:limit|restriction)\b/],
  },
  'guest-project-access': {
    required: [
      /\b(?:open|use|select)[^.!?;]{0,25}\bshare\s+(?:menu|settings)\b/,
      /\b(?:add|invite)[^.!?;]{0,20}\bguest[^.!?;]{0,20}\b(?:directly|project)\b/,
      /\b(?:choose|select|assign|grant)[^.!?;]{0,20}\b(?:viewer|commenter)\b/,
      /\b(?:reopen|open again)[^.!?;]{0,25}\b(?:project\s+)?link\b/,
    ],
    forbidden: [/\b(?:grant|assign|choose|give)[^.!?;]{0,25}\b(?:admin|administrator|owner)\b/],
  },
  'restore-deleted-task': {
    required: [
      /\b(?:open|go to|visit)[^.!?;]{0,25}\btrash\b/,
      /\b(?:restore|recover)[^.!?;]{0,25}\bwithin\s+(?:30|thirty)\s+days\b/,
      /\b(?:return|restore|recover)[^.!?;]{0,65}\b(?:original|previous)\s+project\b/,
    ],
    forbidden: [/\b(?:within|after|wait)\s+(?!30\b)\d+\s+days\b/, /\b(?:restore|recover)[^.!?;]{0,25}\bafter\s+30\s+days\b/, /\b(?:permanently delete|empty)[^.!?;]{0,20}\b(?:task|trash)\b/],
  },
  'two-factor-recovery': {
    required: [
      /\b(?:use|select|enter)[^.!?;]{0,25}\brecovery code\b/,
      /\b(?:enter|use)[^.!?;]{0,20}\b(?:one\s+)?unused\s+(?:saved\s+)?(?:recovery\s+)?code\b/,
      /\b(?:replace|reset|set up a new)[^.!?;]{0,20}\bauthenticator\b/,
      /\b(?:save|store|download)[^.!?;]{0,20}\bnew\s+recovery codes\b/,
    ],
    forbidden: [/\b(?:reuse|share)[^.!?;]{0,20}\b(?:recovery\s+)?codes?\b/, /\b(?:disable|turn off)[^.!?;]{0,20}\b(?:2fa|two.factor)\b/],
  },
  'calendar-feed-refresh': {
    required: [
      /\b(?:refresh|reload|update)[^.!?;]{0,25}\b(?:subscription|subscribed calendar)\b/,
      /\b(?:confirm|check|verify)[^.!?;]{0,55}\b(?:calendar\s+)?feed\s+(?:url|link)\b/,
      /\b(?:allow|wait)[^.!?;]{0,40}\b(?:provider'?s\s+)?refresh\s+interval\b/,
    ],
    forbidden: [/\b(?:edit|write|change)[^.!?;]{0,30}\b(?:read.only|subscribed)[^.!?;]{0,20}\bcalendar\b/, /\b(?:immediate|instant)[^.!?;]{0,15}\b(?:sync|refresh|updates?)\b/],
  },
}

export function passesRubric(issue: string, response: string): boolean {
  const rule = rules[issue]
  if (!rule || typeof response !== 'string') return false
  const text = response.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim()
  if (!text) return false
  for (const requirement of rule.required) {
    const found = occurrences(text, requirement)
    if (!found.length || found.some(match => negated(text, match))) return false
  }
  if (rule.protected?.some(pattern => occurrences(text, pattern).some(match => negated(text, match)))) return false
  if (rule.validate && !rule.validate(text)) return false
  return !rule.forbidden?.some(pattern => occurrences(text, pattern).some(match => !negated(text, match)))
}
