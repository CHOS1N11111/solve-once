import { fixtureContexts } from '../src/benchmark.ts'
import { tickets } from '../src/data.ts'

export async function fixtureTokens(): Promise<[string, number][]> {
  const { encode } = await import('gpt-tokenizer/encoding/o200k_base')
  return tickets.flatMap(fixtureContexts).map(text => [text, encode(text).length])
}
