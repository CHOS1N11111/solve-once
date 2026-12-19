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
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const han = /\p{Script=Han}/u.test(value)
  const pattern = new RegExp(han ? escaped : `(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'gu')
  for (const match of haystack.matchAll(pattern)) {
    const before = haystack.slice(Math.max(0, match.index - 100), match.index).trimEnd()
    // Negating a successful action reports a fault, rather than denying one.
    if (/^(?:upload|verify|export|search|restore|recover|subscribe|receive|arrive)(?:s|ing)?$/.test(value)
      && /(?:^| )(?:not|no longer|doesn't|don't|didn't)$/.test(before)) continue
    // Auxiliary verbs belong to the denial, but receiving/arriving do not:
    // "no longer receiving Slack notifications" describes a current fault.
    if (/(?:^| )(?:not|never|without|no longer|isn't|aren't|wasn't|weren't|doesn't|don't|didn't|hasn't|haven't|is not|are not|does not|do not|did not)(?: (?:currently|actually|still|even))?(?: (?:using|use|experiencing|having))?(?: (?:a|an|any|the))?$/.test(before)
      || /(?:^| )(?:ya no|no esta|no estan|no es|no son|no uso|no usamos|sin|nunca)(?: (?:un|una|el|la|los|las))?$/.test(before)
      || /(?:\u6ca1\u6709|\u5e76\u672a|\u672a\u66fe|\u4ece\u672a|\u4e0d\u662f|\u4e0d\u518d|\u5e76\u4e0d|\u6ca1\u5728|\u4e0d\u4f7f\u7528|\u6ca1\u6709\u4f7f\u7528)$/.test(before)
      || (bareNo && /(?:^| )no(?: (?:a|any|the))?$/.test(before))) return true
    const after = haystack.slice(match.index + match[0].length)
    if (healthy && (/^ (?:(?:is|are|was|were|now|still|all) )*(?:(?:working|work|works|functioning|functions) (?:fine|normally|correctly|ok|okay)|(?:already )?(?:resolved|fixed))\b/.test(after)
      || /^(?:\u5df2\u7ecf|\u5df2|\u73b0\u5728|\u76ee\u524d)?(?:\u6b63\u5e38|\u6ca1\u95ee\u9898|\u5df2\u89e3\u51b3)/.test(after))) return true
  }
  return false
}
