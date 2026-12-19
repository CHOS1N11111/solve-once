import { runTransferStudy, summarizeTransfer } from '../src/transferStudy.ts'
import { createTransferReport, transferRows } from '../src/transferReport.ts'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

if (import.meta.main) {
  try {
    const report = createTransferReport(await runTransferStudy())
    const directory = new URL('../reports/', import.meta.url)
    await mkdir(directory, { recursive: true })
    const target = new URL(`transfer-${randomUUID()}.json`, directory)
    await writeFile(target, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', encoding: 'utf8' })
    console.log(JSON.stringify({ synthetic: true, model: false, meko: false, ...summarizeTransfer(transferRows(report)) }, null, 2))
    console.log('Import in Insights: ' + fileURLToPath(target))
  } catch {
    console.error('The local transfer study could not complete.')
    process.exitCode = 1
  }
}
