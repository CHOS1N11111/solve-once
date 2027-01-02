import { open, readFile, writeFile } from 'node:fs/promises'
import { extname, resolve } from 'node:path'
import { parseRunReport } from '../src/runReport.ts'

const reportLimit = 128 * 1024

async function reportText(path: string): Promise<string> {
  const file = await open(path, 'r')
  try {
    const info = await file.stat()
    if (!info.isFile() || info.size > reportLimit) throw new Error('Invalid report file.')
    const bytes = Buffer.alloc(reportLimit + 1)
    let length = 0
    while (length < bytes.length) {
      const chunk = await file.read(bytes, length, bytes.length - length)
      if (!chunk.bytesRead) break
      length += chunk.bytesRead
    }
    if (length > reportLimit) throw new Error('The report is too large.')
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length))
  } finally { await file.close() }
}

export async function loadRunReport(file: string, root = process.cwd()) {
  if (typeof file !== 'string' || !file.trim() || extname(file).toLowerCase() !== '.json') throw new Error('Invalid report path.')
  return parseRunReport(await reportText(resolve(root, file)))
}

export async function bundleReplay(file: string, root = process.cwd()): Promise<void> {
  try {
    const report = await loadRunReport(file, root)
    const index = resolve(root, 'dist', 'index.html')
    const html = await readFile(index, 'utf8')
    const ids = [...html.matchAll(/(?:^|[\s<])id\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)]
    if (ids.some(match => (match[1] ?? match[2] ?? match[3]).replace(/&#(x[0-9a-f]+|\d+);?/gi,
      (_reference, value: string) => String.fromCodePoint(value[0].toLowerCase() === 'x' ? parseInt(value.slice(1), 16) : Number(value))).toLowerCase() === 'recorded-run')) {
      throw new Error('A recorded run is already embedded.')
    }
    const structure = html.replace(/<!--[\s\S]*?(?:-->|$)|<(script|style|textarea|title)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,
      match => ' '.repeat(match.length))
    const openings = [...structure.matchAll(/<head(?:\s[^<>]*)?>/gi)]
    const closings = [...structure.matchAll(/<\/head\s*>/gi)]
    const markers = [...structure.matchAll(/<\/?head\b/gi)]
    if (openings.length !== 1 || closings.length !== 1 || markers.length !== 2
      || openings[0].index >= closings[0].index || /\/\s*>$/.test(openings[0][0])) {
      throw new Error('The document must contain one unambiguous head element.')
    }
    const escapes: Record<string, string> = {
      '<': '\\u003c', '>': '\\u003e', '&': '\\u0026', '\u2028': '\\u2028', '\u2029': '\\u2029',
    }
    const safe = JSON.stringify(report).replace(/[<>&\u2028\u2029]/g, character => escapes[character])
    const script = `<script id="recorded-run" type="application/json">${safe}</script>\n`
    const at = closings[0].index
    await writeFile(index, html.slice(0, at) + script + html.slice(at), 'utf8')
  } catch {
    throw new Error('Replay bundling failed. Build the site and provide one valid session report without an existing embedded run.')
  }
}

if (import.meta.main) {
  try {
    if (process.argv.length !== 3) throw new Error('One report path is required.')
    await bundleReplay(process.argv[2])
    console.log('Replay bundled successfully. Open the built site at #insights to view it.')
  } catch {
    console.error('Replay bundling failed. Build the site and provide exactly one valid JSON session report.')
    process.exitCode = 1
  }
}
