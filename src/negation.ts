// Only explicit denials override a positive keyword match. Failure phrases such
// as "not receiving" and "cannot upload" must remain usable symptoms.
function normalized(text: string) {
  return text.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
    .replace(/[\u2018\u2019]/g, "'").replace(/[^\p{L}\p{N}']/gu, ' ').replace(/\s+/g, ' ').trim()
}

export function deniedTerm(text: string, term: string, bareNo = true, healthy = true) {
  const haystack = normalized(text)
  const value = normalized(term)
  if (!value) return false
  const successfulAction = /^(?:(?:upload|verify|export|search|recover)(?:s|ing)?|(?:receiv|arriv|restor|subscrib)(?:e|es|ing))$/.test(value)
    || /^(?:(?:lleg|recib)(?:a|an|e|en|ar|ir|ando|iendo)|verific(?:a|an|ar|ando))$/.test(value)
    || /^(?:\u63a5\u6536|\u6536\u5230)$/.test(value)
  // Present-tense condition words can name a symptom that explicitly ended.
  // Restrict inflection to one word; completing an unrelated action is not recovery.
  if (healthy && !successfulAction && /^[a-z]+(?:e|s)$/.test(value)) {
    const activity = value.replace(/s$/, '').replace(/e$/, '') + 'ing'
    if (new RegExp(`\\b${activity} (?:(?:has|have|had) (?:already |now )?)?(?:stopped|ended|ceased)\\b`).test(haystack)) return true
  }
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const han = /\p{Script=Han}/u.test(value)
  const pattern = new RegExp(han ? escaped : `(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'gu')
  for (const match of haystack.matchAll(pattern)) {
    const before = haystack.slice(Math.max(0, match.index - 100), match.index).trimEnd()
    // Negating a successful action reports a fault, rather than denying one.
    if (successfulAction && (/(?:^| )(?:not|no longer|doesn't|don't|didn't|cannot|can't)$/.test(before)
      || /(?:^| )(?:no|ya no)(?: (?:se|me|te|nos|os))?$/.test(before)
      || /(?:\u4e0d|\u6ca1\u6709|\u4e0d\u80fd|\u65e0\u6cd5|\u4e0d\u518d)$/.test(before))) continue
    // Auxiliary verbs belong to the denial, but receiving/arriving do not:
    // "no longer receiving Slack notifications" describes a current fault.
    if (/(?:^| )(?:not|never|without|no longer|isn't|aren't|wasn't|weren't|doesn't|don't|didn't|hasn't|haven't|is not|are not|does not|do not|did not)(?: (?:currently|actually|still|even))?(?: (?:using|use|experiencing|having))?(?: (?:a|an|any|the))?$/.test(before)
      || /(?:^| )(?:ya no|no esta|no estan|no es|no son|no uso|no usamos|sin|nunca)(?: (?:un|una|el|la|los|las))?$/.test(before)
      || /(?:^| )(?:ya no|no|nunca) (?:se|me|te|nos|os)$/.test(before)
      || /(?:\u6ca1\u6709|\u5e76\u672a|\u672a\u66fe|\u4ece\u672a|\u4e0d\u662f|\u4e0d\u518d|\u5e76\u4e0d|\u6ca1\u5728|\u4e0d\u4f7f\u7528|\u6ca1\u6709\u4f7f\u7528|\u4e0d)$/.test(before)
      || (bareNo && /(?:^| )no(?: (?:a|any|the))?$/.test(before))) return true
    const after = haystack.slice(match.index + match[0].length)
    if (healthy && (/^ (?:(?:is|are|was|were|now|still|all) )*(?:(?:working|work|works|functioning|functions) (?:fine|normally|correctly|ok|okay|again)|(?:already )?(?:resolved|fixed))\b/.test(after)
      || /^ (?:(?:ya|ahora) )?funcionan? (?:bien|normalmente|correctamente|de nuevo)\b/.test(after)
      || /^(?:\u5df2\u7ecf|\u5df2|\u73b0\u5728|\u76ee\u524d)?(?:\u6b63\u5e38|\u6ca1\u95ee\u9898|\u5df2\u89e3\u51b3|\u6062\u590d\u6b63\u5e38)/.test(after))) return true
  }
  return false
}
