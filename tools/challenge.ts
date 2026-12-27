import { runChallenge, summarizeChallenge } from '../src/challenge.ts'

if (import.meta.main) {
  try {
    if (process.argv.length > 2) throw new Error('This offline challenge accepts no arguments.')
    console.log(JSON.stringify(summarizeChallenge(await runChallenge()), null, 2))
  } catch {
    console.error('The offline challenge could not complete.')
    process.exitCode = 1
  }
}
