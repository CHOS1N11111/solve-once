// Counts apply to the exact prepared text. A new input must never inherit a fixture's count.
export function contextCounter(entries: [string, number][]) {
  const counts = new Map(entries)
  return (input: string) => {
    const tokens = counts.get(input)
    if (tokens === undefined) throw new Error('Missing token count for this context.')
    return tokens
  }
}
