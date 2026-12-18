import { runTransferStudy, summarizeTransfer } from '../src/transferStudy.ts'

if (import.meta.main) {
  try {
    const rows = await runTransferStudy()
    console.log(JSON.stringify({ synthetic: true, model: false, meko: false, ...summarizeTransfer(rows) }, null, 2))
  } catch {
    console.error('The local transfer study could not complete.')
    process.exitCode = 1
  }
}
